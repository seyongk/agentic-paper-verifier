import { FileSearch } from "lucide-react";
import { REAL_FINDING } from "../demo/real-finding.ts";
import { Panel, cx } from "./ui.tsx";

const MARK = "rounded-sm bg-mark/25 px-0.5 font-semibold text-inherit";

/** What a run can find, in the activity log's place until the first run: the open sample is made up, this is not. */
export function RealFinding({ className }: { className?: string | undefined }) {
  const { doi, page, methods, script } = REAL_FINDING;
  return (
    <Panel
      title="Found in a published paper"
      icon={<FileSearch className="size-4" />}
      className={cx(className, "max-lg:h-max!")}
      bodyClassName="@container overflow-y-auto px-3 py-2.5"
      actions={
        <a href={page} target="_blank" rel="noopener" className="text-[0.75rem] text-accent hover:underline">
          How we checked it
        </a>
      }
    >
      <p className="text-[0.9375rem] leading-5 font-semibold tracking-tight">The paper says Wilcoxon. Its script runs t tests.</p>
      <p className="mt-1 text-[0.75rem] leading-[1.125rem] text-pretty text-muted">
        Not the sample: these agents named line 64 on a live model, and we checked it in the script.
      </p>
      <div className="mt-2.5 grid gap-2.5 @md:grid-cols-2">
        <figure className="rounded-lg border border-line bg-surface-2 px-3 py-2">
          <figcaption className="text-[0.6875rem] font-medium text-muted">The Methods section says</figcaption>
          <blockquote className="mt-1 text-[0.78125rem] leading-[1.1875rem]">
            {methods.before}
            <mark className={MARK}>{methods.marked}</mark>
            {methods.after}
          </blockquote>
        </figure>
        <figure className="rounded-lg border border-line bg-surface-2 px-3 py-2">
          <figcaption className="text-[0.6875rem] font-medium text-muted">The script its authors share</figcaption>
          <ol className="mt-1 space-y-1 font-mono text-[0.71875rem] leading-[1.0625rem]">
            {script.map((l) => (
              <li key={l.line} className="flex gap-2">
                <span className="shrink-0 text-faint">{l.line}</span>
                <code className={cx("wrap-anywhere", !l.marked && "text-muted")}>
                  {l.marked && <mark className={MARK}>{l.marked}</mark>}
                  {l.after}
                </code>
              </li>
            ))}
          </ol>
        </figure>
      </div>
      <p className="mt-2.5 text-[0.75rem] leading-[1.125rem] text-muted">
        <a href={`https://doi.org/${doi}`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-accent">
          doi:{doi}
        </a>
        . Once a run starts, the activity log takes this place.
      </p>
    </Panel>
  );
}
