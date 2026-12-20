import { algebraAdd, algebraMultiply, algebraProduct, divideAlgebra, formatAlgebra, parseAlgebra, type Algebra } from "./factor-symbolic";

export const TRIAL_ROOT_LEVELS = { basic: "基础整数根", integer: "正负整数根", rational: "分数根", mixed: "重根与根式综合" } as const;
export type TrialRootDifficulty = keyof typeof TRIAL_ROOT_LEVELS;
export const TRIAL_ROOT_PLAN = ["basic", "basic", "integer", "integer", "rational", "rational", "mixed", "mixed"] as const;
const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : Math.abs(a);
const linear = (root: number) => `x${root < 0 ? "+" : "-"}${Math.abs(root)}`;

// All questions expand to a small integer polynomial. Only difficulty is public;
// root values and factorisations stay in the private FactorProblem.factors.
export function trialRootFactors(difficulty: TrialRootDifficulty, variant: number, random: () => number): string[] | null {
  const int = (a: number, b: number) => a + Math.floor(random() * (b - a + 1));
  const signed = (a: number, b: number) => int(a, b) * (random() < .5 ? -1 : 1);
  let fs: string[];
  if (difficulty === "basic" || difficulty === "integer") {
    const r = (difficulty === "basic" ? 1 : int(2, 3)) * (variant % 2 ? -1 : 1), a = signed(2, 4), b = signed(2, 4);
    if (a === b || a === r || b === r) return null;
    fs = [linear(r), linear(a), linear(b)];
  } else if (difficulty === "rational" || variant % 2) {
    const q = int(2, 3), p = int(1, 3) * (variant % 2 ? -1 : 1);
    if (gcd(p, q) !== 1) return null;
    const first = `${q}x${p < 0 ? "+" : "-"}${Math.abs(p)}`;
    if (difficulty === "rational") {
      const a = signed(1, 3), b = signed(1, 3); if (a === b) return null;
      fs = [first, linear(a), linear(b)];
    } else {
      const rad = [2, 3, 5, 6, 7][int(0, 4)]; fs = [first, `x-√${rad}`, `x+√${rad}`];
    }
  } else {
    const r = signed(1, 3), a = signed(1, 3), b = signed(1, 3);
    if (a === b || a === r || b === r || a + b === -2 * r) return null;
    fs = [linear(r), linear(r), linear(a), linear(b)];
  }
  const expanded = algebraProduct(fs);
  if ([...expanded].some(([key, [n, d]]) => !key.endsWith(",0,1") || d !== 1n || n > 64n || n < -64n)) return null;
  return fs;
}

function evaluate(poly: Algebra, value: Algebra): Algebra {
  let result: Algebra = new Map();
  for (const [key, coefficient] of poly) {
    const [x, y, radical] = key.split(",").map(Number);
    if (y) throw Error("试根只支持一元多项式");
    let term: Algebra = new Map([[`0,0,${radical}`, coefficient]]);
    for (let i = 0; i < x; i++) term = algebraMultiply(term, value);
    result = algebraAdd(result, term);
  }
  return result;
}

// An exact calculator for a candidate supplied by the learner. No root search,
// private-answer access or floating-point comparison is involved.
export function trialPolynomialRoot(expression: string, input: string) {
  const text = input.replaceAll("−", "-").replace(/\s/g, "");
  if (text.length > 24 || !/^[+-]?\d{1,4}(?:\/[+-]?\d{1,4})?$/.test(text)) throw Error("试根请填整数或分数，例如 -2、1/2");
  const value = parseAlgebra(text), [n, d] = value.get("0,0,1") ?? [0n, 1n];
  if (n > 1000n || n < -1000n || d > 1000n) throw Error("试根数的分子绝对值、分母均不能超过1000");
  const poly = parseAlgebra(expression); if (!poly.size) throw Error("请使用非零多项式");
  const evaluated = evaluate(poly, value), factor = formatAlgebra(algebraAdd(parseAlgebra(`${d}x`), parseAlgebra(String(n)), -1));
  return { candidate: formatAlgebra(value), value: formatAlgebra(evaluated), isRoot: evaluated.size === 0, factor,
    quotient: evaluated.size === 0 ? formatAlgebra(divideAlgebra(poly, parseAlgebra(factor))) : null };
}

function candidates(poly: Algebra) {
  const degree = Math.max(...[...poly.keys()].map(key => Number(key.split(",")[0])));
  const leading = poly.get(`${degree},0,1`), constant = poly.get("0,0,1");
  if (!leading || leading[1] !== 1n || (constant && constant[1] !== 1n)) return "先检查0，再从整数或分数中寻找候选根";
  if (!constant) return "常数项为0，先试x=0并提出公因式x";
  const divisors = (n: bigint) => { const a = Number(n < 0n ? -n : n); return Array.from({ length: a }, (_, i) => i + 1).filter(d => a % d === 0); };
  const values = new Set<string>();
  for (const q of divisors(leading[0])) for (const p of divisors(constant[0])) values.add(formatAlgebra(parseAlgebra(`${p}/${q}`)));
  return [...values].map(r => `±${r}`).join("、");
}

export function trialRootSolution(expression: string, factors: string[]) {
  const original = parseAlgebra(expression), steps = [
    "用因式定理：若P(r)=0，则x−r是P(x)的因式。先试±1等小整数；非首一多项式还需考虑分数根。",
    `有理根定理：把候选根写成最简分数p/q，p整除常数项、q整除最高次项系数。本题候选为 ${candidates(original)}。`
  ];
  let residual = original, index = 0;
  while (factors.length - index > 2) {
    const first = parseAlgebra(factors[index]), [a, ad] = first.get("1,0,1") ?? [0n, 1n], [b, bd] = first.get("0,0,1") ?? [0n, 1n];
    if (!a || [...first.keys()].some(k => !["1,0,1", "0,0,1"].includes(k))) throw Error("试根解答的首因式必须对应有理根");
    const root = formatAlgebra(parseAlgebra(`${-b * ad}/${bd * a}`)), current = formatAlgebra(residual), check = trialPolynomialRoot(current, root);
    if (!check.isRoot) throw Error("试根解答校验失败");
    steps.push(`代入${index ? "上一步的商式" : "原式"}检验：${current.replaceAll("x", `(${root})`)} = ${check.value}，所以 ${root} 是${index ? "商式" : "原式"}的一个根。`);
    const quotient = divideAlgebra(residual, first);
    steps.push(`提出一次因式并降次：${current} = (${factors[index]}) × (${formatAlgebra(quotient)})。${index && factors[index] === factors[index - 1] ? "同一因式再次出现，说明这是重根。" : "可用多项式除法或展开乘积核对。"}`);
    residual = quotient; index++;
  }
  const rest = factors.slice(index).map(f => `(${f})`).join(" × ");
  steps.push(`继续分解降次后的二次式：${formatAlgebra(residual)} = ${rest}。${factors.slice(index).some(f => f.includes("√")) ? "这里使用平方差公式，最后保留两个共轭的根式一次因式。" : "用十字交叉或平方公式，核对首项、交叉项与常数项。"}`);
  steps.push(`展开所有一次因式可还原原式 ${expression}；因式顺序可以交换。`);
  return steps;
}
