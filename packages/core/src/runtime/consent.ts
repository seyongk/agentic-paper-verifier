import { RuntimeError } from "../errors.ts";
import type { ConsentDecision, ConsentHandler, ConsentKind, ConsentRequest, JsonValue, PeerPolicy, RuntimeEvent } from "../types.ts";
import { newId } from "../util.ts";
import type { RunClock } from "./limits.ts";

type Emit = (event: DistributiveOmit<RuntimeEvent, "t" | "runId">) => void;
type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;

/** Kinds subject to the caller's peer policy (allowed_peers / deny_origins). */
const POLICY_KINDS: ReadonlySet<ConsentKind> = new Set(["peer_network", "mcp_discovery", "mcp_call"]);

/**
 * Session-wide consent state shared by every run on the page. A remembered approval is
 * scoped to the destination origin for the page session (spec §5): "Allow for this visit" on
 * one contact with an origin also covers its other contact kinds (MCP discovery, then calls).
 * Irreversible action confirmations are never remembered.
 */
export class ConsentMemory {
  /** Origin → the kind of the contact the visitor approved for the visit. */
  private readonly approved = new Map<string, ConsentKind>();
  has(kind: ConsentKind, origin: string): boolean {
    return kind !== "action_confirm" && this.approved.has(origin);
  }
  remember(kind: ConsentKind, origin: string): void {
    if (kind !== "action_confirm" && !this.approved.has(origin)) this.approved.set(origin, kind);
  }
  /** Origins approved this session, with the kind first approved, for the UI. */
  entries(): Array<{ kind: ConsentKind; origin: string }> {
    return [...this.approved].map(([origin, kind]) => ({ kind, origin }));
  }
  clear(): void {
    this.approved.clear();
  }
}

export interface ConsentGateOptions {
  pageOrigin: string;
  handler: ConsentHandler;
  memory: ConsentMemory;
  peerPolicy: PeerPolicy;
  allowedPeers: readonly string[];
  clock: RunClock;
  emit: Emit;
}

/** Applies origin policy, then asks the user (pausing the run clock) unless already approved. */
export class ConsentGate {
  private readonly o: ConsentGateOptions;
  constructor(options: ConsentGateOptions) {
    this.o = options;
  }

  /** Throws `origin_denied` when the caller's peer policy forbids the origin; contacts nothing. */
  assertAllowed(kind: ConsentKind, origin: string): void {
    if (origin === this.o.pageOrigin || !POLICY_KINDS.has(kind)) return;
    const { peerPolicy, allowedPeers } = this.o;
    if ((peerPolicy.deny_origins ?? []).includes(origin)) {
      throw new RuntimeError("origin_denied", `${origin} is on this site's deny list.`, origin);
    }
    if (peerPolicy.mode === "closed" && !allowedPeers.includes(origin)) {
      throw new RuntimeError("origin_denied", `${origin} is not one of this site's allowed peers.`, origin);
    }
  }

  /**
   * Obtain consent for one contact or irreversible action. Same-origin contacts other than
   * action confirmations need none. Throws `consent_declined` when the user says no.
   */
  async require(kind: ConsentKind, origin: string, purpose: string, agent: string, detail?: JsonValue): Promise<void> {
    this.assertAllowed(kind, origin);
    if (kind !== "action_confirm" && origin === this.o.pageOrigin) return;
    if (this.o.memory.has(kind, origin)) {
      this.o.emit({
        type: "consent.decided",
        requestId: "remembered",
        origin,
        decision: { approved: true, scope: "session" },
        remembered: true,
      });
      return;
    }
    const request: ConsentRequest = { id: newId("consent"), kind, origin, purpose, agent, ...(detail === undefined ? {} : { detail }) };
    this.o.emit({ type: "consent.requested", request });
    const decision: ConsentDecision = await this.o.clock.whilePaused(() => this.o.handler.request(request));
    this.o.emit({ type: "consent.decided", requestId: request.id, origin, decision, remembered: false });
    if (!decision.approved) {
      throw new RuntimeError("consent_declined", `The user declined: ${purpose}`, origin);
    }
    if (decision.scope === "session") this.o.memory.remember(kind, origin);
  }
}
