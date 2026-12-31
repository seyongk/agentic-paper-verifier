/** The shared free model: a Worker we run (apps/free-model) that adds our key to one free model and caps use per day. */
export const FREE_MODEL_ORIGIN = "https://apv-free-model.apv-mcp-effect-size.workers.dev";

export interface FreeModelStatus {
  model: string;
  /** For all visitors together, until 00:00 UTC. */
  remaining_today: number;
  /** Of these, for this visitor's network address. */
  remaining_for_you: number;
}

/** The smallest check, a comparison of code and Methods, takes this many. */
export const FEWEST_REQUESTS = 3;
/** What a check of a whole paper usually takes. */
export const WHOLE_PAPER_REQUESTS = 18;

/** The Worker's answer, or null when it is off, unreachable or not for this origin. Asked when the visitor opens the model settings, not on page load. */
export async function fetchFreeModelStatus(signal?: AbortSignal): Promise<FreeModelStatus | null> {
  try {
    const limit = AbortSignal.timeout(15_000);
    const res = await fetch(`${FREE_MODEL_ORIGIN}/status`, { credentials: "omit", referrerPolicy: "no-referrer", signal: signal ? AbortSignal.any([signal, limit]) : limit });
    if (!res.ok) return null;
    const { enabled, model, remaining_today, remaining_for_you } = (await res.json()) as Record<string, unknown>;
    return enabled === true && typeof model === "string" && typeof remaining_today === "number" && typeof remaining_for_you === "number" ? { model, remaining_today, remaining_for_you } : null;
  } catch {
    return null;
  }
}
