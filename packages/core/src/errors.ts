import type { RuntimeErrorCode, RuntimeErrorInfo } from "./types.ts";

/** An error the runtime reports to the invoking agent and to the trace, never swallowed. */
export class RuntimeError extends Error {
  readonly code: RuntimeErrorCode;
  readonly origin: string | undefined;

  constructor(code: RuntimeErrorCode, message: string, origin?: string) {
    super(message);
    this.name = "RuntimeError";
    this.code = code;
    this.origin = origin;
  }

  toInfo(): RuntimeErrorInfo {
    return this.origin === undefined
      ? { code: this.code, message: this.message }
      : { code: this.code, message: this.message, origin: this.origin };
  }
}

export function toErrorInfo(err: unknown, fallback: RuntimeErrorCode = "tool_error"): RuntimeErrorInfo {
  if (err instanceof RuntimeError) return err.toInfo();
  if (err instanceof DOMException && err.name === "AbortError") return { code: "aborted", message: "Stopped." };
  const message = err instanceof Error ? err.message : String(err);
  return { code: fallback, message };
}
