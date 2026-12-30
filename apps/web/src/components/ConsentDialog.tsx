import { useEffect, useRef, type MouseEvent } from "react";
import { Globe2, Network, Plug, ShieldAlert } from "lucide-react";
import type { ConsentKind } from "@apv/core";
import { runsOn, shortPurpose } from "../lib/consent-text.ts";
import { humanize } from "../lib/trace.ts";
import type { Session } from "../session.ts";
import { Button, JsonView } from "./ui.tsx";

const COPY: Record<ConsentKind, { title: string; icon: typeof Globe2; body: string; how?: string }> = {
  peer_network: {
    title: "Load an agent network from another site?",
    icon: Network,
    body: "Its agents run here in your browser; a tool it shares runs on its own page. So that site can receive this request. It gets no key and no private context.",
    how: "Its published files are fetched, checked, and run here {runs}. A tool it shares runs on its page in a hidden frame, on input its agents write from the request above.",
  },
  mcp_discovery: { title: "Connect to an MCP server?", icon: Plug, body: "The server is asked which tools it offers." },
  mcp_call: { title: "Call a tool on an MCP server?", icon: Plug, body: "The arguments below are sent to that server." },
  third_party_fetch: { title: "Contact a third-party service?", icon: Globe2, body: "This page's tool sends the request below to that service." },
  action_confirm: { title: "Confirm this action?", icon: ShieldAlert, body: "This action cannot be undone." },
};

const SELF_AS_PEER: (typeof COPY)[ConsentKind] = { title: "Load this site's agent network as a caller would?", icon: Network, body: "Its published files are fetched, checked, and run here in your browser {runs}, the way another site's page would run them." };

/**
 * The runtime asks before contacting another origin and before irreversible actions. A
 * native <dialog>: Escape answers No, as does closing it.
 */
export function ConsentDialog({ session }: { session: Session }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const current = session.consents[0];

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (current && !d.open) d.showModal();
    if (!current && d.open) d.close();
    // Requests can queue, and the next one takes the same place: start each at its title, not on
    // a button, so that a key pressed for the last one does not answer this one unread.
    title.current?.focus();
  }, [current]);

  if (!current) return <dialog ref={ref} className="hidden" />;
  const { request } = current;
  const sameOrigin = request.origin === location.origin;
  // The Inspector's simulated caller loads this site's own network, as another site's page would.
  const copy = request.kind === "peer_network" && sameOrigin ? SELF_AS_PEER : COPY[request.kind];
  const Icon = copy.icon;
  // What the other site's agents, and through them its shared tools, will read.
  const { request: sent, ...rest } = (request.kind === "peer_network" ? (request.detail ?? {}) : {}) as { request?: unknown };
  const detail = typeof sent === "string" ? rest : request.detail;
  const told = (text: string) => text.replace("{runs}", runsOn(session.runMode, session.sharedModel));
  const answer = (approved: boolean, scope: "once" | "session" = "once") => session.answerConsent(request.id, { approved, scope });
  // The second click of a double click lands on the next request.
  const onClick = (...decision: Parameters<typeof answer>) => (e: MouseEvent) => {
    if (e.detail < 2) answer(...decision);
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="apv-consent-title"
      onCancel={(e) => {
        e.preventDefault();
        answer(false);
      }}
      className="m-auto w-[min(92vw,30rem)] rounded-2xl border border-line bg-surface p-0 text-fg shadow-2xl"
    >
      <div className="p-5">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-warn-soft text-warn">
            <Icon className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 ref={title} id="apv-consent-title" tabIndex={-1} className="text-[0.9375rem] leading-5 font-semibold outline-none!">
              {copy.title}
            </h2>
            <p className="mt-1 text-[0.78125rem] leading-[1.125rem] text-muted">
              {humanize(request.agent)} asks to {shortPurpose(request.purpose, request.kind)}
            </p>
          </div>
        </div>
        <div className="mt-4 rounded-xl border border-line bg-surface-2 p-3">
          <div className="text-[0.6875rem] font-medium tracking-wide text-muted uppercase">{sameOrigin ? "This site" : "Destination"}</div>
          <div className="mt-0.5 font-mono text-[0.8125rem] break-all text-peer">{request.origin}</div>
          {typeof sent === "string" && (
            <>
              <div className="mt-2.5 text-[0.6875rem] font-medium tracking-wide text-muted uppercase">Request</div>
              <p className="mt-0.5 max-h-28 overflow-y-auto text-[0.78125rem] leading-[1.125rem] whitespace-pre-wrap">{sent}</p>
            </>
          )}
          <p className="mt-2.5 text-[0.75rem] leading-[1.125rem] text-muted">{told(copy.body)}</p>
          {(copy.how || detail !== undefined) && (
            <details className="mt-2">
              <summary className="cursor-pointer text-[0.75rem] text-muted">{copy.how ? "How it runs" : "Details"}</summary>
              {copy.how && <p className="mt-1 text-[0.75rem] leading-[1.125rem] text-muted">{told(copy.how)}</p>}
              {detail !== undefined && <JsonView value={detail} className="mt-1 max-h-40 rounded-md bg-surface p-2" />}
            </details>
          )}
        </div>
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">
        <Button onClick={onClick(false)}>No</Button>
        {request.kind !== "action_confirm" && <Button onClick={onClick(true, "session")}>Allow this site for this visit</Button>}
        <Button variant="primary" onClick={onClick(true)}>
          {request.kind === "action_confirm" ? "Allow" : "Allow once"}
        </Button>
      </div>
    </dialog>
  );
}
