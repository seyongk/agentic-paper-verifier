import type { AgentManifest, LoadedNetwork } from "@apv/core";
import { siteOverview, type Fields, type Use } from "../lib/site-overview.ts";
import { humanize } from "../lib/trace.ts";
import { modelContextOf, type PageTool } from "../lib/page-tools.ts";
import { Button, CopyText, cx } from "./ui.tsx";

const ELSEWHERE = "border-dashed border-peer text-peer";
const CHIP: Record<Use["where"], string> = { agent: "border-transparent bg-accent-soft text-accent", page: "border-line text-fg", sandbox: "border-transparent bg-warn-soft text-fg", site: ELSEWHERE, mcp: ELSEWHERE };
const LEGEND: [Use["where"], string][] = [["agent", "Another of these agents"], ["sandbox", "Sandboxed code"], ["page", "Tool of this page"], ["site", "Another site or MCP server, after you agree"]];
const Chip = ({ where, plain, children }: { where: Use["where"]; plain?: boolean; children: string }) => (
  <span className={cx("rounded-md border px-1.5 py-0.5 text-[0.6875rem] leading-4 break-all", where !== "agent" && !plain && "font-mono", CHIP[where])}>{children}</span>
);

const say = (fields: Fields) => (fields === "all" ? "every field" : fields.join(", ") || "nothing");

/** The published files read for a person: how another site calls this network, what then runs, and what the files declare. */
export function SiteOverview({ manifest, network, browserTools, registered, onTry }: { manifest: AgentManifest; network: LoadedNetwork; browserTools: readonly PageTool[]; registered: number; onTry: () => void }) {
  const o = siteOverview(manifest, network);
  const tools = `"tools": ["${o.address}"]`;
  const bundle = manifest.coded_tools;
  const digest = bundle?.integrity?.split(/\s+/)[0];
  const facts: [string, string, string][] = [
    ["Other sites", manifest.peer_policy.note ?? "", "peer_policy"],
["Private context", `Sent to a network these agents call: ${say(o.privateFields.sent)}. Taken back from it: ${say(o.privateFields.accepted)}. Returned to a calling site: ${say(o.privateFields.returned)}.`, "allow"],
    ["Tools of this page", o.effects ? `${o.effects.read} only read, ${o.effects.reversible} write to this page and can be undone, ${o.effects.irreversible} cannot be undone.` : "", "actions"],
    ["Sandboxed code", bundle ? `${bundle.bundle}${digest ? `, refused unless its bytes match ${digest.slice(0, 19)}…` : ""}` : "", "coded_tools"],
  ];
  return (
    <div className="space-y-6">
      <section>
        <h3 className="text-[0.9375rem] font-semibold">Call these agents from your site</h3>
        <p className="mt-1 text-[0.78125rem] leading-[1.1875rem] text-muted">List one address among an agent's tools. Your visitor's browser loads our files and runs our agents there, on your site's runtime and model.</p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-surface-2 px-3 py-2">
          <code className="min-w-0 flex-1 font-mono text-[0.8125rem] leading-5 break-words">{tools}</code>
          <CopyText label="Copy" text={() => tools} />
        </div>
        <p className="mt-2 text-[0.75rem] leading-[1.125rem] text-muted">
          {o.takes.map((t) => (
            <span key={t.name}>
              It takes <span className="font-mono text-fg">{t.name}</span>: {t.description}{" "}
            </span>
          ))}
          Put the numbers to check in it: the tools that read the paper open on this page stay here.
        </p>
        <Button size="sm" className="mt-2" onClick={onTry}>
          Try a call from another site
        </Button>
      </section>

      <section>
        <h3 className="text-[0.9375rem] font-semibold">The {o.agents.length} agents, and what each can use</h3>
        <p className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {LEGEND.map(([where, text]) => (
            <Chip key={where} where={where} plain>
              {text}
            </Chip>
          ))}
        </p>
        <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
          {o.agents.map((a) => (
            <li key={a.name} className="px-3 py-2.5">
              <p className="text-[0.8125rem] font-semibold">
                {humanize(a.name)} <span className="ml-1 font-mono text-[0.6875rem] font-normal text-muted">{a.name}</span>
              </p>
              <p className="mt-0.5 text-[0.75rem] leading-[1.125rem] text-muted">{a.does}</p>
              <p className="mt-1.5 flex flex-wrap gap-1">
                {a.uses.map((u, i) => (
                  <Chip key={i} where={u.where}>
                    {u.where === "agent" ? humanize(u.name) : u.where === "mcp" ? `MCP ${u.name}` : u.name}
                  </Chip>
                ))}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3 className="text-[0.9375rem] font-semibold">For your browser's own agent</h3>
        <p className="mt-1 text-[0.78125rem] leading-[1.1875rem] text-muted">
          This page also offers its checks through WebMCP, a proposed web standard that lets an assistant built into the browser call a page's tools. They only read, and use no model and no key.{" "}
          {modelContextOf(document) ? `This browser has it, and ${registered} of the ${browserTools.length} tools are registered.` : "This browser does not have it yet; Chrome tries it out from version 149, behind a flag."}
        </p>
        <p className="mt-2 flex flex-wrap gap-1">
          {browserTools.map((t) => (
            <Chip key={t.name} where={network.agents.has(t.name) ? "sandbox" : "page"}>
              {t.name}
            </Chip>
          ))}
        </p>
      </section>

      <section>
        <h3 className="text-[0.9375rem] font-semibold">What the files declare</h3>
        <dl className="mt-2 divide-y divide-line rounded-lg border border-line">
          {facts.filter(([, text]) => text).map(([name, text, field]) => (
            <div key={name} className="flex flex-wrap gap-x-3 gap-y-0.5 px-3 py-2 text-[0.75rem] leading-[1.125rem]">
              <dt className="w-36 shrink-0 font-medium">
                {name} <span className="block font-mono text-[0.6875rem] font-normal text-muted">{field}</span>
              </dt>
              <dd className="min-w-56 flex-1 text-muted">{text}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
