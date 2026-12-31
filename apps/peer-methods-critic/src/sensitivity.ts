import { sensitivityTTest, type TDesign } from "../../../packages/core/src/verifier/effect.ts";

/** What the page's form and the agent's tool both ask for. */
export interface SensitivityRequest {
  design: TDesign;
  n1: number;
  n2?: number;
  alpha?: number;
  tails?: 1 | 2;
}

export type SensitivityAnswer = { ok: true; detectable_d_80: number | null; explanation: string } | { ok: false; reason: string };

/** The one calculation of this site. A refused input is an answer, not an error: the reference runtime reports a thrown error as "may have happened". */
export function smallestDetectableEffect(request: SensitivityRequest): SensitivityAnswer {
  try {
    const { detectable_d_80, explanation } = sensitivityTTest(request);
    const which = request.design === "paired" ? " Here d is d_z, the mean difference divided by the standard deviation of the differences." : "";
    return { ok: true, detectable_d_80, explanation: explanation + which };
  } catch (err) {
    if (err instanceof RangeError) return { ok: false, reason: err.message };
    throw err;
  }
}

/** The page's large number: as the sentence below it rounds it (up, so that it does reach 80%), not a second rounding beside it. The form asks for a two-tailed test, which finds either direction. */
export function headlineOf(answer: SensitivityAnswer): string {
  const d = answer.ok ? /effects of d = (\S+) or larger/.exec(answer.explanation)?.[1] : undefined;
  return d ? `|d| ≥ ${d}` : "";
}

/** The action as the reference runtime registers it; `site-actions.ts` offers it to this page's agent and `bridge-actions.ts` to other sites. */
export const SENSITIVITY_ACTION = {
  name: "detectable_effect",
  description:
    "The smallest standardised effect (Cohen's d; d_z for paired data) a t test with these sample sizes detects with 80% power, computed from the noncentral t distribution. It needs no result of the study, so it describes the design alone. Call it once when the request gives the sample size of a comparison of two means. Changes nothing.",
  effect: "read",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["design", "n1"],
    properties: {
      design: { type: "string", enum: ["independent", "paired", "one_sample"], description: "\"independent\" for two separate groups, \"paired\" for the same people measured twice, \"one_sample\" for one group against a fixed value." },
      n1: { type: "integer", minimum: 2, maximum: 100000, description: "Size of group 1, from the request; for the other designs, the number of pairs or participants." },
      n2: { type: "integer", minimum: 2, maximum: 100000, description: "Size of group 2. Needed for independent groups, left out otherwise." },
      alpha: { type: "number", minimum: 0.0001, maximum: 0.2, description: "Significance level; .05 when left out." },
      tails: { type: "integer", enum: [1, 2], description: "2 when left out." },
    },
  },
  execute: (args: SensitivityRequest) => smallestDetectableEffect(args),
} as const;

/** The part of the reference runtime's action registry this site uses. */
export interface ActionRegistry {
  register(definition: Record<string, unknown>): void;
}
