import { useState, type ButtonHTMLAttributes, type ReactNode, type Ref } from "react";
import { Check, Copy } from "lucide-react";
import type { Tone } from "../lib/trace.ts";
import { jsonParts } from "../lib/json-highlight.ts";

export const TONE: Record<Tone, { text: string; soft: string; dot: string; border: string }> = {
  accent: { text: "text-accent", soft: "bg-accent-soft", dot: "bg-accent", border: "border-accent" },
  info: { text: "text-info", soft: "bg-info-soft", dot: "bg-info", border: "border-info" },
  violet: { text: "text-violet", soft: "bg-violet-soft", dot: "bg-violet", border: "border-violet" },
  ok: { text: "text-ok", soft: "bg-ok-soft", dot: "bg-ok", border: "border-ok" },
  warn: { text: "text-warn", soft: "bg-warn-soft", dot: "bg-warn", border: "border-warn" },
  bad: { text: "text-bad", soft: "bg-bad-soft", dot: "bg-bad", border: "border-bad" },
  peer: { text: "text-peer", soft: "bg-peer-soft", dot: "bg-peer", border: "border-peer" },
  muted: { text: "text-muted", soft: "bg-surface-2", dot: "bg-faint", border: "border-line" },
};

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

// React 19 passes `ref` to function components as a prop; ...rest hands it to the <button>.
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost"; size?: "sm" | "md"; ref?: Ref<HTMLButtonElement> };

export function Button({ variant = "secondary", size = "md", className, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-7 px-2.5 text-xs" : "h-9 px-3.5 text-sm",
        variant === "primary" && "bg-accent text-accent-fg hover:opacity-90",
        variant === "secondary" && "border border-line bg-surface text-fg hover:bg-surface-2",
        variant === "ghost" && "text-muted hover:bg-surface-2 hover:text-fg",
        className,
      )}
      {...rest}
    />
  );
}

export function Badge({ tone = "muted", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.6875rem] font-medium leading-4", TONE[tone].soft, TONE[tone].text, className)}>
      {children}
    </span>
  );
}

export function Panel({ title, icon, actions, children, className, bodyClassName }: { title: ReactNode; icon?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string | undefined; bodyClassName?: string | undefined }) {
  return (
    <section className={cx("flex min-h-0 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card", className)}>
      {/* Wraps, and a container so that buttons can drop their icons: in a 260px column the last of the Paper buttons would be cut off. */}
      <header className="@container flex min-h-10 shrink-0 flex-wrap items-center gap-x-2 border-b border-line px-3 py-1">
        {icon && <span className="text-muted">{icon}</span>}
        <h2 className="text-[0.8125rem] font-semibold tracking-tight">{title}</h2>
        <div className="ml-auto flex max-w-full flex-wrap items-center gap-1">{actions}</div>
      </header>
      <div className={cx("min-h-0 flex-1", bodyClassName)}>{children}</div>
    </section>
  );
}

/** JSON with light syntax colouring; text stays selectable and copyable. */
export function JsonView({ value, className }: { value: unknown; className?: string }) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  const parts = jsonParts(text);
  return (
    <pre tabIndex={0} className={cx("overflow-auto font-mono text-[0.75rem] leading-5 whitespace-pre-wrap break-words", className)}>
      {parts.map((p, i) => {
        if (i % 2 === 0) return p;
        const isKey = p.startsWith('"') && (parts[i + 1] ?? "").trimStart().startsWith(":");
        const cls = isKey ? "text-accent" : p.startsWith('"') ? "text-ok" : /^(true|false|null)$/.test(p) ? "text-violet" : "text-warn";
        return (
          <span key={i} className={cls}>
            {p}
          </span>
        );
      })}
    </pre>
  );
}

/** Copies a text to take elsewhere: the whole report, a neutral question for a reader who wants to write to the authors, or this site's address for another site's network. */
export function CopyText({ label, text }: { label: string; text: () => string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text()); // undefined outside a secure context
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  return (
    <div>
      <Button size="sm" onClick={() => void copy()}>
        {state === "copied" ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
        <span aria-live="polite">{state === "copied" ? "Copied" : label}</span>
      </Button>
      {state === "failed" && <p tabIndex={0} className="mt-1.5 max-h-48 overflow-y-auto rounded bg-surface-2 p-2 text-[0.71875rem] whitespace-pre-wrap select-all">{text()}</p>}
    </div>
  );
}
