import type { PaperDocument } from "@apv/core/verifier";
import { DEMO_PAPER } from "../demo/paper.ts";
import { RECORDED_PAPER, RECORDED_RUN } from "../demo/recorded.ts";

/** A live model with the visitor's key; without one, the scripted demo on the sample paper, the replay of a recorded run on the paper it was made with, or the rule-based check on any other. */
export type RunMode = "live" | "recorded" | "demo" | "rules";

/** What answers on this paper. When the visitor takes the script of the recorded run away or adds a file, it is another one: the recording has no reply about it. */
export const modeFor = (hasKey: boolean, paper: PaperDocument | null): RunMode =>
  hasKey ? "live" : !paper || paper.id === DEMO_PAPER.id ? "demo" : paper === RECORDED_PAPER ? "recorded" : "rules";

/**
 * What answers this question. The recording has a reply to the one it was made with, and the rules take
 * any other. Without the page's actions (the external-call simulator) neither can read the paper, so
 * the scripted demo answers.
 */
export function runModeFor(mode: RunMode, question: string, withActions: boolean): RunMode {
  if (mode === "live" || mode === "demo") return mode;
  if (!withActions) return "demo";
  return mode === "recorded" && question !== RECORDED_RUN.question ? "rules" : mode;
}
