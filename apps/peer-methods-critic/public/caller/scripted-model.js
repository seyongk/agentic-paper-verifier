// The page's only stand-in: it answers the runtime's model requests from a short script, so the call
// needs no key and no request leaves for a model. It picks which tool to call and copies the printed
// numbers; it never computes or judges anything. What the tools return is passed on as it came.

/** The first test result printed as "t(58) = 2.10, p = .02", as `check_p_value` arguments. */
export function reportedTest(text) {
  const m = /(^|[^\p{L}\p{N}])(t|F|r|χ²|χ2|chi2)\s*\(\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?|N\s*=\s*\d+))?\s*\)\s*=\s*([−–-]?\s*\d*\.?\d+)\s*,\s*p\s*([=<>])\s*(0?\.\d+)(?!\d|\.\d|\s*(?:[eE%×*·]|x\s*10))/u.exec(text);
  if (!m) return null;
  const [, , name, df1, second, value, comparator, reported] = m;
  const test = name === "t" || name === "F" || name === "r" ? name : "chi2";
  const df2 = second && !/^N/.test(second) ? Number(second) : undefined;
  if ((test === "F") !== (df2 !== undefined)) return null;
  return { test, value: value.replace(/\s/g, "").replace(/[−–]/, "-"), df1: Number(df1), ...(df2 === undefined ? {} : { df2 }), reported_p: reported, comparator };
}

/** A message's text; the runtime wraps a sub-agent's answer as {"cruse":1,"text":…}, once per level. */
function textOf(content) {
  let text = typeof content === "string" ? content : JSON.stringify(content ?? "");
  for (;;) {
    try {
      const inner = JSON.parse(text);
      if (inner?.cruse !== 1 || typeof inner.text !== "string") return text;
      text = inner.text;
    } catch {
      return text;
    }
  }
}

/** One scripted model turn: a tool call or text. */
export function decide({ messages = [], tools = [] }) {
  const offered = tools.map((t) => t.function);
  const last = messages.at(-1);
  const request = textOf(messages.findLast((m) => m.role === "user")?.content);
  const check = offered.find((t) => t.name === "check_p_value");
  const verifier = offered.find((t) => t.name === "evidence_verifier");
  if (last?.role === "tool") {
    const text = textOf(last.content);
    if (!check) return { text };
    try {
      const data = JSON.parse(text);
      return { text: typeof data.explanation === "string" ? data.explanation : text };
    } catch {
      return { text };
    }
  }
  if (check) {
    const args = reportedTest(request);
    return args ? { call: check.name, args } : { text: "I need a result such as t(58) = 2.10, p = .02." };
  }
  if (verifier) return { call: verifier.name, args: { claims: request } };
  const partner = offered.find((t) => t.description?.startsWith("Hand off to the"));
  if (!partner) return { text: "The Paper & Pipeline Verifier was not available." };
  return { call: partner.name, args: Object.fromEntries((partner.parameters?.required ?? []).map((k) => [k, request])) };
}

let calls = 0;
function reply(body) {
  const turn = decide(body);
  const delta = turn.call
    ? { role: "assistant", tool_calls: [{ index: 0, id: `scripted_${++calls}`, type: "function", function: { name: turn.call, arguments: JSON.stringify(turn.args) } }] }
    : { role: "assistant", content: turn.text };
  const chunk = (d, finish) => `data: ${JSON.stringify({ model: "scripted-model", choices: [{ index: 0, delta: d, finish_reason: finish }] })}\n\n`;
  return new Response(`${chunk(delta, null)}${chunk({}, turn.call ? "tool_calls" : "stop")}data: [DONE]\n\n`, {
    headers: { "Content-Type": "text/event-stream", "X-Nsdeploy-LLM-Route": "mock" },
  });
}

/** Answers requests to `baseUrl` in this page; every other request goes out unchanged. */
export function installScriptedModel(baseUrl) {
  const send = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    return url === `${baseUrl}/chat/completions` ? reply(JSON.parse(init.body)) : send(input, init);
  };
}
