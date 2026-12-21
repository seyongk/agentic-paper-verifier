/**
 * Effect Size MCP server: a stateless MCP endpoint at /mcp on its own origin, so agentic sites
 * can call its effect size checks (t, F and chi-square tests) from the visitor's browser. The math is @apv/core's
 * (packages/core/src/verifier/effect.ts); this file only exposes it over MCP.
 *
 * A second endpoint, /statistics/mcp, serves the statistics checks our own network runs as coded
 * tools (coded-tools.ts), for sites and MCP clients whose runtime has no coded-tool support. It
 * is separate so that Effect Size Checker, which lists /mcp, is offered only its own tools.
 */
import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { CheckPercentage, CheckPValue, CheckRatioCi, GrimCheck } from "../../../packages/core/src/verifier/coded-tools.ts";
import { checkCramersV, checkEffectSize, checkEtaSquared, powerTTest } from "../../../packages/core/src/verifier/effect.ts";

const design = z.enum(["independent", "paired", "one_sample"]).describe('"independent" for two groups, "paired" for repeated measures, "one_sample" against a fixed value.');

const text = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });
const failure = (err: unknown) => ({ content: [{ type: "text" as const, text: err instanceof Error ? err.message : String(err) }], isError: true });

function createServer() {
  const server = new McpServer({ name: "apv-effect-size", version: "0.1.0" });
  server.registerTool(
    "check_effect_size",
    {
      description:
        "Whether a reported Cohen's d agrees with the d its t test and sample sizes imply (Lakens 2013), allowing for rounding of both printed numbers. Status inconsistent is an error; consistent_with_approximation (d = 2t/√df) and unclear (paired designs, unequal groups) are not. Copy t and d exactly as printed.",
      inputSchema: z.object({
        design,
        t: z.string().describe('The t statistic as printed, e.g. "2.10".'),
        n1: z.number().int().min(2).describe("Size of group 1; for paired or one-sample designs, the number of pairs or participants."),
        n2: z.number().int().min(2).optional().describe("Size of group 2 (independent groups only)."),
        reported_d: z.string().describe('The reported d as printed, e.g. "0.54".'),
      }),
    },
    async (args) => {
      try {
        return text(checkEffectSize({ design: args.design, t: args.t, n1: args.n1, ...(args.n2 === undefined ? {} : { n2: args.n2 }), reported_d: args.reported_d }));
      } catch (err) {
        return failure(err);
      }
    },
  );
  server.registerTool(
    "check_eta_squared",
    {
      description:
        "Whether a reported partial eta squared agrees with its F test: partial η² = F·df1 / (F·df1 + df2) (Lakens 2013), allowing for rounding of both printed numbers. For ANOVA F tests, including sphericity-corrected ones; do not use it for a Welch or Brown-Forsythe F. Status inconsistent (reported larger than F allows) is an error; unclear is not: a smaller reported value may be eta squared or generalized eta squared, which are never larger. Copy F, both df and eta squared exactly as printed, fractional df included.",
      inputSchema: z.object({
        f: z.string().describe('The F statistic as printed, e.g. "4.41".'),
        df1: z.number().positive().describe("Numerator degrees of freedom as printed; corrected df may be fractional, e.g. 1.67."),
        df2: z.number().positive().describe("Denominator degrees of freedom as printed, e.g. 48.43."),
        reported: z.string().describe('The reported (partial) eta squared as printed, e.g. ".07".'),
      }),
    },
    async (args) => {
      try {
        return text(checkEtaSquared({ f: args.f, df1: args.df1, df2: args.df2, reported: args.reported }));
      } catch (err) {
        return failure(err);
      }
    },
  );
  server.registerTool(
    "check_cramers_v",
    {
      description:
        "Whether a reported Cramér's V (phi for a 2×2 table) agrees with its Pearson chi-square test of independence: V = √(χ² / (N·(k − 1))), k the smaller of rows and columns, allowing for rounding of both printed numbers. Status inconsistent is an error; consistent_as_cohens_w (√(χ²/N)) and unclear (a smaller value, which may be bias-corrected; a larger 2×2 value, which may use the uncorrected χ²) are not. Not for goodness-of-fit tests, a likelihood-ratio G² or the contingency coefficient C. Copy χ² and V exactly as printed.",
      inputSchema: z.object({
        chi2: z.string().describe('The chi-square statistic as printed, e.g. "6.10".'),
        n: z.number().int().min(2).describe("The N of the chi-square test, the table total, as in χ²(df, N = …); not the study's sample size when cases are missing."),
        rows: z.number().int().min(2).describe("Number of rows in the contingency table."),
        cols: z.number().int().min(2).describe("Number of columns in the contingency table."),
        reported: z.string().describe('The reported Cramér\'s V or phi as printed, e.g. ".26".'),
      }),
    },
    async (args) => {
      try {
        return text(checkCramersV({ chi2: args.chi2, n: args.n, rows: args.rows, cols: args.cols, reported: args.reported }));
      } catch (err) {
        return failure(err);
      }
    },
  );
  server.registerTool(
    "power_t_test",
    {
      description:
        "Sensitivity and power of a t test (noncentral t, as G*Power and R pwr.t.test): the smallest d these sample sizes detect with 80% power, the power for a given d, and the sample size that would give 80% power at that d. Prefer the sensitivity or an effect chosen in advance: power at a study's own observed d follows from its p value.",
      inputSchema: z.object({
        design,
        d: z.number().describe("Cohen's d to detect."),
        n1: z.number().int().min(2).describe("Size of group 1; for paired or one-sample designs, the number of pairs or participants."),
        n2: z.number().int().min(2).optional().describe("Size of group 2 (independent groups only)."),
        alpha: z.number().optional().describe("Significance level; 0.05 if left out."),
        tails: z.union([z.literal(1), z.literal(2)]).optional().describe("1 or 2; 2 if left out."),
      }),
    },
    async (args) => {
      try {
        return text(
          powerTTest({
            design: args.design,
            d: args.d,
            n1: args.n1,
            ...(args.n2 === undefined ? {} : { n2: args.n2 }),
            ...(args.alpha === undefined ? {} : { alpha: args.alpha }),
            ...(args.tails === undefined ? {} : { tails: args.tails }),
          }),
        );
      } catch (err) {
        return failure(err);
      }
    },
  );
  return server;
}

const printed = (what: string) => z.string().max(40).describe(what);
const count = z.number().int().min(1).max(1e9);
const df = z.number().positive().max(1e6);

function createStatisticsServer() {
  const server = new McpServer({ name: "apv-statistics", version: "0.1.0" });
  const run = (tool: { invoke(args: Record<string, unknown>): unknown }) => async (args: Record<string, unknown>) => {
    try {
      return text(tool.invoke(args));
    } catch (err) {
      return failure(err);
    }
  };
  const comparator = z.enum(["=", "<", ">"]);
  server.registerTool(
    "check_p_value",
    {
      description: "Recompute a two-tailed p value (upper tail for F and chi-square) from a reported test statistic and degrees of freedom, and say whether the reported p is consistent, allowing for rounding. A mismatch says the printed numbers disagree, not which one is wrong; a one-tailed test or a correction can explain one. Copy numbers exactly as printed.",
      inputSchema: z.object({
        test: z.enum(["t", "F", "chi2", "z", "r"]).describe("Test statistic type."),
        value: printed('Statistic as printed, e.g. "2.10".'),
        df1: df.optional().describe("Degrees of freedom (first df for F; n - 2 for r). Omit for z."),
        df2: df.optional().describe("Second degrees of freedom, for F only."),
        reported_p: printed('p as printed, e.g. ".02".'),
        comparator: comparator.describe("How p was reported."),
      }),
    },
    run(new CheckPValue()),
  );
  server.registerTool(
    "grim_check",
    {
      description: "GRIM test (Brown & Heathers 2017): is a reported mean possible for this sample size, if every response is a whole number (e.g. ages in whole years, Likert items)? Do not use it for data that can be fractional. Copy the mean exactly as printed.",
      inputSchema: z.object({
        mean: printed('Mean as printed, e.g. "20.47".'),
        n: count.describe("Sample size."),
        items: count.max(1000).optional().describe("Items averaged per participant; 1 if left out."),
      }),
    },
    run(new GrimCheck()),
  );
  server.registerTool(
    "check_percentage",
    {
      description: "Whether a reported percentage matches its count and total, allowing for rounding.",
      inputSchema: z.object({
        count: z.number().min(0).max(1e9).describe("Count, e.g. 41."),
        total: count.describe("Total, e.g. 60."),
        reported_percent: printed('Percentage as printed, without %, e.g. "73.2".'),
      }),
    },
    run(new CheckPercentage()),
  );
  server.registerTool(
    "check_ratio_ci",
    {
      description: "Check an odds, hazard, risk, rate or prevalence ratio against its confidence interval, and against its p if one is printed: a Wald interval has the ratio at its center on the log scale and implies the p (Altman & Bland 2011). Exact, profile-likelihood and bootstrap intervals need not, so statuses asymmetric and differs are not errors by themselves. Copy numbers exactly as printed.",
      inputSchema: z.object({
        ratio: printed('The ratio as printed, e.g. "1.90".'),
        ci_lower: printed('The lower limit as printed, e.g. "1.14".'),
        ci_upper: printed('The upper limit as printed, e.g. "3.16".'),
        ci_level: z.number().min(50).max(99.9).optional().describe("Confidence level in percent; 95 if left out."),
        reported_p: printed('p as printed, e.g. ".014". Omit if none is printed.').optional(),
        comparator: comparator.optional().describe('How p was reported; "=" if left out.'),
      }),
    },
    run(new CheckRatioCi()),
  );
  return server;
}

const options: Parameters<typeof createMcpHandler>[1] = {
  // Any agentic site may call these tools from a visitor's browser. They hold no state, no
  // credentials and no user data, so the DNS-rebinding risk the default Origin allowlist guards
  // against (a page reaching a private server) does not apply; the check below still refuses
  // Origins that are not http(s) web origins, as the handler would.
  allowedOriginHostnames: "*",
};
const handler = createMcpHandler(createServer, options);
const statisticsHandler = createMcpHandler(createStatisticsServer, { ...options, route: "/statistics/mcp" });

/** What a person who opens the server's address in a browser sees, instead of the JSON-RPC
 *  "Method not allowed" an MCP client gets for a plain GET. Static: nothing from the request. */
const ABOUT = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Effect Size MCP server</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1f2328}code,pre{font:14px ui-monospace,monospace;background:#f3f4f6;border-radius:4px}pre{padding:.75rem;overflow-x:auto}li{margin:.4rem 0}</style></head>
<body>
<h1>Effect Size MCP server</h1>
<p>An <a href="https://modelcontextprotocol.io/">MCP</a> server for agents that check research papers. It recomputes effect sizes and power from the numbers a paper prints. It keeps no state, needs no key and stores nothing.</p>
<p>MCP endpoint (Streamable HTTP, POST): <code>https://apv-effect-size-mcp.apv-mcp-effect-size.workers.dev/mcp</code></p>
<h2>Tools</h2>
<ul>
<li><code>check_effect_size</code>: whether a reported Cohen's d agrees with its t test and sample sizes, allowing for rounding.</li>
<li><code>check_eta_squared</code>: whether a reported partial eta squared agrees with its ANOVA F test.</li>
<li><code>check_cramers_v</code>: whether a reported Cramér's V agrees with its Pearson chi-square test.</li>
<li><code>power_t_test</code>: the smallest d a t test's sample sizes detect with 80% power, and its power for a given d.</li>
</ul>
<h2>Statistics checks</h2>
<p>A second endpoint, <code>https://apv-effect-size-mcp.apv-mcp-effect-size.workers.dev/statistics/mcp</code>, serves:</p>
<ul>
<li><code>check_p_value</code>: whether a printed p agrees with its t, F, r, z or chi-square statistic.</li>
<li><code>grim_check</code>: whether a mean of whole numbers is possible for its sample size.</li>
<li><code>check_percentage</code>: whether a percentage agrees with its count and total.</li>
<li><code>check_ratio_ci</code>: whether an odds, hazard or risk ratio agrees with its confidence interval and p.</li>
</ul>
<h2>Try it</h2>
<pre>curl -s https://apv-effect-size-mcp.apv-mcp-effect-size.workers.dev/mcp \\
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'</pre>
<p>In use: <a href="https://agentic-paper-verifier.pages.dev/">Paper &amp; Pipeline Verifier</a>, whose Effect Size Checker agent calls these tools from the visitor's browser after the visitor agrees.</p>
</body></html>`;

const wantsPage = (request: Request) =>
  request.method === "GET" && (request.headers.get("Accept") ?? "").includes("text/html") && ["/", "/mcp", "/statistics/mcp"].includes(new URL(request.url).pathname);

export default {
  fetch(request: Request, env: unknown, ctx: Parameters<typeof handler>[2]): Promise<Response> | Response {
    if (wantsPage(request))
      return new Response(ABOUT, { headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", "X-Content-Type-Options": "nosniff" } });
    const origin = request.headers.get("Origin");
    if (origin !== null) {
      let ok = false;
      try {
        const u = new URL(origin);
        ok = (u.protocol === "https:" || u.protocol === "http:") && u.origin === origin;
      } catch {
        ok = false;
      }
      if (!ok) return new Response("Forbidden origin", { status: 403 });
    }
    return (new URL(request.url).pathname === "/statistics/mcp" ? statisticsHandler : handler)(request, env, ctx);
  },
};
