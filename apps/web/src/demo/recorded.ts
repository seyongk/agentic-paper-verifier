import type { ModelRequest, ScriptPolicy } from "@apv/core";
import type { PaperDocument } from "@apv/core/verifier";
import data from "./recorded-run.json" with { type: "json" };
import { requestHash } from "./request-hash.ts";

/** One reply of the live model, word for word, with the seconds since the question at which the request went out, the first word came and the reply ended. */
export interface RecordedReply {
  agent: string;
  /** `requestHash` of the request it answered. */
  request: string;
  text?: string;
  toolCalls?: Array<{ id: string; name: string; arguments: Record<string, string> }>;
  sent: number;
  firstWord: number;
  ended: number;
}

export interface RecordedRun {
  question: string;
  model: string;
  /** Host the model was called at. */
  via: string;
  at: string;
  site: string;
  /** From the question to the answer. */
  seconds: number;
  replies: RecordedReply[];
}

/**
 * A published paper (CC BY 4.0; authors, figures and tables at its DOI) with the R script its authors share,
 * and the replies a live model gave on the public site when it was asked about them. Written by
 * scripts/eval/make-recording.mjs; docs/eval/recorded-run.md says how the run was made and chosen.
 */
export const RECORDED_PAPER = data.paper as PaperDocument;
export const RECORDED_RUN = data.run as RecordedRun;

/** How many times faster than the live model the replies are played. */
export const PLAYBACK_SPEED = 4;

/**
 * The first step of the lead agent, which only passes the recorded question on to the code check. Its
 * instructions also cover the site's other questions and grow with them, so this one step is not bound to them.
 */
const passesOn = ({ messages, tools = [] }: ModelRequest, question: string) =>
  messages.length === 2 && messages[1]!.role === "user" && messages[1]!.content === question && tools.some((t) => t.function.name === "code_checker");

/**
 * Gives a recorded reply of the two readers only to the very request it answered, so that it is never
 * shown for another question, another paper or readers that were changed since.
 */
export function createRecordedPolicy(run: RecordedRun, speed = PLAYBACK_SPEED): ScriptPolicy {
  return async (request) => {
    const hash = await requestHash(request);
    const reply = run.replies.find((r) => r.request === hash) ?? (passesOn(request, run.question) ? run.replies[0] : undefined);
    if (!reply) throw new Error("The recorded run has no reply to this request. Save a key to ask a live model.");
    return {
      ...(reply.text === undefined ? {} : { text: reply.text }),
      ...(reply.toolCalls ? { toolCalls: reply.toolCalls } : {}),
      thinkMs: ((reply.firstWord - reply.sent) * 1000) / speed,
      writeMs: ((reply.ended - reply.firstWord) * 1000) / speed,
    };
  };
}
