import { useEffect, useRef, useState } from "react";
import { ChevronRight, KeyRound, ShieldCheck, Sparkles } from "lucide-react";
import type { ProviderId } from "@apv/core";
import { RECORDED_RUN } from "../demo/recorded.ts";
import { FEWEST_REQUESTS, fetchFreeModelStatus, WHOLE_PAPER_REQUESTS, type FreeModelStatus } from "../lib/free-model.ts";
import { PROVIDERS, presetOf, providerForKey } from "../lib/providers.ts";
import type { Session } from "../session.ts";
import { Button, cx } from "./ui.tsx";

/**
 * Bring-your-own-key controls, folded into a closed <details> whose summary says "model", so the
 * first screen leads with the paper and the report. The conformance check opens such a <details>
 * to find the key field, which keeps its data-agent-check marks (docs/ARCHITECTURE.md); the
 * mode line below it stays visible.
 */
export function ModelBar({ session }: { session: Session }) {
  const { settings, apiKey } = session;
  const mode = session.running ? session.runMode : session.mode;
  const [provider, setProvider] = useState<ProviderId>(settings.provider);
  const [model, setModel] = useState(settings.model);
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl);
  const [key, setKey] = useState("");
  // The key-free explanation is one line until "More" opens it, so the first screen and the report stay in view.
  const [moreFor, setMoreFor] = useState<string | null>(null);
  const shared = session.sharedModel;
  // Asked each time the visitor opens these settings or presses the button for it: other visitors use up the day's requests too.
  const box = useRef<HTMLDetailsElement>(null);
  const [opened, setOpened] = useState(false);
  const [asked, setAsked] = useState(0);
  const [free, setFree] = useState<FreeModelStatus | "asking" | null>("asking");
  useEffect(() => {
    if (!opened || shared) return;
    const c = new AbortController();
    setFree("asking");
    void fetchFreeModelStatus(c.signal).then((s) => !c.signal.aborted && setFree(s));
    return () => c.abort();
  }, [opened, shared, asked]);
  const left = free && free !== "asking" ? Math.min(free.remaining_today, free.remaining_for_you) : 0;
  /** Opens or closes the settings with the keyboard's focus on their first line, which stays in view either way. */
  const show = (open: boolean) => {
    if (!box.current) return;
    box.current.open = open;
    box.current.querySelector("summary")?.focus();
  };
  const keyFree = mode !== "live";
  const brief = keyFree && moreFor !== mode;
  const toggle = keyFree && (
    <button type="button" aria-expanded={!brief} aria-label={brief ? "More about this key-free mode" : "Less about this key-free mode"} className="shrink-0 self-end underline underline-offset-2" onClick={() => setMoreFor(brief ? mode : null)}>
      {brief ? "More" : "Less"}
    </button>
  );

  const toShared = (
    <button
      type="button"
      className="block text-left font-semibold underline underline-offset-2"
      onClick={() => {
        setAsked((n) => n + 1);
        show(true);
      }}
    >
      Use a live model without a key
    </button>
  );

  const choose = (id: ProviderId) => {
    setProvider(id);
    setModel(presetOf(id).model);
  };
  const onKey = (value: string) => {
    setKey(value);
    const detected = providerForKey(value);
    // An address the visitor typed stays, whatever the key looks like, as when the key is saved.
    if (detected && detected.id !== provider && provider !== "custom") choose(detected.id);
  };
  const save = () => {
    if (!key.trim()) return;
    const saved = session.saveKey(provider, key, model, baseUrl);
    setProvider(saved.provider);
    setModel(saved.model);
    setKey("");
  };
  const preset = presetOf(provider);

  return (
    <div className="border-b border-line bg-surface-2/60 px-3 py-2">
      <details ref={box} className="group/key" onToggle={(e) => setOpened(e.currentTarget.open)}>
        <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[0.78125rem] font-medium text-fg [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-3.5 shrink-0 text-muted transition-transform group-open/key:rotate-90 motion-reduce:transition-none" aria-hidden />
          <KeyRound className="size-3.5 shrink-0 text-muted" aria-hidden />
          <span className="min-w-0 text-pretty">
            {apiKey ? "Change your model or key" : "Use your own model"}{" "}
            <span className="font-normal text-muted">{apiKey ? `· ${presetOf(settings.provider).label}` : "· optional; your key, or a shared free one"}</span>
          </span>
        </summary>
        {/* A run keeps the model it started with, so the model cannot be changed, or dropped, under it. */}
        {session.running && <p className="mt-2 text-[0.71875rem] text-muted">You can change the model when this run has ended.</p>}
        <fieldset disabled={session.running} className="m-0 min-w-0 border-0 p-0 disabled:opacity-60">
          {!shared && (!apiKey || left >= FEWEST_REQUESTS) && (
            <div role="status" className="mt-2 rounded-lg border border-line bg-surface px-2 py-1.5 text-[0.71875rem] leading-4 text-muted">
              {free === "asking" ? (
                "Asking how many requests the shared free model has left today…"
              ) : free === null ? (
                "The shared free model is off or could not be reached, so a live model needs your own key."
              ) : left < FEWEST_REQUESTS ? (
                `The shared free model has too few requests left today${free.remaining_for_you < free.remaining_today ? " for your network address" : ""}: ${left}, and the smallest check takes ${FEWEST_REQUESTS}. There are new ones after 00:00 UTC; until then a live model needs your own key.`
              ) : (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="mb-1 h-7"
                    onClick={() => {
                      session.useSharedModel(free.model);
                      show(false);
                    }}
                  >
                    Use the shared free model
                  </Button>
                  <span className="block">
                    No key needed. All visitors share {free.remaining_today} more requests today, and you can use {left === free.remaining_today ? "all" : left} of them. Comparing code with the Methods usually
                    takes 3 to 5, a check of a whole paper about {WHOLE_PAPER_REQUESTS}{left < WHOLE_PAPER_REQUESTS && ", so what is left is probably too little for a whole paper"}. The paper text and any code you attach go through our server to <span className="font-mono">{free.model}</span> on OpenRouter, whose free models may keep them, so do not use this for a confidential manuscript.
                  </span>
                </>
              )}
            </div>
          )}
          <form
            className="mt-2 flex flex-wrap items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <label className="sr-only" htmlFor="apv-provider">
              Model provider
            </label>
            <select
              id="apv-provider"
              aria-label="Model provider"
              value={provider}
              onChange={(e) => choose(e.target.value as ProviderId)}
              className="h-8 w-28 shrink-0 pointer-coarse:w-36 rounded-lg border border-line bg-surface px-2 text-[0.8125rem]"
            >
              {PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <div className="relative min-w-40 flex-1">
              <KeyRound className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-faint" aria-hidden />
              <input
                type="password"
                data-agent-check="key"
                aria-label="API key"
                name="api-key"
                autoComplete="off"
                spellCheck={false}
                value={key}
                onChange={(e) => onKey(e.target.value)}
                placeholder={apiKey && !shared ? "Key saved in this browser · paste to replace" : `Paste your ${preset.label} API key`}
                className="h-8 w-full rounded-lg border border-line bg-surface pr-2 pl-7 font-mono text-[0.75rem] placeholder:font-sans placeholder:text-faint"
              />
            </div>
            {/* Filled only once a key is typed: before that, the sample question is the page's one primary action. */}
            <Button type="submit" variant={key.trim() ? "primary" : "secondary"} size="sm" className="h-8" data-agent-check="key-save" disabled={!key.trim()}>
              Save key
            </Button>
          </form>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.71875rem] text-muted">
            <label className="flex items-center gap-1 pointer-coarse:w-full">
              <span>Model</span>
              <input
                aria-label="Model name"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                /* A changed base URL is saved with its key only, by the button: the saved key must not follow to a new address by itself. */
                onBlur={() => apiKey && provider === settings.provider && baseUrl === settings.baseUrl && model !== settings.model && session.saveKey(provider, apiKey, model, baseUrl)}
                className="h-6 w-60 rounded-md border border-line bg-surface px-1.5 font-mono text-[0.6875rem] pointer-coarse:min-w-0 pointer-coarse:flex-1"
              />
            </label>
            {provider === "custom" && (
              <label className="flex items-center gap-1">
                <span>Base URL</span>
                <input aria-label="Base URL" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://…/v1" className="h-6 w-52 rounded-md border border-line bg-surface px-1.5 font-mono text-[0.6875rem]" />
              </label>
            )}
            {apiKey && !shared && provider === "custom" && provider === settings.provider && baseUrl !== settings.baseUrl && !key.trim() && (
              <span role="status" className="w-full text-fg">
                The new address is not saved yet: your key goes only to the address it was saved with. Paste the key again and press “Save key”.
              </span>
            )}
            {preset.keyUrl && (
              <a href={preset.keyUrl} target="_blank" rel="noreferrer noopener" className="text-accent hover:underline">
                Get a key
              </a>
            )}
            {apiKey && (
              <button type="button" onClick={session.forgetKey} className="ml-auto text-muted hover:text-bad">
                {shared ? "Stop using it" : "Forget key"}
              </button>
            )}
          </div>
        </fieldset>
      </details>
      <p className={cx("mt-2 flex items-start gap-1.5 rounded-lg px-2 py-1.5 text-[0.71875rem] leading-4", mode === "live" ? "bg-ok-soft text-ok" : "bg-accent-soft text-accent")}>
        {mode === "live" ? <ShieldCheck className="mt-px size-3.5 shrink-0" aria-hidden /> : <Sparkles className="mt-px size-3.5 shrink-0" aria-hidden />}
        {mode === "live" ? (
          <span>
            Live: {presetOf(settings.provider).label} · <span className="font-mono">{settings.model}</span>. {shared ? "The paper text and attached code go through our server to the model's provider, which may keep them; use is limited per day. A reload ends this." : "Your key stays in this browser and goes only to the provider."}
          </span>
        ) : brief ? (
          <span className="flex flex-1 flex-wrap gap-x-3">
            <span>
              <strong className="font-semibold">{mode === "recorded" ? "Recorded:" : mode === "rules" ? "Fixed rules:" : "Scripted:"}</strong>{" "}
              {mode === "recorded" ? "a live model's replies to the first suggested question." : mode === "rules" ? "no key, so no model is used." : "all model answers, the partner's too."}
            </span>
            <span>
              <strong className="font-semibold">Real:</strong> {mode === "recorded" ? "every check of them, here and now." : "tools, partner sites' files, consent."}
            </span>
            {toShared}
          </span>
        ) : mode === "recorded" ? (
          <span>
            Recorded live run: on {RECORDED_RUN.at.slice(0, 10)} this site put the first suggested question on this paper to <span className="font-mono">{RECORDED_RUN.model}</span>. The replies of its two readers are played back word for word, each only for the very request it answered. Finding the quotations and lines in the files, joining the two readings and the report run in your browser now. Any other question gets the fixed rules, which compare code with text on two points only. For a live model, save a key, or take the shared free one. {toShared}
          </span>
        ) : mode === "rules" ? (
          <span>
            Rule-based check: with no key, the agents follow fixed rules on everything but the fictional sample and the recorded question. They recompute APA-style test results, ratios with confidence intervals, percentages and means, check an eta squared after an F test on the Effect Size MCP server if you allow it, and look up a DOI printed at the top. A live model reads the rest: save a key, or take the shared free one. {toShared}
          </span>
        ) : (
          <span>
            Zero-Key Demo: a scripted replay of the model's part on the demo paper. The tools, consent prompts and limits run for real, and the partner's network is really loaded from its own site; the partner's answer is scripted too. Paste a paper to check it by fixed rules, or use a live model: save a key, or take the shared free one. {toShared}
          </span>
        )}
        {toggle}
      </p>
    </div>
  );
}
