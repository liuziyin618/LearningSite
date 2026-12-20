import { factorBasis, polynomial, scalarTimes, scalarEqual, validScalar, type FactorForm, type FactorPublicProblem, type Factors } from "./factor-game";

// Only monomial factors are accepted; no expression evaluation or answer lookup.
function parseFactor(numerator: string, denominator: string) {
  const clean = (s: string) => s.trim().replaceAll("−", "-").replaceAll("²", "^2").replaceAll("³", "^3").replace(/\s/g, "");
  const top = clean(numerator), bottom = clean(denominator);
  const match = top.match(/^([+-]?)(\d{1,4})?(x(?:\^[1-9])?)?(y(?:\^[1-9])?)?$/);
  if (!match || !match[2] && !match[3] && !match[4]) throw new Error("分子可填非零整数或单项式，例如 2、2x、-x²。");
  if (!/^[+-]?\d{1,4}$/.test(bottom) || Number(bottom) === 0) throw new Error("分母须为非零整数。");
  const number = `${match[1]}${match[2] ?? "1"}`;
  if (Number(number) === 0) throw new Error("提取因子不能为0。");
  const scalar = scalarTimes(`${number}/${bottom}`, 1);
  if (!validScalar(scalar)) throw new Error("请使用分子绝对值不超过10000、分母不超过1000的因子。");
  const power = (part?: string) => part ? part.includes("^") ? Number(part.split("^")[1]) : 1 : 0;
  return { scalar, x: power(match[3]), y: power(match[4]), inverse: `${bottom}/${number}` };
}
export function factorExtraction(problem: FactorPublicProblem, numerator = "1", denominator = "1") {
  const factor = parseFactor(numerator, denominator);
  const original: FactorForm = problem.form ?? { kind: "quadratic", power: 1, secondVariable: false, commonCoefficient: 1, commonX: 0, commonY: 0 };
  if (factor.x > original.commonX || factor.y > original.commonY) throw new Error("这个字母因子不是原式各项的公因子，请减少字母次数。");
  const scale = scalarTimes(original.commonCoefficient, factor.inverse);
  const coefficients = [problem.a, problem.b, problem.c].map(n => scalarTimes(n, scale));
  if (!coefficients.every(validScalar)) throw new Error("提取后的系数过大，请换一个因子。");
  const [a, b, c] = coefficients;
  const form: FactorForm = { ...original, commonCoefficient: 1, commonX: original.commonX - factor.x, commonY: original.commonY - factor.y };
  const basis = factorBasis(form);
  return { a, b, c, form, basis, scalar: factor.scalar, residual: polynomial(a, b, c, form),
    // Multiply the first binomial by the chosen scalar / original fixed scalar.
    // Variable factors are accounted for by the exact common monomial above.
    toOriginal(values: string[]): Factors {
      if (values.length !== 4 || !values.every(validScalar)) throw new Error("请填入有效的四个系数。");
      const ratio = scalarTimes(factor.scalar, `1/${original.commonCoefficient}`);
      const factors: Factors = [scalarTimes(values[0], ratio), scalarTimes(values[1], ratio), values[2], values[3]];
      if (!factors.every(validScalar)) throw new Error("还原后的系数超出范围，请调整提取因子或四格系数。");
      return factors;
    },
    isIdentity: scalarEqual(factor.scalar, 1) && factor.x === 0 && factor.y === 0 };
}
