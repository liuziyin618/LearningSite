// 有界精确代数：有理数及一个平方根构成的实二次代数数，不使用eval或浮点近似判分。
export type Rational = { n: bigint; d: bigint };
export type RealRoot = { p: Rational; q: Rational; rad: bigint };
export type Polynomial = number[]; // 常数项在前；持久化及题面只保存整数。
export type EquationTerm = { numerator: Polynomial; denominator: Polynomial };
export type EquationSource = { left: EquationTerm[]; right: EquationTerm[] };
type Poly = Rational[];
const BOUND = 10n ** 28n;
const gcd = (a: bigint, b: bigint): bigint => b ? gcd(b, a % b) : a < 0n ? -a : a;
export function rat(n: bigint | number, d: bigint | number = 1): Rational {
  n = BigInt(n); d = BigInt(d);
  if (!d) throw new Error("分母不能为0");
  if (n > BOUND || n < -BOUND || d > BOUND || d < -BOUND) throw new Error("数值过大，请简化输入");
  const g = gcd(n, d), sign = d < 0n ? -1n : 1n;
  return { n: n / g * sign, d: d / g * sign };
}
const add = (a: Rational, b: Rational) => rat(a.n * b.d + b.n * a.d, a.d * b.d);
const mul = (a: Rational, b: Rational) => rat(a.n * b.n, a.d * b.d);
const neg = (a: Rational) => rat(-a.n, a.d);
const div = (a: Rational, b: Rational) => rat(a.n * b.d, a.d * b.n);
const sub = (a: Rational, b: Rational) => add(a, neg(b));
const real = (p: Rational, q = rat(0), rad = 0n): RealRoot => !q.n || !rad ? { p, q: rat(0), rad: 0n } : { p, q, rad };
const align = (a: RealRoot, b: RealRoot) => {
  if (a.rad && b.rad && a.rad !== b.rad) throw new Error("请将根式化简为同一种平方根");
  return a.rad || b.rad;
};
const realAdd = (a: RealRoot, b: RealRoot) => real(add(a.p, b.p), add(a.q, b.q), align(a, b));
const realNeg = (a: RealRoot) => real(neg(a.p), neg(a.q), a.rad);
const realMul = (a: RealRoot, b: RealRoot) => {
  if (a.rad && b.rad && a.rad !== b.rad && !a.p.n && !b.p.n) {
    const common = gcd(a.rad, b.rad), d = a.rad / common * (b.rad / common), coefficient = mul(mul(a.q, b.q), rat(common));
    return d === 1n ? real(coefficient) : real(rat(0), coefficient, d);
  }
  const d = align(a, b);
  return real(add(mul(a.p, b.p), mul(mul(a.q, b.q), rat(d))), add(mul(a.p, b.q), mul(a.q, b.p)), d);
};
const realDiv = (a: RealRoot, b: RealRoot) => {
  const norm = sub(mul(b.p, b.p), mul(mul(b.q, b.q), rat(b.rad)));
  if (!norm.n) throw new Error("分母不能为0");
  return realMul(a, real(div(b.p, norm), div(neg(b.q), norm), b.rad));
};
function sqrt(value: Rational): RealRoot {
  if (value.n < 0n) throw new Error("本挑战只讨论实数，不能对负数开平方");
  if (value.n > 100000000n || value.d > 100000000n) throw new Error("根式数值过大");
  if (!value.n) return real(rat(0));
  const extract = (input: bigint) => {
    let outside = 1n, squareFree = 1n, rest = input;
    for (let f = 2n; f * f <= rest; f++) {
      let power = 0; while (rest % f === 0n) { rest /= f; power++; }
      for (let i = 0; i < Math.floor(power / 2); i++) outside *= f;
      if (power % 2) squareFree *= f;
    }
    return { outside, free: squareFree * rest };
  };
  const n = extract(value.n), den = extract(value.d), d = n.free * den.free;
  const coefficient = rat(n.outside, den.outside * den.free);
  return d === 1n ? real(coefficient) : real(rat(0), coefficient, d);
}

export const rootKey = (r: RealRoot) => `${r.p.n}/${r.p.d}:${r.q.n}/${r.q.d}:${r.rad}`;
export const rootEqual = (a: RealRoot, b: RealRoot) => rootKey(a) === rootKey(b);
const unique = (values: RealRoot[]) => [...new Map(values.map(r => [rootKey(r), r])).values()].sort((a, b) => rootKey(a).localeCompare(rootKey(b)));
const rationalText = (r: Rational) => r.d === 1n ? String(r.n) : `${r.n}/${r.d}`;
export function rootText(r: RealRoot) {
  if (!r.rad) return rationalText(r.p);
  const q = r.q.n === r.q.d ? "" : r.q.n === -r.q.d ? "-" : `${rationalText(r.q)}*`;
  const radical = `${q}sqrt(${r.rad})`;
  return r.p.n ? `${rationalText(r.p)}${r.q.n > 0n ? "+" : ""}${radical}` : radical;
}

export function parseRealRoot(text: string): RealRoot {
  const input = text.trim().replaceAll("−", "-").replaceAll("（", "(").replaceAll("）", ")").replaceAll("×", "*").replaceAll("÷", "/").replaceAll("²", "^2").replace(/√\s*(\d+(?:\.\d+)?)/g, "sqrt($1)").replaceAll("√", "sqrt").replace(/\s/g, "").toLowerCase();
  if (!input || input.length > 120 || /[^0-9sqrt.+*/^()\-]/.test(input)) throw new Error("请输入整数、分数或根式，如 -3/2、(1+sqrt(5))/2");
  let at = 0, depth = 0, operations = 0;
  const bump = () => { if (++operations > 80) throw new Error("算式过长，请简化输入"); };
  const expression = (): RealRoot => {
    let result = term();
    while (input[at] === "+" || input[at] === "-") { bump(); const minus = input[at++] === "-", right = term(); result = realAdd(result, minus ? realNeg(right) : right); }
    return result;
  };
  const term = (): RealRoot => {
    let result = unary();
    while (at < input.length && (input[at] === "*" || input[at] === "/" || input[at] === "(" || input.startsWith("sqrt", at))) {
      bump(); const op = input[at] === "*" || input[at] === "/" ? input[at++] : "*", right = unary();
      result = op === "/" ? realDiv(result, right) : realMul(result, right);
    }
    return result;
  };
  const unary = (): RealRoot => {
    bump();
    if (input[at] === "+" || input[at] === "-") { const minus = input[at++] === "-", result = unary(); return minus ? realNeg(result) : result; }
    return power();
  };
  const group = (): RealRoot => {
    if (input[at++] !== "(" || ++depth > 12) throw new Error("请检查括号，最多嵌套12层");
    const result = expression(); if (input[at++] !== ")") throw new Error("请检查括号是否配对"); depth--; return result;
  };
  const power = (): RealRoot => {
    let result: RealRoot;
    if (input.startsWith("sqrt", at)) { at += 4; const value = group(); if (value.rad) throw new Error("暂不接受嵌套根式，请化简后输入"); result = sqrt(value.p); }
    else if (input[at] === "(") result = group();
    else {
      const token = /^(?:\d{1,6}(?:\.\d{1,6})?|\.\d{1,6})/.exec(input.slice(at))?.[0];
      if (!token) throw new Error("请填写完整的实数表达式");
      at += token.length; const [whole, decimal = ""] = token.split(".");
      result = real(rat(BigInt((whole || "0") + decimal), 10n ** BigInt(decimal.length)));
    }
    if (input[at] === "^") { at++; const exponent = input[at++]; if (!/^[0-4]$/.test(exponent ?? "")) throw new Error("指数只支持0至4"); const base = result; result = real(rat(1)); for (let i = 0; i < Number(exponent); i++) result = realMul(result, base); }
    return result;
  };
  const result = expression(); if (at !== input.length) throw new Error("请检查运算符、括号或数字长度"); return result;
}

export function parseRootSet(text: string): RealRoot[] {
  if (text.length > 400) throw new Error("答案过长");
  const clean = text.trim().replace(/^[{｛]|[}｝]$/g, "");
  if (!clean || /^(无|没有|none|∅)$/i.test(clean)) return [];
  const parts = clean.split(/[,，;；]/).map(s => s.trim().replace(/^x(?:[12₁₂])?\s*=\s*/i, ""));
  if (parts.length > 6 || parts.some(p => !p)) throw new Error("多个解请用逗号分隔，不要留下空项");
  const expanded = parts.flatMap(p => { if (!p.includes("±")) return [p]; if (p.split("±").length !== 2) throw new Error("每个式子最多使用一个±"); return [p.replace("±", "+"), p.replace("±", "-")]; });
  return unique(expanded.map(parseRealRoot));
}
export const rootSetsEqual = (a: RealRoot[], b: RealRoot[]) => unique(a).map(rootKey).join("|") === unique(b).map(rootKey).join("|");
const trim = (p: Poly): Poly => { while (p.length > 1 && !p.at(-1)!.n) p.pop(); return p; };
const zero = (p: Poly) => p.length === 1 && !p[0].n;
const from = (p: Polynomial) => trim(p.map(n => rat(n)));
const plus = (a: Poly, b: Poly): Poly => trim(Array.from({ length: Math.max(a.length, b.length) }, (_, i) => add(a[i] ?? rat(0), b[i] ?? rat(0))));
const times = (a: Poly, b: Poly): Poly => {
  if (a.length + b.length > 16) throw new Error("多项式次数过高");
  const result = Array.from({ length: a.length + b.length - 1 }, () => rat(0));
  a.forEach((x, i) => b.forEach((y, j) => { result[i + j] = add(result[i + j], mul(x, y)); })); return trim(result);
};
function divide(a: Poly, b: Poly): [Poly, Poly] {
  if (zero(b)) throw new Error("分母多项式不能恒为0");
  let rest = [...a]; const quotient = Array.from({ length: Math.max(1, a.length - b.length + 1) }, () => rat(0));
  while (!zero(rest) && rest.length >= b.length) { const shift = rest.length - b.length, lead = div(rest.at(-1)!, b.at(-1)!); quotient[shift] = add(quotient[shift], lead); rest = plus(rest, [...Array.from({ length: shift }, () => rat(0)), ...b.map(v => neg(mul(v, lead)))]); }
  return [trim(quotient), rest];
}
function reduce(n: Poly, d: Poly) {
  if (zero(d)) throw new Error("原式分母不能恒为0");
  let a = n, b = d;
  while (!zero(b)) { const rest = divide(a, b)[1]; a = b; b = rest; }
  const common = zero(a) ? [rat(1)] : a.map(v => div(v, a.at(-1)!));
  return { numerator: divide(n, common)[0], denominator: divide(d, common)[0] };
}
function polynomialRoots(p: Poly): { kind: "finite" | "none" | "all"; roots: RealRoot[] } {
  p = trim([...p]); if (zero(p)) return { kind: "all", roots: [] };
  if (p.length === 1) return { kind: "none", roots: [] };
  if (p.length === 2) return { kind: "finite", roots: [real(div(neg(p[0]), p[1]))] };
  if (p.length !== 3) throw new Error("本专题方程合并后最高为二次");
  const [c, b, a] = p, discriminant = sub(mul(b, b), mul(rat(4), mul(a, c)));
  if (discriminant.n < 0n) return { kind: "none", roots: [] };
  const center = real(div(neg(b), mul(rat(2), a))), delta = realMul(sqrt(discriminant), real(div(rat(1), mul(rat(2), a))));
  return { kind: "finite", roots: unique([realAdd(center, delta), realAdd(center, realNeg(delta))]) };
}
export function evaluatePolynomial(p: Polynomial, x: RealRoot) {
  return p.reduceRight((value, coefficient) => realAdd(realMul(value, x), real(rat(coefficient))), real(rat(0)));
}
export function solveEquation(source: EquationSource) {
  let sum = { numerator: [rat(0)], denominator: [rat(1)] };
  const terms = [...source.left, ...source.right.map(t => ({ ...t, numerator: t.numerator.map(n => -n) }))];
  const excluded: RealRoot[] = [];
  for (const term of terms) {
    const denominator = from(term.denominator), domain = polynomialRoots(denominator);
    if (domain.kind === "all") throw new Error("原式处处无定义");
    excluded.push(...domain.roots);
    sum = reduce(plus(times(sum.numerator, denominator), times(from(term.numerator), sum.denominator)), times(sum.denominator, denominator));
  }
  const candidates = polynomialRoots(sum.numerator), domain = unique(excluded);
  const roots = candidates.roots.filter(r => !domain.some(e => rootEqual(e, r)));
  return { kind: candidates.kind === "finite" && !roots.length ? "none" as const : candidates.kind, roots, excluded: domain,
    discriminant: sum.numerator.length === 3 ? rationalText(sub(mul(sum.numerator[1], sum.numerator[1]), mul(rat(4), mul(sum.numerator[2], sum.numerator[0])))) : null,
    reducedNumerator: sum.numerator.map(rationalText), reducedDenominator: sum.denominator.map(rationalText) };
}
export function satisfiesEquation(source: EquationSource, x: RealRoot) {
  try {
    const sum = (terms: EquationTerm[]) => terms.reduce((value, t) => realAdd(value, realDiv(evaluatePolynomial(t.numerator, x), evaluatePolynomial(t.denominator, x))), real(rat(0)));
    return rootEqual(sum(source.left), sum(source.right));
  } catch { return false; }
}
