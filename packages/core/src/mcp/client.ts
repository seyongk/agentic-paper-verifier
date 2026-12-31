import { RuntimeError } from "../errors.ts";
import type { JsonObject, JsonValue, McpToolDescriptor } from "../types.ts";
import { ANSWER_MS, isPlainObject, readAgain, within } from "../util.ts";
import { sseData } from "../llm/openai-compatible.ts";

const PROTOCOL_VERSION = "2025-11-25";
/** How long a tool may work before its call is given up; the MCP TypeScript SDK waits as long by default. */
const CALL_MS = 60_000;

/**
 * Minimal MCP client over Streamable HTTP: initialize, tools/list, tools/call. Requests
 * carry no credentials and do not follow redirects, so a call cannot reach an origin the
 * user did not approve. MCP authentication is out of scope for this runtime.
 */
export class McpHttpClient {
  readonly url: string;
  readonly origin: string;
  private readonly doFetch: typeof fetch;
  private sessionId: string | null = null;
  private initialized = false;
  private nextId = 1;

  constructor(url: string, doFetch: typeof fetch = fetch) {
    this.url = url;
    this.origin = new URL(url).origin;
    this.doFetch = doFetch;
  }

  async listTools(signal: AbortSignal): Promise<McpToolDescriptor[]> {
    await this.ensureInitialized(signal);
    const result = await this.rpc("tools/list", {}, signal);
    const tools = isPlainObject(result) && Array.isArray(result["tools"]) ? (result["tools"] as unknown[]) : [];
    return tools.filter(isPlainObject).map((t) => ({
      name: String(t["name"]),
      ...(typeof t["description"] === "string" ? { description: t["description"] } : {}),
      inputSchema: (isPlainObject(t["inputSchema"]) ? t["inputSchema"] : { type: "object", properties: {} }) as McpToolDescriptor["inputSchema"],
    }));
  }

  async callTool(name: string, args: JsonObject, signal: AbortSignal): Promise<{ text: string; isError: boolean }> {
    await this.ensureInitialized(signal);
    const result = await this.rpc("tools/call", { name, arguments: args }, signal);
    if (!isPlainObject(result)) return { text: JSON.stringify(result), isError: false };
    const content = Array.isArray(result["content"]) ? (result["content"] as unknown[]) : [];
    const text = content
      .map((c) => (isPlainObject(c) && c["type"] === "text" && typeof c["text"] === "string" ? c["text"] : JSON.stringify(c)))
      .join("\n");
    const structured = result["structuredContent"];
    return { text: text || (structured === undefined ? "" : JSON.stringify(structured)), isError: result["isError"] === true };
  }

  private async ensureInitialized(signal: AbortSignal): Promise<void> {
    if (this.initialized) return;
    await this.rpc(
      "initialize",
      { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "apv-browser-runtime", version: "0.1.0" } },
      signal,
    );
    await this.timed("notifications/initialized", signal, (s) => this.post({ jsonrpc: "2.0", method: "notifications/initialized" }, s));
    this.initialized = true;
  }

  private timed<T>(method: string, signal: AbortSignal, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const call = method === "tools/call"; // It may have run, so the agent must not take it for a failure and send it again.
    const ms = call ? CALL_MS : ANSWER_MS;
    return within(ms, signal, () => new RuntimeError(call ? "unknown_outcome" : "tool_error", `MCP server ${this.origin} did not answer ${method} within ${ms / 1000} s.`, this.origin), work);
  }

  private rpc(method: string, params: JsonObject, signal: AbortSignal): Promise<JsonValue> {
    return this.timed(method, signal, (s) => this.request(method, params, s));
  }

  private async request(method: string, params: JsonObject, signal: AbortSignal): Promise<JsonValue> {
    const id = this.nextId++;
    const res = await this.post({ jsonrpc: "2.0", id, method, params }, signal);
    const type = res.headers.get("content-type") ?? "";
    let message: unknown;
    if (type.includes("text/event-stream") && res.body) {
      for await (const data of sseData(res.body, signal)) {
        try {
          const parsed: unknown = JSON.parse(data);
          if (isPlainObject(parsed) && parsed["id"] === id) {
            message = parsed;
            break;
          }
        } catch {
          /* skip non-JSON events */
        }
      }
    } else {
      message = await res.json().catch(() => undefined);
    }
    if (!isPlainObject(message)) throw new RuntimeError("tool_error", `MCP server ${this.origin} sent no reply to ${method}.`, this.origin);
    if (isPlainObject(message["error"])) {
      throw new RuntimeError("tool_error", `MCP ${method} failed: ${String(message["error"]["message"] ?? "error")}`, this.origin);
    }
    return (message["result"] ?? null) as JsonValue;
  }

  private async post(body: JsonObject, signal: AbortSignal): Promise<Response> {
    const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": PROTOCOL_VERSION };
    if (this.sessionId) headers["Mcp-Session-Id"] = this.sessionId;
    let res: Response;
    try {
      const send = () => this.doFetch(this.url, { method: "POST", headers, body: JSON.stringify(body), signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
      // A tool call may have run before its connection broke, so it is not sent twice. A second initialize opens a new session, as any client that lost its connection does.
      res = await (["initialize", "tools/list"].includes(String(body["method"])) ? readAgain(send, signal) : send());
    } catch (err) {
      if (signal.aborted) throw signal.reason ?? err;
      throw new RuntimeError("tool_error", `Could not reach MCP server ${this.origin}; it may not allow browser calls (CORS).`, this.origin);
    }
    if (!res.ok && res.status !== 202) throw new RuntimeError("tool_error", `MCP server ${this.origin} returned HTTP ${res.status}.`, this.origin);
    const sid = res.headers.get("mcp-session-id");
    if (sid) this.sessionId = sid;
    return res;
  }
}
