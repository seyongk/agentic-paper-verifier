// Built to /bridge/bridge-actions.js, which bridge/agent-manifest.json names: the action bridge
// loads it when another agent site frames it. Every site may call the action, since it is
// arithmetic on the numbers the caller sends and reads nothing of this site or its visitors.
import { SENSITIVITY_ACTION, type ActionRegistry } from "./sensitivity.ts";

export function registerActions(actions: ActionRegistry): void {
  actions.register({ ...SENSITIVITY_ACTION, availability: "bridge", callerOrigins: ["*"] });
}
