/** The shared free model: a Worker we run (apps/free-model) that adds our key to one free model and caps use per day. */
export const FREE_MODEL_ORIGIN = "https://apv-free-model.apv-mcp-effect-size.workers.dev";

export interface FreeModelStatus {
  enabled: boolean;
  model: string;
  remaining_today: number;
}

/** The Worker's answer, or null when it is unreachable, off or not for this origin. Asked when the visitor opens the model settings, not on page load. */
export async function fetchFreeModelStatus(signal?: AbortSignal): Promise<FreeModelStatus | null> {
  try {
    const res = await fetch(`${FREE_MODEL_ORIGIN}/status`, { credentials: "omit", referrerPolicy: "no-referrer", ...(signal ? { signal } : {}) });
    if (!res.ok) return null;
    const s = (await res.json()) as Partial<FreeModelStatus>;
    return s.enabled === true && typeof s.model === "string" && typeof s.remaining_today === "number" && s.remaining_today > 0 ? (s as FreeModelStatus) : null;
  } catch {
    return null;
  }
}
