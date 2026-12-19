import { RuntimeError } from "../errors.ts";
import type { ExecutionLimits } from "../types.ts";

export const DEFAULT_LIMITS: ExecutionLimits = {
  maxDepth: 2,
  maxAgentInvocations: 40,
  maxRemoteCalls: 12,
  maxConcurrency: 4,
  maxElapsedMs: 180_000,
  maxStepsPerAgent: 10,
  maxHistoryMessages: 20,
};

/** Runtime-defined maximums; a network or page cannot raise a limit above these (spec §3.1). */
export const MAX_LIMITS: ExecutionLimits = {
  maxDepth: 4,
  maxAgentInvocations: 120,
  maxRemoteCalls: 40,
  maxConcurrency: 8,
  maxElapsedMs: 600_000,
  maxStepsPerAgent: 25,
  maxHistoryMessages: 60,
};

/** Merge overrides over the defaults and clamp every value to [1, MAX] (depth to [0, MAX]). */
export function resolveLimits(overrides: Partial<ExecutionLimits> = {}): ExecutionLimits {
  const out = { ...DEFAULT_LIMITS };
  for (const key of Object.keys(DEFAULT_LIMITS) as Array<keyof ExecutionLimits>) {
    const v = overrides[key];
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    const min = key === "maxDepth" ? 0 : 1;
    out[key] = Math.min(MAX_LIMITS[key], Math.max(min, Math.floor(v)));
  }
  return out;
}

/**
 * Wall-clock budget for one run. Time spent waiting on the user (consent, confirmation)
 * is paused and not charged. `signal` aborts when the budget runs out.
 */
export class RunClock {
  private readonly startedAt = performance.now();
  private pausedTotal = 0;
  private pausedSince: number | null = null;
  private pauseDepth = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly controller = new AbortController();
  readonly signal: AbortSignal = this.controller.signal;

  private readonly maxMs: number;

  constructor(maxMs: number) {
    this.maxMs = maxMs;
    this.arm();
  }

  /** Charged milliseconds so far. */
  elapsed(): number {
    const now = performance.now();
    const paused = this.pausedTotal + (this.pausedSince === null ? 0 : now - this.pausedSince);
    return now - this.startedAt - paused;
  }

  /** Milliseconds since the run started, including pauses; used for event timestamps. */
  sinceStart(): number {
    return performance.now() - this.startedAt;
  }

  async whilePaused<T>(fn: () => Promise<T>): Promise<T> {
    if (this.pauseDepth++ === 0) {
      this.pausedSince = performance.now();
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
    }
    try {
      return await fn();
    } finally {
      if (--this.pauseDepth === 0 && this.pausedSince !== null) {
        this.pausedTotal += performance.now() - this.pausedSince;
        this.pausedSince = null;
        this.arm();
      }
    }
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private arm(): void {
    if (this.controller.signal.aborted) return;
    const remaining = this.maxMs - this.elapsed();
    if (remaining <= 0) {
      this.controller.abort(new RuntimeError("limit_exceeded", `The run used its ${Math.round(this.maxMs / 1000)} s time budget.`));
      return;
    }
    this.timer = setTimeout(() => this.arm(), remaining);
  }
}

/** Counts charged against per-run limits. Throws `limit_exceeded` before the limit is crossed. */
export class RunBudget {
  private invocations = 0;
  private remoteCalls = 0;

  readonly limits: ExecutionLimits;
  private readonly onExceeded: (limit: keyof ExecutionLimits, detail: string) => void;

  constructor(limits: ExecutionLimits, onExceeded: (limit: keyof ExecutionLimits, detail: string) => void) {
    this.limits = limits;
    this.onExceeded = onExceeded;
  }

  chargeInvocation(agent: string): void {
    if (this.invocations >= this.limits.maxAgentInvocations) {
      this.fail("maxAgentInvocations", `Agent invocation limit (${this.limits.maxAgentInvocations}) reached before "${agent}".`);
    }
    this.invocations++;
  }

  /** Check, without charging, that one more remote call fits; used before asking for consent. */
  assertRemoteCallAvailable(target: string): void {
    if (this.remoteCalls >= this.limits.maxRemoteCalls) {
      this.fail("maxRemoteCalls", `Remote call limit (${this.limits.maxRemoteCalls}) reached before contacting ${target}.`);
    }
  }

  chargeRemoteCall(target: string): void {
    this.assertRemoteCallAvailable(target);
    this.remoteCalls++;
  }

  assertDepth(depth: number, target: string): void {
    if (depth > this.limits.maxDepth) {
      this.fail("maxDepth", `Composition depth limit (${this.limits.maxDepth}) reached before loading ${target}.`);
    }
  }

  private fail(limit: keyof ExecutionLimits, detail: string): never {
    this.onExceeded(limit, detail);
    throw new RuntimeError("limit_exceeded", detail);
  }
}

/** Bounds concurrent tool calls within one agent step. */
export class Semaphore {
  private active = 0;
  private readonly queue: Array<() => void> = [];
  private readonly max: number;
  constructor(max: number) {
    this.max = max;
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((resolve) => this.queue.push(resolve));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}
