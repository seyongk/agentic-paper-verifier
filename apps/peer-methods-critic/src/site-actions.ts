// Built to /site-actions.js, which agent-manifest.json names in `actions.module`: the reference
// runtime loads it on this site's own page and offers the action to this site's agent.
import { SENSITIVITY_ACTION, type ActionRegistry } from "./sensitivity.ts";

export function registerActions(actions: ActionRegistry): void {
  actions.register({ ...SENSITIVITY_ACTION });
}
