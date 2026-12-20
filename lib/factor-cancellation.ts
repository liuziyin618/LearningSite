import { divideAlgebra, formatAlgebra, parseAlgebra } from "./factor-symbolic";
// A trial tool only: divide numerator and denominator by the SAME exact factor.
// The original problem and its domain restrictions remain the grading authority.
export function cancelFactor(numerator: string, denominator: string, factor: string) {
  const divisor = parseAlgebra(factor);
  if (!divisor.size) throw Error("约分因子不能为0");
  try {
    return { numerator: formatAlgebra(divideAlgebra(parseAlgebra(numerator),divisor)), denominator: formatAlgebra(divideAlgebra(parseAlgebra(denominator),divisor)) };
  } catch { throw Error("该因子不能同时整除分子和分母，请检查公因式"); }
}

export type FactorTrialOrder = "cancel-first" | "extract-first";
export type FactorTrialState = { numerator: string; denominator: string; outside: string };
// Keep successful intermediate steps even when the next chosen operation fails.
// No step may consume a factor already moved outside the remaining fraction.
export function factorTrial(args: { numerator: string; denominator: string; extraction: string; cancellation?: string; order: FactorTrialOrder }) {
  type Kind = "cancel" | "extract";
  const operations: Kind[] = args.cancellation === undefined ? ["extract"] : args.order === "extract-first" ? ["extract","cancel"] : ["cancel","extract"];
  let state: FactorTrialState = { numerator: args.numerator, denominator: args.denominator, outside: "1" };
  const steps: { kind: Kind; state: FactorTrialState; changed: boolean }[] = [];
  let error: { step: number; kind: Kind; message: string } | null = null;
  for (const kind of operations) {
    try {
      const value = kind === "extract" ? args.extraction : args.cancellation!;
      if (kind === "cancel") state = { ...cancelFactor(state.numerator,state.denominator,value), outside: state.outside };
      else {
        const factor = parseAlgebra(value);
        if (!factor.size) throw Error("试提因子不能为0");
        state = { numerator: formatAlgebra(divideAlgebra(parseAlgebra(state.numerator),factor)), denominator: state.denominator, outside: formatAlgebra(factor) };
      }
      steps.push({ kind, state: { ...state }, changed: formatAlgebra(parseAlgebra(value)) !== "1" });
    } catch (e) {
      error = { step: steps.length + 1, kind, message: e instanceof Error ? e.message : "请检查因子" };
      break;
    }
  }
  return { steps, result: state, error };
}
