import { useCallback, useEffect, useRef, useState } from "react";
import { Braces, FileSearch, Moon, Sun } from "lucide-react";
import { ActivityLog } from "./components/ActivityLog.tsx";
import { AgentGraph } from "./components/AgentGraph.tsx";
import { ChatPanel } from "./components/ChatPanel.tsx";
import { ConsentDialog } from "./components/ConsentDialog.tsx";
import { Inspector } from "./components/Inspector.tsx";
import { PaperPanel } from "./components/PaperPanel.tsx";
import { Badge, Button, cx } from "./components/ui.tsx";
import { storage } from "./lib/storage.ts";
import { useSession } from "./session.ts";

/** A network address from `?check=…`, which opens the Agent Inspector's network check filled in (it runs on the visitor's click). */
const CHECK_PARAM = (() => {
  const v = new URLSearchParams(location.search).get("check")?.trim() ?? "";
  return v && v.length <= 2048 ? v : null;
})();

/** `?spec-checks` opens the Agent Inspector on the specification's checks and runs them; they contact no other site. */
const SPEC_CHECKS_PARAM = new URLSearchParams(location.search).has("spec-checks");

export function App() {
  const session = useSession();
  const [theme, setTheme] = useState(storage.theme);
  const [inspecting, setInspecting] = useState(CHECK_PARAM !== null || SPEC_CHECKS_PARAM);
  // The link's address fills only the first opening; closing drops it from the address bar too.
  const [probe, setProbe] = useState(CHECK_PARAM);
  const [specChecks, setSpecChecks] = useState(SPEC_CHECKS_PARAM && CHECK_PARAM === null);
  const closeInspector = useCallback(() => {
    setInspecting(false);
    setProbe(null);
    setSpecChecks(false);
    const url = new URL(location.href);
    if (url.searchParams.has("check") || url.searchParams.has("spec-checks")) {
      url.searchParams.delete("check");
      url.searchParams.delete("spec-checks");
      history.replaceState(history.state, "", url);
    }
  }, []);
  // A run that ends with a report gives it the middle column's room, after a moment in which the finished
  // graph is seen; a new run brings the agents back. A visitor who chose "Show agents" keeps them.
  const [wideChosen, setWide] = useState(false);
  const wide = wideChosen && !session.running;
  const autoWide = useRef(true);
  const chooseWide = (next: boolean) => {
    autoWide.current = next;
    setWide(next);
  };
  const endedWithReport = !session.running && !!session.chat.at(-1)?.report;
  useEffect(() => {
    if (session.running) setWide(false);
    // Below lg the columns are stacked, so nothing competes with the report.
    if (!endedWithReport || !autoWide.current || !matchMedia("(min-width: 1024px)").matches) return;
    const timer = setTimeout(() => autoWide.current && setWide(true), 1200);
    return () => clearTimeout(timer);
  }, [session.running, endedWithReport]);
  // The Paste view is open: what is typed there is not the open paper yet, which the conversation says.
  const [pasting, setPasting] = useState(false);
  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    storage.saveTheme(next);
    setTheme(next);
  };

  // A question can start a run of another mode than the paper's: the rules on the paper of the recorded run.
  const mode = session.running ? session.runMode : session.mode;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-4">
        <div className="flex items-center gap-2.5">
          <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
            <rect width="32" height="32" rx="8" fill="var(--accent)" />
            <path d="M9 16.5l4.5 4.5L23 11.5" fill="none" stroke="var(--accent-fg)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div className="leading-tight">
            <h1 className="text-[0.9375rem] font-semibold tracking-tight">Paper &amp; Pipeline Verifier</h1>
            <p className="hidden text-[0.71875rem] text-muted sm:block">Open agents that check a paper against its own numbers, code and public record</p>
          </div>
        </div>
        <Badge tone={mode === "live" ? "ok" : "accent"} className="ml-1 max-sm:hidden">
          <span>
            {mode === "live" ? "Live model" : mode === "recorded" ? "Recorded live run" : mode === "rules" ? "Rule-based check" : "Zero-Key Demo"}
            {mode === "demo" && <span className="max-xl:hidden">: no API key needed</span>}
          </span>
        </Badge>
        <div className="ml-auto flex items-center gap-1">
          <a href="/real-papers" target="_blank" rel="noopener" aria-label="Found in real papers" className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[0.8125rem] text-muted hover:bg-surface-2 hover:text-fg">
            <FileSearch className="size-4" aria-hidden /> <span className="hidden md:inline">Found in real papers</span>
          </a>
          <Button variant="ghost" size="sm" onClick={() => setInspecting(true)} aria-label="Agent Inspector">
            <Braces className="size-4" aria-hidden /> <span className="hidden sm:inline">Agent Inspector</span>
          </Button>
          <Button variant="ghost" size="sm" onClick={toggleTheme} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}>
            {theme === "dark" ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
          </Button>
        </div>
      </header>

      <main
        className={cx(
          "grid min-h-0 flex-1 gap-3 overflow-y-auto p-3 lg:overflow-hidden",
          wide
            ? "lg:grid-cols-[minmax(260px,36fr)_minmax(420px,64fr)]"
            : "lg:grid-cols-[minmax(260px,21fr)_minmax(396px,52fr)_minmax(320px,27fr)] 2xl:grid-cols-[minmax(280px,25fr)_minmax(420px,45fr)_minmax(340px,30fr)]",
        )}
      >
        <ChatPanel session={session} pasting={pasting} wide={wide} onWide={chooseWide} className="order-first h-[78vh] lg:order-last lg:h-auto" />
        <PaperPanel session={session} pasting={pasting} onPasting={setPasting} className="h-[60vh] lg:order-first lg:h-auto" />
        {/* The graph is unmounted, not hidden: React Flow measures a hidden pane as zero and writes NaN
            sizes (it fits itself again when it comes back). The log is only hidden, so the rows a
            visitor opened and where they scrolled are still there after "Show agents". */}
        <div className={cx("min-h-0 gap-3 lg:grid-rows-[57fr_43fr]", wide ? "hidden" : "grid")}>
          {!wide && <AgentGraph session={session} theme={theme} className="h-[52vh] lg:h-auto" />}
          <ActivityLog session={session} className="h-[40vh] lg:h-auto" />
        </div>
      </main>

      <ConsentDialog session={session} />
      {inspecting && <Inspector session={session} onClose={closeInspector} probe={probe} specChecks={specChecks} />}
    </div>
  );
}
