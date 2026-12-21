import { checkPercentage, checkRatioCi, checkReportedP, grimTest, type TestKind } from "./stats.ts";

// The verifier's statistics checks as Neuro SAN coded tools. `scripts/build-coded-tools.mjs`
// bundles this module, with stats.ts inlined, into apps/web/public/verifier-tools.js; a runtime
// loads that file in an isolated worker, constructs a class and calls `invoke(args)`. Keep it
// free of imports beyond ./stats.ts and of any network, DOM or storage use: none exist there.
// Each tool's description and parameters are in the network definition (`function`).

type Args = Record<string, unknown>;

function cannotCheck(err: unknown): Error {
  return new Error(`Cannot check: ${err instanceof Error ? err.message : String(err)}`);
}

/** Recompute a p value from its test statistic and degrees of freedom (statcheck method). */
export class CheckPValue {
  invoke(args: Args) {
    try {
      const r = checkReportedP({
        test: args["test"] as TestKind,
        value: String(args["value"]),
        ...(typeof args["df1"] === "number" ? { df1: args["df1"] } : {}),
        ...(typeof args["df2"] === "number" ? { df2: args["df2"] } : {}),
        reportedP: String(args["reported_p"]),
        comparator: args["comparator"] as "=" | "<" | ">",
      });
      return { ...r, recomputedP: Number(r.recomputedP.toPrecision(4)), pRange: r.pRange.map((x) => Number(x.toPrecision(4))) };
    } catch (err) {
      throw cannotCheck(err);
    }
  }
}

/** GRIM test: is a mean of integer data possible for the sample size? */
export class GrimCheck {
  invoke(args: Args) {
    try {
      return grimTest(String(args["mean"]), Number(args["n"]), typeof args["items"] === "number" ? args["items"] : 1);
    } catch (err) {
      throw cannotCheck(err);
    }
  }
}

/** Does a reported percentage match its count and total? */
export class CheckPercentage {
  invoke(args: Args) {
    try {
      return checkPercentage(Number(args["count"]), Number(args["total"]), String(args["reported_percent"]));
    } catch (err) {
      throw cannotCheck(err);
    }
  }
}

/** Does an odds, hazard or risk ratio's printed p match its confidence interval? */
export class CheckRatioCi {
  invoke(args: Args) {
    try {
      const r = checkRatioCi({
        estimate: String(args["ratio"]),
        lower: String(args["ci_lower"]),
        upper: String(args["ci_upper"]),
        ...(typeof args["ci_level"] === "number" ? { level: args["ci_level"] } : {}),
        ...(args["reported_p"] !== undefined ? { reportedP: String(args["reported_p"]), comparator: (args["comparator"] ?? "=") as "=" | "<" | ">" } : {}),
      });
      const round = (x: number) => Number(x.toPrecision(4));
      return { ...r, recomputedP: r.recomputedP === null ? null : round(r.recomputedP), pRange: r.pRange && r.pRange.map(round) };
    } catch (err) {
      throw cannotCheck(err);
    }
  }
}
