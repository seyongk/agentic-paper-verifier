import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AgentRuntime,
  AnthropicRouter,
  CodedToolSandbox,
  ConsentMemory,
  OpenAICompatibleRouter,
  ScriptedRouter,
  loadNetwork,
  loadSite,
  MAX_LIMITS,
  openFrameBridge,
  resolveLimits,
  SharedActionsClient,
  WorkerExecutor,
  type ConsentDecision,
  type ConsentRequest,
  type LlmRouter,
  type LoadedNetwork,
  type LoadedSite,
  type RuntimeErrorInfo,
  type RuntimeEvent,
} from "@apv/core";
import { createVerifierActions, VERIFIER_ACTIONS, type PaperDocument, type PublishedReport } from "@apv/core/verifier";
import { DEMO_PAPER } from "./demo/paper.ts";
import { createRecordedPolicy, RECORDED_PAPER, RECORDED_RUN } from "./demo/recorded.ts";
import { createDemoPolicy } from "./demo/script.ts";
import { answerParts, type AnswerParts } from "./lib/answer-parts.ts";
import { chatHistory } from "./lib/chat-history.ts";
import type { PaperTarget } from "./lib/evidence.ts";
import { liveReadings } from "./lib/live-checks.ts";
import { modelContextOf, pageTools, registerPageTools } from "./lib/page-tools.ts";
import { baseUrlFor, presetOf, providerForKey, RECORDED_MODEL, RULE_MODEL } from "./lib/providers.ts";
import { modeFor, runModeFor, type RunMode } from "./lib/run-mode.ts";
import { storage, type ModelSettings } from "./lib/storage.ts";

export const NETWORK_NAME = "paper_verifier";

/** `/?example=code` opens the page on the paper of the recorded run. */
const firstPaper = () => (new URLSearchParams(location.search).get("example") === "code" ? RECORDED_PAPER : DEMO_PAPER);

export interface ChatEntry {
  id: string;
  role: "user" | "assistant" | "error";
  /** Set on an error entry the visitor caused by pressing Stop: it is no failure. */
  stopped?: true;
  text: string;
  /** Shown above a message, e.g. for a simulated call from another site. */
  note?: string;
  /** Origin of the simulated caller site whose call this message belongs to. */
  caller?: string;
  report?: PublishedReport;
  /** Set when the report shows the list of findings in `text` too, so that the page need not print it twice. */
  parts?: AnswerParts;
  /** Why the answer of a code comparison lacks one of its two readings, in the words of what stopped it. */
  missing?: string;
  /** On a question, the id of the paper it asked about. */
  paperId?: string;
  /** On a report, the paper as the run checked it; evidence links work only where the loaded one is still the same. */
  checked?: PaperDocument;
  mode?: RunMode;
  /** The model of a live run that ended with a report, and when it ended, for the copied report. */
  model?: string;
  endedAt?: number;
  elapsedMs?: number;
}

export interface PendingConsent {
  request: ConsentRequest;
  resolve: (d: ConsentDecision) => void;
}

/** Events are buffered in a ref and published to React at most once per frame. */
function useEventBuffer() {
  const ref = useRef<RuntimeEvent[]>([]);
  const [version, setVersion] = useState(0);
  const scheduled = useRef(false);
  const flush = useCallback(() => {
    if (scheduled.current) return;
    scheduled.current = true;
    requestAnimationFrame(() => {
      scheduled.current = false;
      setVersion((v) => v + 1);
    });
  }, []);
  const push = useCallback((e: RuntimeEvent) => {
    ref.current.push(e);
    flush();
  }, [flush]);
  const reset = useCallback(() => {
    ref.current = [];
    flush();
  }, [flush]);
  return { events: ref.current, version, push, reset };
}

const DEFAULT_SETTINGS: ModelSettings = { provider: "otari", model: presetOf("otari").model, baseUrl: "" };

export function useSession() {
  const [site, setSite] = useState<LoadedSite | null>(null);
  const [network, setNetwork] = useState<LoadedNetwork | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [paper, setPaper] = useState<PaperDocument | null>(firstPaper);
  const paperRef = useRef(paper);
  paperRef.current = paper;
  // The paper a run started with. An article still being fetched then can arrive in the middle of the
  // run and change the panel, but the run must not check one paper's rows against another paper.
  const runPaperRef = useRef<PaperDocument | null>(null);
  // The paper of the run whose events are shown, kept after the run ends.
  const [checkedPaper, setCheckedPaper] = useState<PaperDocument | null>(null);
  // Where the paper panel should scroll and mark; `seq` makes a repeated click scroll there again.
  const [paperFocus, setPaperFocus] = useState<(PaperTarget & { seq: number }) | null>(null);
  const showInPaper = useCallback((target: PaperTarget) => setPaperFocus((f) => ({ ...target, seq: (f?.seq ?? 0) + 1 })), []);

  const [settings, setSettings] = useState<ModelSettings>(() => storage.settings(DEFAULT_SETTINGS));
  const [apiKey, setApiKey] = useState(() => storage.key(storage.settings(DEFAULT_SETTINGS).provider));
  const [userLinks, setUserLinks] = useState<Record<string, string>>(() => storage.links());
  const mode = modeFor(!!apiKey, paper);

  const [chat, setChat] = useState<ChatEntry[]>([]);
  const [running, setRunning] = useState(false);
  // The mode the current run started in: the key can change mid-run, its router cannot.
  const [runMode, setRunMode] = useState<RunMode>(mode);
  const abortRef = useRef<AbortController | null>(null);
  const buffer = useEventBuffer();
  const [consents, setConsents] = useState<PendingConsent[]>([]);
  const consentMemory = useMemo(() => new ConsentMemory(), []);
  // One worker for the page's coded tools; public/coded-tool-worker.js is served with the CSP it requires.
  const codedToolSandbox = useMemo(() => new CodedToolSandbox(new WorkerExecutor(`${import.meta.env.BASE_URL}coded-tool-worker.js`)), []);
  // What other sites share with this page runs on their own pages, in hidden frames.
  const sharedActions = useMemo(() => new SharedActionsClient(openFrameBridge), []);
  const reportRef = useRef<PublishedReport | null>(null);
  const [report, setReport] = useState<PublishedReport | null>(null);

  const actions = useMemo(
    () =>
      createVerifierActions({
        origin: location.origin,
        getPaper: () => runPaperRef.current ?? paperRef.current,
        onReport: (r) => {
          reportRef.current = r;
          setReport(r);
        },
      }),
    [],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await loadSite(new URL("/", location.href).href);
        const n = await loadNetwork(s, NETWORK_NAME, { siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });
        if (cancelled) return;
        setSite(s);
        setNetwork(n);
      } catch (err) {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // The checks for the browser's own agent (WebMCP), where the browser has one.
  // They have a worker of their own: a call the agent cancels ends its worker, which a run may be using.
  const browserTools = useMemo(() => (network ? pageTools({ network, codedTools: new CodedToolSandbox(new WorkerExecutor(`${import.meta.env.BASE_URL}coded-tool-worker.js`)), pageOrigin: location.origin }) : []), [network]);
  const [registeredTools, setRegisteredTools] = useState<string[]>([]);
  useEffect(() => {
    const context = modelContextOf(document);
    if (!context || !browserTools.length) return;
    const page = new AbortController();
    void registerPageTools(context, browserTools, page.signal).then((names) => !page.signal.aborted && setRegisteredTools(names));
    return () => page.abort();
  }, [browserTools]);

  const consentHandler = useMemo(
    () => ({
      request: (request: ConsentRequest) => new Promise<ConsentDecision>((resolve) => setConsents((q) => [...q, { request, resolve }])),
    }),
    [],
  );

  const answerConsent = useCallback((id: string, decision: ConsentDecision) => {
    setConsents((q) => {
      const item = q.find((c) => c.request.id === id);
      item?.resolve(decision);
      return q.filter((c) => c.request.id !== id);
    });
  }, []);

  const sharedModel = settings.provider === "publisher" && !!apiKey;
  const liveModel = settings.model || presetOf(settings.provider).model;
  const makeRouter = useCallback((runMode: RunMode): LlmRouter => {
    if (runMode === "recorded") return new ScriptedRouter(createRecordedPolicy(RECORDED_RUN), { model: `${RECORDED_MODEL}${RECORDED_RUN.model}` });
    if (!apiKey) {
      const policy = createDemoPolicy(() => runPaperRef.current ?? paperRef.current);
      // The rule-based check streams long JSON between agents, so it skips the demo's typing pace.
      return runMode === "rules" ? new ScriptedRouter(policy, { model: RULE_MODEL, thinkMs: 250, chunkDelayMs: 0 }) : new ScriptedRouter(policy);
    }
    const profile = {
      mode: "byok" as const,
      provider: settings.provider,
      baseUrl: baseUrlFor(settings.provider, apiKey, settings.baseUrl),
      model: liveModel,
      apiKey,
    };
    // The shared free model takes no key: the Worker adds the site's own, so none is sent from here.
    if (sharedModel) {
      const { apiKey: _none, ...shared } = profile;
      return new OpenAICompatibleRouter({ ...shared, mode: "default" }, { keyRequired: false });
    }
    return settings.provider === "anthropic" ? new AnthropicRouter(profile) : new OpenAICompatibleRouter(profile);
  }, [apiKey, settings, sharedModel, liveModel]);

  /** Use the shared free model for this visit only: nothing is saved, so a reload is back to the keyless modes. */
  const useSharedModel = useCallback((model: string) => {
    setSettings({ provider: "publisher", model, baseUrl: "" });
    setApiKey("shared");
  }, []);

  /** Save a key; a recognised prefix picks its provider, so that the key goes to no other. Returns what was saved. */
  const saveKey = useCallback((provider: ModelSettings["provider"], key: string, model: string, baseUrl: string) => {
    const trimmed = key.trim();
    const detected = trimmed ? providerForKey(trimmed) : null;
    const p = detected && detected.id !== provider && provider !== "custom" ? detected.id : provider;
    const next: ModelSettings = { provider: p, model: p === provider ? model || presetOf(p).model : presetOf(p).model, baseUrl };
    setSettings(next);
    storage.saveSettings(next);
    storage.saveKey(p, trimmed);
    setApiKey(trimmed);
    return next;
  }, []);

  const forgetKey = useCallback(() => {
    if (settings.provider === "publisher") {
      // Back to what was saved, as after a reload.
      const saved = storage.settings(DEFAULT_SETTINGS);
      setSettings(saved);
      setApiKey(storage.key(saved.provider));
      return;
    }
    storage.saveKey(settings.provider, "");
    setApiKey("");
  }, [settings.provider]);

  const bindLink = useCallback((symbol: string, url: string | null) => {
    setUserLinks((prev) => {
      const next = { ...prev };
      if (url) next[symbol] = url;
      else delete next[symbol];
      storage.saveLinks(next);
      return next;
    });
  }, []);

  const runNetwork = useCallback(
    async (target: LoadedNetwork, input: string, opts: { pageOrigin?: string; withActions?: boolean; note?: string } = {}) => {
      if (running) return;
      const runMode = runModeFor(mode, input, opts.withActions !== false);
      const runPaper = paperRef.current;
      const paperId = runPaper?.id;
      const caller = opts.pageOrigin && opts.pageOrigin !== location.origin ? { caller: opts.pageOrigin } : {};
      const question: ChatEntry = { id: crypto.randomUUID(), role: "user", text: input, ...(opts.note ? { note: opts.note } : {}), ...(paperId ? { paperId } : {}), ...caller };
      let router: LlmRouter;
      try {
        router = makeRouter(runMode);
      } catch {
        const text = `“${settings.baseUrl}” is not an address that a model can be asked at. Under “Change your model or key”, correct the base URL, paste your key again and press “Save key”.`;
        setChat((c) => [...c, question, { id: crypto.randomUUID(), role: "error", text, ...caller }]);
        return;
      }
      setRunMode(runMode);
      runPaperRef.current = runPaper;
      setCheckedPaper(runPaper);
      // The recorded question was the first of its conversation.
      const history = runMode === "recorded" ? [] : chatHistory(chat, caller.caller);
      setChat((c) => [...c, question]);
      buffer.reset();
      reportRef.current = null;
      setReport(null);
      setRunning(true);
      const controller = new AbortController();
      abortRef.current = controller;
      const events: RuntimeEvent[] = []; // this run's, while `buffer` here is the last render's
      const runtime = new AgentRuntime(
        {
          pageOrigin: opts.pageOrigin ?? location.origin,
          router,
          consent: consentHandler,
          // A live model takes seconds per call and a full check makes many calls (a free model
          // used up 180 s before the report), so live runs get the runtime's longest budget. The
          // scripted demo finishes in seconds and keeps the default.
          limits: resolveLimits(runMode === "live" ? { maxElapsedMs: MAX_LIMITS.maxElapsedMs } : {}),
          ...(opts.withActions === false ? {} : { actions }),
          peerPolicy: site?.manifest.peer_policy ?? { mode: "open" },
          allowedPeers: site?.manifest.allowed_peers ?? [],
          links: userLinks,
          codedTools: codedToolSandbox,
          sharedActions,
          onEvent: (e) => {
            events.push(e);
            buffer.push(e);
          },
        },
        { consentMemory },
      );
      try {
        const result = await runtime.run({ network: target, input, history, signal: controller.signal });
        if (result.status === "completed") {
          const entry: ChatEntry = { id: result.runId, role: "assistant", text: result.answer, mode: runMode, elapsedMs: result.elapsedMs, ...caller };
          if (reportRef.current) {
            const parts = answerParts(result.answer, events);
            const missing = liveReadings(events, target).find((r) => r.why)?.why;
            Object.assign(entry, { report: reportRef.current, endedAt: Date.now() }, missing ? { missing } : {}, runMode === "live" ? { model: liveModel } : runMode === "recorded" ? { model: RECORDED_RUN.model } : {}, runPaper ? { checked: runPaper } : {}, parts ? { parts } : {});
          }
          setChat((c) => [...c, entry]);
        } else {
          setChat((c) => [...c, { id: result.runId, role: "error", text: explain(result.error, runMode === "live" && !sharedModel), ...(result.status === "aborted" && { stopped: true as const }), ...caller }]);
        }
      } finally {
        setRunning(false);
        abortRef.current = null;
        runPaperRef.current = null;
        // Questions still open belong to the finished run: answer them no.
        setConsents((q) => {
          q.forEach((c) => c.resolve({ approved: false, scope: "once" }));
          return [];
        });
      }
    },
    [running, mode, liveModel, sharedModel, settings.baseUrl, chat, buffer, makeRouter, consentHandler, actions, site, userLinks, consentMemory],
  );

  const send = useCallback(
    (input: string) => {
      const text = input.trim();
      if (!text || !network) return;
      void runNetwork(network, text);
    },
    [network, runNetwork],
  );

  const stop = useCallback(() => abortRef.current?.abort(new DOMException("Stopped by the visitor.", "AbortError")), []);

  return {
    site,
    network,
    loadError,
    paper,
    setPaper,
    checkedPaper,
    paperFocus,
    showInPaper,
    settings,
    apiKey,
    mode,
    runMode,
    saveKey,
    sharedModel,
    useSharedModel,
    forgetKey,
    userLinks,
    bindLink,
    chat,
    running,
    send,
    stop,
    runNetwork,
    events: buffer.events,
    eventsVersion: buffer.version,
    consents,
    answerConsent,
    report,
    codedTools: codedToolSandbox,
    browserTools,
    registeredTools,
  };
}

export type Session = ReturnType<typeof useSession>;

function explain(error: RuntimeErrorInfo | undefined, ownKey: boolean): string {
  if (!error) return "The run stopped without an answer.";
  switch (error.code) {
    case "missing_key":
      return /did not accept the key/.test(error.message) ? `${error.message} Check the key and provider, or remove the key to use the Zero-Key Demo.` : error.message;
    case "aborted":
      return "Stopped, so there is no answer. The steps taken so far stay in the activity log.";
    case "limit_exceeded":
      return `The run hit a safety limit: ${error.message}`;
    default:
      // A key whose account has no credit (HTTP 402): the visitor can still try the sample without it.
      return ownKey && /\(HTTP 402\)/.test(error.message) ? `${error.message} Add credit, or remove the key to use the Zero-Key Demo on the sample paper.` : error.message;
  }
}
