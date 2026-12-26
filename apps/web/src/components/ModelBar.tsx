import { useEffect, useState } from "react";
import { ChevronRight, KeyRound, ShieldCheck, Sparkles } from "lucide-react";
import type { ProviderId } from "@apv/core";
import { fetchFreeModelStatus, type FreeModelStatus } from "../lib/free-model.ts";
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
  const { settings, apiKey, mode } = session;
  const [provider, setProvider] = useState<ProviderId>(settings.provider);
  const [model, setModel] = useState(settings.model);
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl);
  const [key, setKey] = useState("");
  // The key-free explanation is one line until "More" opens it, so the first screen and the report stay in view.
  const [moreFor, setMoreFor] = useState<string | null>(null);
  const shared = settings.provider === "publisher" && !!apiKey;
  // Asked once, when the visitor first opens these settings; the Worker answers only while it is switched on.
  const [opened, setOpened] = useState(false);
  const [free, setFree] = useState<FreeModelStatus | null>(null);
  useEffect(() => {
    if (!opened) return;
    const c = new AbortController();
    void fetchFreeModelStatus(c.signal).then(setFree);
    return () => c.abort();
  }, [opened]);
  const keyFree = mode !== "live";
  const brief = keyFree && moreFor !== mode;
  const toggle = keyFree && (
    <button type="button" aria-expanded={!brief} aria-label={brief ? "More about this key-free mode" : "Less about this key-free mode"} className="shrink-0 self-end underline underline-offset-2" onClick={() => setMoreFor(brief ? mode : null)}>
      {brief ? "More" : "Less"}
    </button>
  );

  const choose = (id: ProviderId) => {
    setProvider(id);
    setModel(presetOf(id).model);
  };
  const onKey = (value: string) => {
    setKey(value);
    const detected = providerForKey(value);
    if (detected && detected.id !== provider) choose(detected.id);
  };
  const save = () => {
    if (!key.trim()) return;
    session.saveKey(provider, key, model, baseUrl);
    setKey("");
  };
  const preset = presetOf(provider);

  return (
    <div className="border-b border-line bg-surface-2/60 px-3 py-2">
      <details className="group/key" onToggle={(e) => e.currentTarget.open && setOpened(true)}>
        <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[0.78125rem] font-medium text-fg [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-3.5 shrink-0 text-muted transition-transform group-open/key:rotate-90 motion-reduce:transition-none" aria-hidden />
          <KeyRound className="size-3.5 shrink-0 text-muted" aria-hidden />
          <span className="min-w-0 text-pretty">
            {apiKey ? "Change your model or key" : "Use your own model"}{" "}
            <span className="font-normal text-muted">{apiKey ? `· ${presetOf(settings.provider).label}` : "· optional; your key goes only to its provider"}</span>
          </span>
        </summary>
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
              placeholder={apiKey ? "Key saved in this browser · paste to replace" : `Paste your ${preset.label} API key`}
              className="h-8 w-full rounded-lg border border-line bg-surface pr-2 pl-7 font-mono text-[0.75rem] placeholder:font-sans placeholder:text-faint"
            />
          </div>
          {/* Filled only once a key is typed: before that, the sample question is the page's one primary action. */}
          <Button type="submit" variant={key.trim() ? "primary" : "secondary"} size="sm" className="h-8" data-agent-check="key-save" disabled={!key.trim()}>
            Save key
          </Button>
        </form>
        {free && !shared && (
          <p className="mt-1.5 flex flex-col items-start gap-1.5 text-[0.71875rem] text-muted">
            <Button type="button" variant="secondary" size="sm" className="h-7" onClick={() => session.useSharedModel(free.model)}>
              Use the shared free model
            </Button>
            <span>No key needed, limited per day ({free.remaining_today} requests left today for all visitors; a full check takes about 18). The paper text goes through our server to <span className="font-mono">{free.model}</span> on OpenRouter, whose free models may keep prompts.</span>
          </p>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.71875rem] text-muted">
          <label className="flex items-center gap-1 pointer-coarse:w-full">
            <span>Model</span>
            <input
              aria-label="Model name"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              onBlur={() => apiKey && provider === settings.provider && model !== settings.model && session.saveKey(provider, apiKey, model, baseUrl)}
              className="h-6 w-60 rounded-md border border-line bg-surface px-1.5 font-mono text-[0.6875rem] pointer-coarse:min-w-0 pointer-coarse:flex-1"
            />
          </label>
          {provider === "custom" && (
            <label className="flex items-center gap-1">
              <span>Base URL</span>
              <input aria-label="Base URL" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://…/v1" className="h-6 w-52 rounded-md border border-line bg-surface px-1.5 font-mono text-[0.6875rem]" />
            </label>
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
      </details>
      <p className={cx("mt-2 flex items-start gap-1.5 rounded-lg px-2 py-1.5 text-[0.71875rem] leading-4", mode === "live" ? "bg-ok-soft text-ok" : "bg-accent-soft text-accent")}>
        {mode === "live" ? <ShieldCheck className="mt-px size-3.5 shrink-0" aria-hidden /> : <Sparkles className="mt-px size-3.5 shrink-0" aria-hidden />}
        {mode === "live" ? (
          <span>
            Live: {presetOf(settings.provider).label} · <span className="font-mono">{settings.model}</span>. {shared ? "The paper text goes through our server to the model's provider; use is limited per day. A reload ends this." : "Your key stays in this browser and goes only to the provider."}
          </span>
        ) : brief ? (
          <span className="flex flex-1 flex-wrap gap-x-3">
            <span>
              <strong className="font-semibold">{mode === "rules" ? "Fixed rules:" : "Scripted:"}</strong> {mode === "rules" ? "no key, so no model is used." : "all model answers, the partner's too."}
            </span>
            <span>
              <strong className="font-semibold">Real:</strong> tools, partner sites' files, consent.
            </span>
          </span>
        ) : mode === "rules" ? (
          <span>
            Rule-based check: with no key, the agents follow fixed rules on any paper but the fictional sample. They recompute APA-style test results, ratios with confidence intervals, percentages and means, check an eta squared after an F test on the Effect Size MCP server if you allow it, and look up a DOI printed at the top. Save a key to have a live model read it.
          </span>
        ) : (
          <span>
            Zero-Key Demo: a scripted replay of the model's part on the demo paper. The tools, consent prompts and limits run for real, and the partner's network is really loaded from its own site; the partner's answer is scripted too. Paste a paper to check it by fixed rules, or save a key to use a live model.
          </span>
        )}
        {toggle}
      </p>
    </div>
  );
}
