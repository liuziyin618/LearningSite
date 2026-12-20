import { factorScore, factorRewardBreakdown, FACTOR_STAGE_RULES, FACTOR_SPEED_RULES } from "./factor-game";
import { REPEAT_BONUS_RULES } from "./math-repeat-bonus";

export const FRACTION_TOPIC = "rational_simplification";
export const FRACTION_TITLE = "分式化简";
export const FRACTION_STAGES = [
  { stage: 1, name: "第一关", title: "约分入门", description: "小整数系数与单项式，约去数字和x的公因子", skills: ["monomial"] },
  { stage: 2, name: "第二关", title: "因式约分", description: "提取公因式、平方差与完全平方，先分解再约分", skills: ["factor", "difference", "square"] },
  { stage: 3, name: "第三关", title: "乘除通关", description: "分式相乘与相除，交叉约分，注意除式不能为零", skills: ["multiply", "divide"] },
  { stage: 4, name: "第四关", title: "通分攻坚", description: "同分母与异分母加减，处理括号和负号，合并后继续约分", skills: ["add", "subtract"] },
  { stage: 5, name: "第五关", title: "混合大师", description: "非首一因式、括号与四则混合，综合运用通分和约分", skills: ["mixed"] }
] as const;
export const FRACTION_SKILLS = { monomial: "数字与单项式约分", factor: "分解因式约分", difference: "平方差约分", square: "完全平方约分", multiply: "分式乘法", divide: "分式除法", add: "通分相加", subtract: "通分相减", mixed: "四则混合" };
export type FractionSkill = keyof typeof FRACTION_SKILLS;
export type Poly = number[]; // 从常数项到最高次项，生成题目和最简答案均为整系数。
export type FractionExpr = { kind: "fraction"; numerator: Poly; denominator: Poly } | { kind: "operation"; op: "+" | "−" | "×" | "÷"; left: FractionExpr; right: FractionExpr };
export type FractionValues = [string, string];
export type FractionProblem = { id: string; skill: FractionSkill; expression: FractionExpr; restrictions: string[]; answer: { numerator: Poly; denominator: Poly } };
export type FractionAnswer = { revealed?: boolean; revealedAt?: string; index: number; values: FractionValues; correct: boolean; solved: boolean; lastValues: FractionValues; answeredAt: string; solvedAt?: string };
export const fractionRuleCode = (code: string) => code.replace(/^math_factor_/, "math_fraction_");
export const FRACTION_RULES = [...[...FACTOR_STAGE_RULES, ...FACTOR_SPEED_RULES].map(r => ({ ...r, rewardSeconds: r.code === "math_factor_stage_4_perfect" ? 1800 : r.rewardSeconds, code: fractionRuleCode(r.code), name: r.name.replaceAll("因式分解", FRACTION_TITLE) })), REPEAT_BONUS_RULES[1]];
export const isFractionReward = (code: string) => FRACTION_RULES.some(r => r.code === code);
export function fractionScore(total: number, correct: number, elapsed: number, mode: string, stage: number) {
  const score = factorScore(total, correct, elapsed, mode, 5, stage);
  return { ...score, rewardCode: score.rewardCode ? fractionRuleCode(score.rewardCode) : null };
}
export function fractionRewardBreakdown(score: ReturnType<typeof fractionScore>, rates: Record<string, number>) {
  return factorRewardBreakdown({ ...score, rewardCode: score.rewardCode?.replace(/^math_fraction_/, "math_factor_") ?? null }, Object.fromEntries(Object.entries(rates).map(([code, value]) => [code.replace(/^math_fraction_/, "math_factor_"), value])));
}

// 有界的有理数多项式运算，不使用eval、浮点抽样或外部执行器。
type Q = { n: bigint; d: bigint };
type P = Q[];
const gcd = (a: bigint, b: bigint): bigint => b ? gcd(b, a % b) : a < 0n ? -a : a;
function q(n: bigint, d = 1n): Q {
  if (!d) throw new Error("分母不能为0");
  const g = gcd(n, d), sign = d < 0n ? -1n : 1n;
  n = n / g * sign; d = d / g * sign;
  if (n > 10n ** 36n || n < -(10n ** 36n) || d > 10n ** 36n) throw new Error("表达式过于复杂");
  return { n, d };
}
const plus = (a: Q, b: Q) => q(a.n * b.d + b.n * a.d, a.d * b.d);
const times = (a: Q, b: Q) => q(a.n * b.n, a.d * b.d);
const neg = (a: Q) => q(-a.n, a.d);
const trim = (p: P): P => { while (p.length > 1 && !p.at(-1)!.n) p.pop(); return p; };
const zero = (p: P) => p.length === 1 && !p[0].n;
const from = (p: Poly): P => trim(p.map(n => q(BigInt(n))));
const add = (a: P, b: P): P => trim(Array.from({ length: Math.max(a.length, b.length) }, (_, i) => plus(a[i] ?? q(0n), b[i] ?? q(0n))));
function mul(a: P, b: P): P {
  if (a.length + b.length > 14) throw new Error("多项式次数过高");
  const result = Array.from({ length: a.length + b.length - 1 }, () => q(0n));
  a.forEach((x, i) => b.forEach((y, j) => { result[i + j] = plus(result[i + j], times(x, y)); }));
  return trim(result);
}
const equal = (a: P, b: P) => a.length === b.length && a.every((v, i) => v.n === b[i].n && v.d === b[i].d);
function divmod(a: P, b: P): [P, P] {
  if (zero(b)) throw new Error("分母不能为0");
  let rest = [...a]; const quotient = Array.from({ length: Math.max(1, a.length - b.length + 1) }, () => q(0n));
  while (!zero(rest) && rest.length >= b.length) {
    const offset = rest.length - b.length, lead = times(rest.at(-1)!, q(b.at(-1)!.d, b.at(-1)!.n));
    quotient[offset] = plus(quotient[offset], lead);
    rest = add(rest, [...Array.from({ length: offset }, () => q(0n)), ...b.map(v => neg(times(v, lead)))]);
  }
  return [trim(quotient), rest];
}
function polynomialGcd(a: P, b: P): P {
  while (!zero(b)) { const rest = divmod(a, b)[1]; a = b; b = rest; }
  return zero(a) ? from([1]) : a.map(v => times(v, q(a.at(-1)!.d, a.at(-1)!.n)));
}
function reduce(n: P, d: P): { numerator: Poly; denominator: Poly } {
  if (zero(d)) throw new Error("分母不能为0");
  const common = polynomialGcd(n, d); n = divmod(n, common)[0]; d = divmod(d, common)[0];
  const lcm = [...n, ...d].reduce((v, x) => v / gcd(v, x.d) * x.d, 1n);
  const integers = [...n, ...d].map(x => x.n * (lcm / x.d)), content = integers.reduce((v, x) => gcd(v, x), 0n), sign = d.at(-1)!.n < 0n ? -1n : 1n;
  const numbers = integers.map(x => Number(x / content * sign));
  if (numbers.some(x => !Number.isSafeInteger(x))) throw new Error("系数过大");
  return { numerator: numbers.slice(0, n.length), denominator: numbers.slice(n.length) };
}

export function parseFractionPolynomial(text: string): P {
  const input = text.replaceAll("−", "-").replaceAll("²", "^2").replaceAll("³", "^3").replaceAll("×", "*").replaceAll("（", "(").replaceAll("）", ")").replace(/\s/g, "").toLowerCase();
  if (!input || input.length > 120 || /[^0-9x+*/^()\-]/.test(input)) throw new Error("只支持x、整数、括号和 + - * / ^，如 x^2-1 或 (x-1)(x+1)");
  let at = 0, depth = 0;
  const expression = (): P => {
    let value = term();
    while (input[at] === "+" || input[at] === "-") { const op = input[at++], right = term(); value = add(value, op === "+" ? right : right.map(neg)); }
    return value;
  };
  const term = (): P => {
    let value = unary();
    while (at < input.length && (input[at] === "*" || input[at] === "/" || /[0-9x(]/.test(input[at]))) {
      const explicit = input[at] === "*" || input[at] === "/", op = explicit ? input[at++] : "*", right = unary();
      if (op === "/") { if (right.length !== 1 || !right[0].n) throw new Error("单个框内只能除以非零常数；分母多项式请写在分母框"); value = value.map(v => times(v, q(right[0].d, right[0].n))); }
      else value = mul(value, right);
    }
    return value;
  };
  const unary = (): P => { if (input[at] === "+" || input[at] === "-") { const minus = input[at++] === "-", value = unary(); return minus ? value.map(neg) : value; } return power(); };
  const power = (): P => {
    let value: P;
    if (input[at] === "(") { if (++depth > 12) throw new Error("括号过多"); at++; value = expression(); if (input[at++] !== ")") throw new Error("请检查括号是否配对"); depth--; }
    else if (input[at] === "x") { at++; value = from([0, 1]); }
    else { const digits = /^\d{1,6}/.exec(input.slice(at))?.[0]; if (!digits) throw new Error("请填写完整的多项式"); at += digits.length; if (/\d/.test(input[at] ?? "")) throw new Error("整数最多6位"); value = from([Number(digits)]); }
    if (input[at] === "^") { at++; const digits = /^\d+/.exec(input.slice(at))?.[0]; if (!digits || Number(digits) > 6) throw new Error("指数请填写0到6的整数"); at += digits.length; const base = value; value = from([1]); for (let i = 0; i < Number(digits); i++) value = mul(value, base); }
    if (value.length > 7) throw new Error("多项式最高支持6次");
    return value;
  };
  const result = expression(); if (result.length > 7) throw new Error("多项式最高支持6次"); if (at !== input.length) throw new Error("请检查运算符和括号");
  return result;
}
export function fractionAnswerStatus(problem: FractionProblem, values: FractionValues) {
  try {
    const n = parseFractionPolynomial(values[0]), d = parseFractionPolynomial(values[1]);
    if (zero(d)) return { correct: false, message: "分母不能为0，请修改。" };
    if (!equal(mul(n, from(problem.answer.denominator)), mul(d, from(problem.answer.numerator)))) return { correct: false, message: "结果不等于原式，请检查通分、符号和约分。" };
    if (polynomialGcd(n, d).length > 1) return { correct: false, message: "结果等价，但还存在多项式公因子，请继续约分。" };
    if ([...n, ...d].some(v => v.d !== 1n) || [...n, ...d].reduce((v, x) => gcd(v, x.n), 0n) !== 1n) return { correct: false, message: "请化为整系数的最简分式，数字公因数也要约尽。" };
    return { correct: true, message: "化简正确 ✓" };
  } catch (error) { return { correct: false, message: error instanceof Error ? error.message : "请检查分子和分母的写法" }; }
}
export const correctFraction = (problem: FractionProblem, values: FractionValues) => fractionAnswerStatus(problem, values).correct;
export function fractionPolynomial(p: Poly): string {
  const supers = ["", "", "²", "³", "⁴", "⁵", "⁶"];
  const terms = [...p].map((n, power) => !n ? "" : `${n < 0 ? "−" : "+"}${power && Math.abs(n) === 1 ? "" : Math.abs(n)}${power ? `x${supers[power] ?? `^${power}`}` : ""}`).reverse().filter(Boolean).join("");
  return terms.replace(/^\+/, "") || "0";
}
export const fractionInput = (p: Poly) => fractionPolynomial(p).replaceAll("−", "-").replace(/[²³⁴⁵⁶]/g, v => `^${"²³⁴⁵⁶".indexOf(v) + 2}`);
export function fractionExpressionText(e: FractionExpr): string { return e.kind === "fraction" ? `(${fractionPolynomial(e.numerator)})/(${fractionPolynomial(e.denominator)})` : `(${fractionExpressionText(e.left)} ${e.op} ${fractionExpressionText(e.right)})`; }
export function fractionExplanation(p: FractionProblem) {
  const [n, d] = evaluate(p.expression), common = polynomialGcd(n, d);
  const hints: Record<FractionSkill, string> = { monomial: "先约去数字公因数，再约去相同次数的x。", factor: "先分解分子、分母，只约去相乘的公因子。", difference: "先用平方差公式A²−B²=(A+B)(A−B)，再约分。", square: "先用完全平方公式A²±2AB+B²=(A±B)²，再约分。", multiply: "分子与分子相乘、分母与分母相乘；先交叉约分可以减少计算。", divide: "先把除法改成乘除式的倒数，保留原分母和除式非零的条件。", add: "先通分，再把分子相加；合并后仍要检查是否可以约分。", subtract: "先通分，减去整个分子时要加括号，合并后再约分。", mixed: "先算括号，乘除优先，最后加减；通分和分解因式相结合。" };
  const operationSteps=(e:FractionExpr):string[]=>{
    if(e.kind==="fraction")return [];
    const [a,b]=evaluate(e.left),[c,d]=evaluate(e.right), text=(v:P)=>fractionPolynomial(v.map(x=>Number(x.n/x.d))), A=text(a),B=text(b),C=text(c),D=text(d);
    const rule=e.op==="×"?`(${A})(${C}) / [(${B})(${D})]`:e.op==="÷"?`(${A})/(${B}) × (${D})/(${C}) = (${A})(${D}) / [(${B})(${C})]`:`[(${A})(${D}) ${e.op} (${C})(${B})] / [(${B})(${D})]`;
    const [n,dn]=evaluate(e);
    return [...operationSteps(e.left),...operationSteps(e.right),`计算 ${fractionExpressionText(e)}：${e.op==="÷"?"除法先乘倒数":e.op==="×"?"分子相乘、分母相乘":"通分，分子整体加减"}，得到 ${rule}。`,`展开并合并同类项，得到 (${text(n)}) / (${text(dn)})。`];
  };
  return { expression: `(${fractionPolynomial(p.answer.numerator)}) / (${fractionPolynomial(p.answer.denominator)})`, steps: [hints[p.skill], ...operationSteps(p.expression), `运算合并后的分子：${fractionPolynomial(n.map(v => Number(v.n / v.d)))}`, `运算合并后的分母：${fractionPolynomial(d.map(v => Number(v.n / v.d)))}`, common.length > 1 ? `可约去的多项式公因子：${fractionPolynomial(reduce(common, from([1])).numerator)}；同时约尽数字公因数。` : "没有多项式公因子时，仍需约尽数字公因数。", `最简分子：${fractionPolynomial(p.answer.numerator)}`, `最简分母：${fractionPolynomial(p.answer.denominator)}`, `原式限制仍保留：x ≠ ${p.restrictions.join("、")}`] };
}
const product = (...ps: Poly[]) => ps.reduce((a, b) => mul(a, from(b)), from([1])).map(v => Number(v.n));
const leaf = (n: Poly, d: Poly): FractionExpr => ({ kind: "fraction", numerator: n, denominator: d });
const operation = (op: "+" | "−" | "×" | "÷", left: FractionExpr, right: FractionExpr): FractionExpr => ({ kind: "operation", op, left, right });
function evaluate(e: FractionExpr): [P, P] {
  if (e.kind === "fraction") return [from(e.numerator), from(e.denominator)];
  const [a, b] = evaluate(e.left), [c, d] = evaluate(e.right);
  return e.op === "×" ? [mul(a, c), mul(b, d)] : e.op === "÷" ? [mul(a, d), mul(b, c)] : [add(mul(a, d), mul(b, c).map(v => e.op === "−" ? neg(v) : v)), mul(b, d)];
}
const random = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));
const rootOf = ([b, a]: Poly) => { const value = q(BigInt(-b), BigInt(a)); return value.d === 1n ? String(value.n) : `${value.n}/${value.d}`; };
export const fractionQuestionKey = (p: FractionProblem) => fractionExpressionText(p.expression);
export function generateFractionRound(stage: number, weakness: Partial<Record<FractionSkill, number>> = {}, avoid: ReadonlySet<string> = new Set()): FractionProblem[] {
  const config = FRACTION_STAGES[stage - 1]; if (!config) throw new Error("未知分式关卡");
  const skills: FractionSkill[] = stage === 1 ? Array(50).fill("monomial") : stage === 2 ? [...Array(20).fill("factor"), ...Array(15).fill("difference"), ...Array(15).fill("square")] : stage === 3 ? [...Array(25).fill("multiply"), ...Array(25).fill("divide")] : stage === 4 ? [...Array(25).fill("add"), ...Array(25).fill("subtract")] : Array(50).fill("mixed");
  // 固定各关覆盖面，同时将最多5题向最近的薄弱类型倾斜；题序完全打乱。
  const weakest = [...config.skills].sort((a, b) => (weakness[b] ?? 0) - (weakness[a] ?? 0))[0];
  if ((weakness[weakest] ?? 0) > 0) for (let i = 0, changed = 0; i < skills.length && changed < 5; i++) if (skills[i] !== weakest) { skills[i] = weakest; changed++; }
  for (let i = skills.length - 1; i > 0; i--) { const j = random(0, i); [skills[i], skills[j]] = [skills[j], skills[i]]; }
  const seen = new Set<string>(), questions: FractionProblem[] = [];
  for (const skill of skills) {
    let question: FractionProblem | undefined;
    for (let attempt = 0; attempt < 1000; attempt++) {
      const range = stage === 1 ? 5 : stage === 2 ? 6 : stage === 3 ? 7 : stage === 4 ? 8 : 10;
      const linear = (): Poly => [random(-range, range), stage === 5 ? random(1, 4) : 1];
      const A = linear(), B = linear(), C = linear(), D = linear(), E = linear(), k = random(1, stage === 5 ? 6 : 4);
      // 避免重复根让早期题目无谓复杂，同时确保各关有足够的不同题。
      if (new Set([A, B, C, D, E].map(rootOf)).size !== 5) continue;
      let expression: FractionExpr, excluded: Poly[];
      if (skill === "monomial") {
        const common = random(2, 6), a = random(1, 6) * (random(0, 3) === 0 ? -1 : 1), b = random(1, 6), n = random(1, 3), d = random(1, 3);
        expression = leaf([...Array(n).fill(0), common * a], [...Array(d).fill(0), common * b]); excluded = [[0, 1]];
      } else if (skill === "factor") { expression = leaf(product(A, B, [k]), product(A, C, [random(1, 4)])); excluded = [A, C]; }
      else if (skill === "difference") { const n = random(1, 7), P = [-n, 1], Q = [n, 1]; const chosen = random(0, 1) ? P : Q; expression = leaf(product(P, Q, [k]), product(chosen, [random(1, 5)])); excluded = [chosen]; }
      else if (skill === "square") { expression = leaf(product(A, A, [k]), product(A, B, [random(1, 4)])); excluded = [A, B]; }
      else if (skill === "multiply") { expression = operation("×", leaf(product(A, B), product(A, C)), leaf(product(C, [k]), D)); excluded = [A, C, D]; }
      else if (skill === "divide") { expression = operation("÷", leaf(product(A, B), product(C, D)), leaf(A, C)); excluded = [A, C, D]; }
      else if (skill === "add" || skill === "subtract") { const same = random(0, 3) === 0; expression = operation(skill === "add" ? "+" : "−", leaf(A, B), leaf([k], same ? B : C)); excluded = same ? [B] : [B, C]; }
      else {
        switch (random(0, 3)) {
          case 0: expression = operation("×", operation(random(0, 1) ? "+" : "−", leaf(product(A, B), product(A, C)), leaf([k], C)), leaf(C, D)); excluded = [A, C, D]; break;
          case 1: expression = operation("+", operation("÷", leaf(product(A, B), product(C, D)), leaf(A, C)), leaf([k], D)); excluded = [A, C, D]; break;
          case 2: expression = operation("÷", operation("+", leaf(A, C), leaf(B, D)), leaf(E, product(C, D))); excluded = [C, D, E]; break;
          default: expression = operation("−", operation("×", leaf(product(A, B), product(C, D)), leaf(product(C, E), product(A, B))), leaf([k], D)); excluded = [A, B, C, D];
        }
      }
      const key = fractionExpressionText(expression); if (seen.has(key)) continue;
      if (avoid.has(key) && attempt < 100) continue;
      const [n, d] = evaluate(expression), answer = reduce(n, d);
      question = { id: `fraction-${stage}-${questions.length}-${random(100000, 999999)}`, skill, expression, restrictions: [...new Set(excluded.map(rootOf))], answer };
      seen.add(key); break;
    }
    if (!question) throw new Error("题目生成失败，请重新开始");
    questions.push(question);
  }
  return questions;
}
