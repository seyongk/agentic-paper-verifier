import { useEffect, useMemo, useRef } from "react";
import { WorkerExecutor } from "@apv/core";
import { CheckCircle2, Circle, Loader2, Play, XCircle } from "lucide-react";
import { CHECKS, type CheckRun, type InteropCheck } from "../lib/interop.ts";
import { logRows } from "../lib/trace.ts";
import { LogLine } from "./ActivityLog.tsx";
import { Button, cx } from "./ui.tsx";

export type CheckState = { status: "running" } | { status: "done"; run: CheckRun } | { status: "crashed"; message: string };

interface ShownBy {
  spec: string;
  how: string;
  actions: Array<{ label: string; onClick: () => void }>;
}

// While a check runs its buttons stay focusable (aria-disabled), so keyboard focus is not lost.
const inert = "aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

/** Spec §6, item by item: the first four through this site's own flow, the rest run here. */
export function InteropChecks({
  results,
  setResults,
  runNow,
  partner,
  onShowFile,
  onAsk,
}: {
  results: Record<string, CheckState>;
  setResults: (update: (r: Record<string, CheckState>) => Record<string, CheckState>) => void;
  /** Runs every check once as this opens, for a link that asks for them. */
  runNow: boolean;
  /** The network the lead's methods_critic link points to, when it is a usable address. */
  partner: { host: string; name: string } | null;
  onShowFile: (file: "manifest" | "network") => void;
  /** Closes the inspector and sends a question to this site's network; null when that would not run as labelled. */
  onAsk: ((question: string) => void) | null;
}) {
  // Kept with the results in the inspector, so that leaving this tab during a run does not allow a second one.
  const busy = Object.values(results).some((r) => r.status === "running");
  // It starts a worker only when a check runs a bundle.
  const sandbox = useMemo(() => new WorkerExecutor(`${import.meta.env.BASE_URL}coded-tool-worker.js`), []);

  const run = async (ids: string[]) => {
    if (busy) return;
    for (const check of CHECKS.filter((c) => ids.includes(c.id))) {
      setResults((r) => ({ ...r, [check.id]: { status: "running" } }));
      let next: CheckState;
      try {
        next = { status: "done", run: await check.run(sandbox) };
      } catch (err) {
        next = { status: "crashed", message: err instanceof Error ? err.message : String(err) };
      }
      setResults((r) => ({ ...r, [check.id]: next }));
    }
  };
  const ranHere = useRef<HTMLElement>(null);
  const started = useRef(false);
  useEffect(() => {
    if (!runNow || started.current) return;
    started.current = true;
    ranHere.current?.scrollIntoView({ block: "start" });
    void run(CHECKS.map((c) => c.id));
  }, [runNow]);

  const shown: ShownBy[] = [
    {
      spec: "Publish a two-agent HOCON network and a manifest from an ordinary HTTPS web host.",
      how: "This site is static files on Cloudflare Pages. Its manifest lists one network of eight LLM agents and their tools, written as JSON, which HOCON accepts. Both files allow any site to read them (CORS).",
      actions: [
        { label: "agent-manifest.json", onClick: () => onShowFile("manifest") },
        { label: "paper_verifier.network.json", onClick: () => onShowFile("network") },
      ],
    },
    {
      spec: "Load and run that network in a browser with the site's published default router and model; if BYOK is offered, also demonstrate the user-selected path.",
      how: "The network runs in this tab. The manifest's default router is Otari with its default model; the publisher does not pay for inference, so it runs on the visitor's Otari key. “Use your own model” also takes OpenAI, Anthropic, Gemini and OpenRouter keys, or any OpenAI-compatible endpoint, and offers a shared free model with a daily limit. Without either, the Zero-Key Demo replays a scripted model while tools, consent and partner loading run for real.",
      actions: [],
    },
    {
      spec: "Call an internal agent and at least one grounded capability through MCP or a registered local site action.",
      how: "Asked to verify the paper, the lead calls three internal agents; they read it through registered site actions and recompute statistics with sandboxed coded tools. Asked about an effect size, a helper agent calls the Effect Size MCP server on another site once you agree.",
      actions: onAsk
        ? [
            { label: "Verify the claims", onClick: () => onAsk("Verify the key claims of this paper.") },
            { label: "Check an effect size (MCP)", onClick: () => onAsk("Is the effect size d = 0.54 consistent with t(58) = 2.10, and what effect could the study reliably detect?") },
          ]
        : [],
    },
    {
      spec: "After user approval, load an exact named network from a second origin and run it locally in the caller's browser.",
      how: partner
        ? `Asked about the study design, the lead loads the ${partner.name} network from ${partner.host} once you agree, and runs it in this tab on the same model.`
        : "The lead's partner link is not set to a usable address; bind one in the Call simulator tab.",
      actions: onAsk && partner ? [{ label: "Ask the partner", onClick: () => onAsk("Ask the methods critic whether the study design supports the causal claim.") }] : [],
    },
  ];

  const done = CHECKS.map((c) => results[c.id]).filter((s) => s?.status === "done" || s?.status === "crashed");
  const passed = done.filter((s) => s?.status === "done" && s.run.passed).length;

  return (
    <div className="space-y-5">
      <p className="text-[0.78125rem] leading-[1.1875rem] text-muted">
        Section 6 of the Worldwide Agentic Web MVP spec lists what an interoperable site must demonstrate. The first four items are this site's ordinary flow; the rest run here, with two security rules of section 5.
      </p>

      <section>
        <h3 className="text-[0.8125rem] font-semibold">Shown by this site's own flow</h3>
        <ol className="mt-2 space-y-2.5">
          {shown.map((s, i) => (
            <li key={i} className="flex gap-2.5 text-[0.78125rem] leading-[1.1875rem]">
              <span className="mt-px flex size-[1.125rem] shrink-0 items-center justify-center rounded-full bg-surface-2 font-mono text-[0.65625rem] text-muted" aria-hidden>
                {i + 1}
              </span>
              <div className="min-w-0">
                <p className="text-fg">“{s.spec}”</p>
                <p className="text-muted">{s.how}</p>
                {s.actions.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {s.actions.map((a) => (
                      <Button key={a.label} size="sm" onClick={a.onClick} className={a.label.endsWith(".json") ? "font-mono" : ""}>
                        {a.label}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* As tall as the panel, so that a link to the checks can scroll them to the top before they have results. */}
      <section ref={ranHere} className="min-h-[calc(100dvh-7rem)]">
        <div className="flex items-center gap-2">
          <h3 className="text-[0.8125rem] font-semibold">Run here</h3>
          <span role="status" className="text-[0.75rem] text-fg">
            {done.length > 0 ? `${passed} of ${done.length} passed` : ""}
          </span>
          <Button size="sm" variant="primary" className={cx("ml-auto", inert)} aria-disabled={busy} onClick={() => void run(CHECKS.map((c) => c.id))}>
            <Play className="size-3.5" aria-hidden /> Run all
          </Button>
        </div>
        <p className="mt-1 text-[0.78125rem] leading-[1.1875rem] text-muted">
          Each check runs this page's own agent runtime and model-router code against small stand-in sites that the page serves itself (<span className="font-mono">*.example</span>), with a made-up key; no other site is contacted. The verdict comes from what the runtime did and what each stand-in site received.
        </p>
        <div className="mt-3 space-y-2.5">
          {CHECKS.map((c, i) => (
            <div key={c.id}>
              {c.spec !== CHECKS[i - 1]?.spec && <p className="mb-1.5 text-[0.75rem] leading-[1.125rem] text-muted">Spec {c.section}: “{c.spec}”</p>}
              <CheckCard check={c} state={results[c.id]} busy={busy} onRun={() => void run([c.id])} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function CheckCard({ check, state, busy, onRun }: { check: InteropCheck; state: CheckState | undefined; busy: boolean; onRun: () => void }) {
  const run = state?.status === "done" ? state.run : null;
  const ok = run?.passed === true;
  return (
    <article className="rounded-lg border border-line px-3 py-2" aria-label={check.title}>
      <div className="flex items-start gap-2">
        {state?.status === "running" ? (
          <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-muted motion-reduce:animate-none" role="img" aria-label="Running" />
        ) : !state ? (
          <Circle className="mt-0.5 size-4 shrink-0 text-faint" role="img" aria-label="Not run" />
        ) : ok ? (
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" role="img" aria-label="Passed" />
        ) : (
          <XCircle className="mt-0.5 size-4 shrink-0 text-bad" role="img" aria-label={state.status === "crashed" ? "Could not run" : "Failed"} />
        )}
        <div className="min-w-0 flex-1">
          <h4 className="text-[0.8125rem] font-semibold">{check.title}</h4>
          {/* Only the one-line outcome is announced; the details below are there to read. */}
          <div role="status">
            {state?.status === "crashed" && <p className="mt-0.5 text-[0.78125rem] text-bad">The check could not run: {state.message}</p>}
            {run && <p className="mt-0.5 text-[0.78125rem] leading-[1.1875rem] text-fg">{run.headline}</p>}
          </div>
        </div>
        <Button size="sm" className={inert} aria-disabled={busy} aria-label={`${state ? "Run again" : "Run"}: ${check.title}`} onClick={onRun}>
          {state ? "Run again" : "Run"}
        </Button>
      </div>
      <div className="ml-6">
        {run?.error && (
          <p className="mt-1.5 rounded-md border border-bad/50 bg-surface px-2 py-1 font-mono text-[0.71875rem] leading-[1.0625rem] text-bad">
            <span className="font-sans text-muted">The runtime's error: </span>
            {run.error.code}: {run.error.message}
          </p>
        )}
        {run && <Measured run={run} />}
      </div>
    </article>
  );
}

/** What the verdict was computed from. It opens by itself only when the check did not pass. */
function Measured({ run }: { run: CheckRun }) {
  const rows = logRows(run.events, run.network);
  return (
    <details className="mt-1" open={!run.passed}>
      <summary className="cursor-pointer text-[0.75rem] text-accent hover:underline">What was measured, with the runtime trace ({rows.length} events)</summary>
      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[0.75rem] leading-[1.125rem] text-muted">
        {run.facts.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <div className="mt-1.5 max-h-64 overflow-y-auto rounded-md border border-line py-1">
        {rows.map((r) => (
          <LogLine key={r.id} r={r} />
        ))}
      </div>
    </details>
  );
}
