import { checkPercentage, checkRatioCi, checkReportedP, grimTest, lambdaFit, lambdaNote, withoutSignificance, type PCheckInput, type TestKind } from "./stats.ts";

// The verifier's statistics checks as Neuro SAN coded tools. `scripts/build-coded-tools.mjs`
// bundles this module, with stats.ts inlined, into apps/web/public/verifier-tools.js; a runtime
// loads that file in an isolated worker, constructs a class and calls `invoke(args)`. Keep it
// free of imports beyond ./stats.ts and of any network, DOM or storage use: none exist there.
// Each tool's description and parameters are in the network definition (`function`).

type Args = Record<string, unknown>;

function cannotCheck(err: unknown): Error {
  return new Error(`Cannot check: ${err instanceof Error ? err.message : String(err)}`);
}

/** An optional number from 0 to 1 as printed, such as ".957"; undefined when left out or empty. */
function printedFraction(args: Args, name: string): string | undefined {
  const text = String(args[name] ?? "").trim();
  if (!text) return undefined;
  if (!/^(?:0?\.\d{1,12}|1(?:\.0{1,12})?)$/.test(text)) throw new RangeError(`${name} must be the number alone, from 0 to 1, as printed.`);
  return text;
}

/**
 * Recompute a p value from its test statistic and degrees of freedom (statcheck method). With the
 * Wilks' Λ an F is converted from, a mismatch also says which printed number Λ backs, and leaves
 * open whether significance changes, as F alone cannot settle that.
 */
export class CheckPValue {
  invoke(args: Args) {
    try {
      const input: PCheckInput = {
        test: args["test"] as TestKind,
        value: String(args["value"]),
        ...(typeof args["df1"] === "number" ? { df1: args["df1"] } : {}),
        ...(typeof args["df2"] === "number" ? { df2: args["df2"] } : {}),
        reportedP: String(args["reported_p"]),
        comparator: args["comparator"] as "=" | "<" | ">",
      };
      const { test, value, df1, df2, reportedP, comparator } = input;
      const lambda = printedFraction(args, "wilks_lambda");
      const etaSquared = printedFraction(args, "partial_eta_squared");
      const r = checkReportedP(input);
      const rounded = { ...r, recomputedP: Number(r.recomputedP.toPrecision(4)), pRange: r.pRange.map((x) => Number(x.toPrecision(4))) };
      if (r.consistent || lambda === undefined || test !== "F" || df1 === undefined || df2 === undefined) return rounded;
      const printed = { value, df1, df2, reportedP, comparator, ...(etaSquared === undefined ? {} : { etaSquared }) };
      const fit = lambdaFit(lambda, printed);
      return {
        ...rounded,
        decisionError: null,
        ...(fit && { possibleMisprint: `F = ${value}` }),
        explanation: `${withoutSignificance(r.explanation)} ${lambdaNote(`Wilks’ Λ = ${lambda}`, printed, fit)}`,
      };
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
