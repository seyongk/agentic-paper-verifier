import { useEffect, useRef, useState } from "react";
import { Braces, ExternalLink, Link2, PhoneIncoming, Search, X } from "lucide-react";
import {
  isCodedTool,
  isLlmAgent,
  isToolboxAgent,
  loadNetwork,
  loadSite,
  parsePeerRef,
  validateLinks,
  validateManifest,
  validateNetworkDefinition,
  type LoadedNetwork,
  type ValidationIssue,
} from "@apv/core";
import { VERIFIER_ACTIONS } from "@apv/core/verifier";
import { DEMO_PAPER } from "../demo/paper.ts";
import { CALLER_MARKER } from "../demo/script.ts";
import { NETWORK_NAME, type Session } from "../session.ts";
import { InteropChecks, type CheckState } from "./InteropChecks.tsx";
import { SiteOverview } from "./SiteOverview.tsx";
import { Badge, Button, JsonView, cx } from "./ui.tsx";

type Tab = "overview" | "manifest" | "network" | "links" | "simulator" | "interop";
type FileTab = Exclude<Tab, "overview" | "simulator" | "interop">;

interface FileView {
  url: string;
  raw: unknown;
  issues: ValidationIssue[];
}

const SIM_ORIGIN = "https://caller.example";

/** A one-agent network of a pretend caller site whose only tool is this site's network. */
function callerNetwork(target: string): LoadedNetwork {
  const result = validateNetworkDefinition(
    {
      tools: [
        {
          name: "caller_assistant",
          function: { description: "Assistant of a simulated caller site." },
          instructions: `${CALLER_MARKER} (${SIM_ORIGIN}). For questions about research papers, hand the request to the paper_verifier agent network and report its answer.`,
          tools: [target],
        },
      ],
    },
    { frontMan: "caller_assistant" },
  );
  if (!result.ok || !result.value) throw new Error(result.issues.map((i) => i.message).join(" "));
  return {
    name: "external_caller",
    siteBase: `${SIM_ORIGIN}/`,
    origin: SIM_ORIGIN,
    definitionUrl: `${SIM_ORIGIN}/external_caller.network.json`,
    definition: result.value,
    frontMan: "caller_assistant",
    agents: new Map(result.value.tools.map((a) => [a.name, a])),
    links: {},
  };
}

/** Host and network name of a partner link, as the runtime would read it; null unless it names
 *  a second origin the runtime can load from (https, or http on this computer; see fetchPublicJson). */
function peerOf(link: string | undefined): { host: string; name: string } | null {
  if (!link) return null;
  try {
    const ref = parsePeerRef(link, location.href);
    const base = new URL(ref.siteBase);
    const loopback = base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
    return (base.protocol === "https:" || loopback) && base.origin !== location.origin ? { host: base.host, name: ref.name } : null;
  } catch {
    return null;
  }
}

export function Inspector({ session, onClose, probe = null, specChecks = false }: { session: Session; onClose: () => void; probe?: string | null; specChecks?: boolean }) {
  const [tab, setTab] = useState<Tab>(probe ? "simulator" : specChecks ? "interop" : "overview");
  const [files, setFiles] = useState<Partial<Record<FileTab, FileView>>>({});
  const [checks, setChecks] = useState<Record<string, CheckState>>({});

  useEffect(() => {
    const base = new URL("/", location.href);
    const hocon = session.site?.manifest.networks.find((n) => n.name === NETWORK_NAME)?.hocon ?? "./paper_verifier.network.json";
    const get = async (key: FileTab, path: string, check: (raw: unknown) => ValidationIssue[]) => {
      const url = new URL(path, base).href;
      try {
        const raw: unknown = await (await fetch(url, { credentials: "omit" })).json();
        setFiles((f) => ({ ...f, [key]: { url, raw, issues: check(raw) } }));
      } catch (err) {
        setFiles((f) => ({ ...f, [key]: { url, raw: String(err), issues: [] } }));
      }
    };
    void get("manifest", "agent-manifest.json", (raw) => validateManifest(raw).issues);
    void get("network", hocon, (raw) => validateNetworkDefinition(raw, { frontMan: "verification_lead", siteActions: new Set(VERIFIER_ACTIONS), codedTools: true }).issues);
    void get("links", "links.json", (raw) => validateLinks(raw).issues);
  }, [session.site]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const tabs: Array<[Tab, string]> = [
    ["overview", "Overview"],
    ["manifest", "agent-manifest.json"],
    ["network", "paper_verifier.network.json"],
    ["links", "links.json"],
    ["simulator", "Call simulator"],
    ["interop", "Spec checks"],
  ];
  const file = tab === "overview" || tab === "simulator" || tab === "interop" ? null : files[tab];
  const partner = peerOf(session.userLinks["methods_critic"] ?? session.network?.links["methods_critic"]);
  // Without a key the scripted model only verifies the sample paper, so the flow buttons would do nothing else.
  const canAsk = !session.running && session.network !== null && (session.mode === "live" || session.paper?.id === DEMO_PAPER.id);
  const errors = file?.issues.filter((i) => i.severity === "error") ?? [];
  const warnings = file?.issues.filter((i) => i.severity === "warning") ?? [];

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <aside
        aria-label="Agent Inspector"
        className="flex h-full w-[min(100vw,47.5rem)] flex-col border-l border-line bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4">
          <Braces className="size-4 text-muted" aria-hidden />
          <h2 className="text-[0.875rem] font-semibold">Agent Inspector</h2>
          <span className="text-[0.75rem] text-muted">What this site publishes for other agents</span>
          <Button variant="ghost" size="sm" className="ml-auto" onClick={onClose} aria-label="Close inspector">
            <X className="size-4" aria-hidden />
          </Button>
        </header>
        <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-3 py-2">
          {tabs.map(([t, label]) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cx("rounded-md px-2.5 py-1 text-[0.75rem] whitespace-nowrap", label.endsWith(".json") && "font-mono", tab === t ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2")}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {tab === "overview" && session.site && session.network ? (
            <SiteOverview manifest={session.site.manifest} network={session.network} browserTools={session.browserTools} registered={session.registeredTools.length} onTry={() => setTab("simulator")} />
          ) : tab === "simulator" ? (
            <Simulator session={session} onClose={onClose} initialProbe={probe} />
          ) : tab === "interop" ? (
            <InteropChecks
              results={checks}
              setResults={setChecks}
              runNow={specChecks && Object.keys(checks).length === 0}
              partner={partner}
              onShowFile={setTab}
              onAsk={canAsk ? (q) => (onClose(), session.send(q)) : null}
            />
          ) : file ? (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2 text-[0.75rem]">
                <a href={file.url} target="_blank" rel="noreferrer" className="font-mono text-accent hover:underline">
                  {file.url}
                </a>
                <Badge tone={errors.length ? "bad" : "ok"}>{errors.length ? `${errors.length} errors` : "Valid"}</Badge>
                {warnings.length > 0 && <Badge tone="warn">{warnings.length} warnings</Badge>}
                <Badge>CORS: Access-Control-Allow-Origin *</Badge>
              </div>
              {file.issues.length > 0 && (
                <ul className="mb-3 space-y-1 rounded-lg border border-line bg-surface-2 p-2.5 text-[0.75rem]">
                  {file.issues.map((i, n) => (
                    <li key={n} className={i.severity === "error" ? "text-bad" : "text-warn"}>
                      <span className="font-mono">{i.path || "/"}</span> {i.message}
                    </li>
                  ))}
                </ul>
              )}
              <JsonView value={file.raw} className="rounded-lg border border-line bg-surface-2 p-3" />
            </>
          ) : (
            <p className="text-[0.8125rem] text-muted">Loading…</p>
          )}
        </div>
      </aside>
    </div>
  );
}

function Simulator({ session, onClose, initialProbe }: { session: Session; onClose: () => void; initialProbe: string | null }) {
  const ownUrl = new URL(`/${NETWORK_NAME}`, location.href).href;
  const publisherBinding = session.network?.links["methods_critic"] ?? "";
  const [partner, setPartner] = useState(session.userLinks["methods_critic"] ?? publisherBinding);
  const [ask, setAsk] = useState("Is “t(58) = 2.10, p = .02” reported correctly in the paper I am reading?");
  const [probe, setProbe] = useState(initialProbe ?? "");
  const checkButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!initialProbe) return;
    checkButton.current?.scrollIntoView({ block: "center" });
    checkButton.current?.focus();
  }, [initialProbe]);
  const shareUrl = probe.trim() ? `${location.origin}/?check=${encodeURIComponent(probe.trim())}` : "";
  const [probeResult, setProbeResult] = useState<{ ok: boolean; text: string; agents?: string[]; issues?: ValidationIssue[] } | null>(null);

  const runCaller = () => {
    onClose();
    void session.runNetwork(callerNetwork(ownUrl), ask, { pageOrigin: SIM_ORIGIN, withActions: false, note: `Simulated call from ${SIM_ORIGIN}` });
  };

  const inspect = async () => {
    setProbeResult(null);
    let manifestIssues: ValidationIssue[] = [];
    const address = probe.trim();
    // A name alone ("paper_verifier") is read on this site; other schemes and spaces are not addresses.
    if (/\s/.test(address) || (/^[a-z][a-z0-9+.-]*:/i.test(address) && !/^https?:\/\/[^/\s]/i.test(address))) {
      setProbeResult({ ok: false, text: `“${address}” is not a network address. Enter one such as https://site.example/network_name.` });
      return;
    }
    try {
      const ref = parsePeerRef(address, location.href);
      const site = await loadSite(ref.siteBase);
      manifestIssues = site.manifestIssues.map((i) => ({ ...i, path: `agent-manifest.json${i.path}` }));
      const net = await loadNetwork(site, ref.name, { codedTools: true });
      const issues = [...manifestIssues, ...validateNetworkDefinition(net.definition, { frontMan: net.frontMan, links: net.links, codedTools: true }).issues];
      const agents = net.definition.tools.map((a) => `${a.name} (${isLlmAgent(a) ? "LLM agent" : isToolboxAgent(a) ? "toolbox" : isCodedTool(a) ? "coded tool" : "agent"})`);
      setProbeResult({ ok: true, text: `${net.name} from ${net.origin} is valid by the specification's rules (a format check, not a safety review). Front agent: ${net.frontMan}.`, agents, issues });
    } catch (err) {
      setProbeResult({ ok: false, text: err instanceof Error ? err.message : String(err), issues: manifestIssues });
    }
  };

  return (
    <div className="space-y-5">
      <section>
        <h3 className="flex items-center gap-2 text-[0.8125rem] font-semibold">
          <PhoneIncoming className="size-4 text-peer" aria-hidden /> Be called by another site
        </h3>
        <p className="mt-1 text-[0.78125rem] leading-[1.1875rem] text-muted">
          Any agentic site can use this network by listing its address as a tool. Its visitor's browser then loads our published files and runs our agents there, on that site's runtime and model. Our website tools stay on our site; the statistics checks come along as a sandboxed coded-tool bundle.
        </p>
        <JsonView value={{ tools: [ownUrl] }} className="mt-2 rounded-lg border border-line bg-surface-2 p-2.5" />
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="min-w-56 flex-1 text-[0.78125rem] leading-[1.1875rem] text-muted">
            See it from outside: Reviewer Desk, a demo page we host on another origin, calls this network with the specification's own reference runtime.
          </p>
          <a href="https://apv-methods-critic.pages.dev/caller/" target="_blank" rel="noreferrer noopener" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-sm font-medium whitespace-nowrap text-accent-fg hover:opacity-90">
            Open Reviewer Desk <ExternalLink className="size-3.5" aria-hidden />
          </a>
        </div>
        <p className="mt-4 text-[0.78125rem] leading-[1.1875rem] text-muted">
          Or simulate it here: a one-agent network of a pretend site at <span className="font-mono text-peer">{SIM_ORIGIN}</span> hands your question to this network. The runtime asks for consent because the origins differ.
        </p>
        <div className="mt-2 flex gap-2">
          <input aria-label="Question from the caller site" value={ask} onChange={(e) => setAsk(e.target.value)} className="h-9 flex-1 rounded-lg border border-line bg-surface px-2.5 text-[0.8125rem]" />
          <Button onClick={runCaller} disabled={session.running || !ask.trim()}>
            Run simulated call
          </Button>
        </div>
      </section>

      <section>
        <h3 className="flex items-center gap-2 text-[0.8125rem] font-semibold">
          <Link2 className="size-4 text-peer" aria-hidden /> Partner link
        </h3>
        <p className="mt-1 text-[0.78125rem] leading-[1.1875rem] text-muted">
          The lead can hand design questions to the <span className="font-mono">methods_critic</span> partner. Bind it to any network address; the binding stays in this browser and never changes our <span className="font-mono">links.json</span>
          {publisherBinding ? (
            <>
              {" "}(published binding: <span className="font-mono">{publisherBinding}</span>).
            </>
          ) : (
            " (no published binding)."
          )}
        </p>
        <div className="mt-2 flex gap-2">
          <input aria-label="Partner network address" value={partner} onChange={(e) => setPartner(e.target.value)} placeholder="https://partner.example/methods_critic" className="h-9 flex-1 rounded-lg border border-line bg-surface px-2.5 font-mono text-[0.75rem]" />
          <Button onClick={() => session.bindLink("methods_critic", partner.trim() || null)} disabled={!partner.trim()}>
            Connect
          </Button>
          {session.userLinks["methods_critic"] && <Button variant="ghost" onClick={() => (session.bindLink("methods_critic", null), setPartner(publisherBinding))}>Use published</Button>}
        </div>
      </section>

      <section>
        <h3 className="flex items-center gap-2 text-[0.8125rem] font-semibold">
          <Search className="size-4 text-muted" aria-hidden /> Check any agent network
        </h3>
        <p className="mt-1 text-[0.78125rem] leading-[1.1875rem] text-muted">Fetch another site's manifest and network definition and validate them with the same rules this runtime applies before a run.</p>
        <div className="mt-2 flex gap-2">
          <input aria-label="Network address to check" value={probe} onChange={(e) => setProbe(e.target.value)} placeholder="https://site.example/network_name" className="h-9 flex-1 rounded-lg border border-line bg-surface px-2.5 font-mono text-[0.75rem]" />
          <Button ref={checkButton} onClick={() => void inspect()} disabled={!probe.trim()}>
            Check
          </Button>
        </div>
        <p className="mt-1.5 text-[0.71875rem] text-faint">
          Link to this check: <span className="font-mono break-all">{shareUrl || `${location.origin}/?check=<network address>`}</span>
        </p>
        {probeResult && (
          <div className={cx("mt-2 rounded-lg border p-2.5 text-[0.75rem]", probeResult.ok ? "border-ok/40 bg-ok-soft" : "border-bad/40 bg-bad-soft text-bad")}>
            <p>{probeResult.text}</p>
            {probeResult.agents && <p className="mt-1 font-mono text-[0.6875rem] text-muted">{probeResult.agents.join(" · ")}</p>}
            {probeResult.issues?.map((i, n) => (
              <p key={n} className={i.severity === "error" ? "text-bad" : "text-warn"}>
                {i.path} {i.message}
              </p>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
