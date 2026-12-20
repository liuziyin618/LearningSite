import { fractionPolynomial } from "./fraction-game";
import { parseRootSet, rootEqual, rootSetsEqual, rootText, solveEquation, type EquationSource, type EquationTerm, type Polynomial } from "./equation-algebra";

export const EQUATION_TOPIC = "equation_solving";
export const EQUATION_TITLE = "解方程与验根";
export const EQUATION_TOTAL = 40;
export const EQUATION_DURATION = 600000;
export const EQUATION_VERSION = 2;
// Started v1 rounds retain their original clock and reward budget.
export const equationDuration = (version = EQUATION_VERSION) => version === 1 ? 900000 : EQUATION_DURATION;
export const EQUATION_SKILLS = {
  linear_basic: "移项与合并", linear_both: "两边含未知数", linear_brackets: "括号与负号", linear_nested: "多层括号", linear_zero: "系数与零解", linear_identity: "恒等式", linear_none: "矛盾式",
  fraction_coeff: "分数系数", denominator_two: "两项去分母", denominator_three: "多项去分母", minus_fraction: "分式前的负号", decimal_coeff: "小数系数", decimal_brackets: "小数与括号", numeric_identity: "含分母的恒等与矛盾",
  quadratic_monic: "首一二次方程", quadratic_nonmonic: "非首一二次方程", quadratic_zero: "提公因式与零根", quadratic_difference: "平方差求根", quadratic_square: "完全平方与重根", quadratic_rational: "分数根", quadratic_formula: "配方、公式与无理根", quadratic_none: "判别式与无实数解",
  rational_linear: "一次分式方程", rational_two: "不同分母通分", rational_sign: "相反分母", rational_product: "乘积分母", rational_square: "平方分母", rational_quadratic: "清分母后二次", extraneous_one: "求根后剔除增根", extraneous_all: "候选根均不合法", rational_identity: "带限制的恒等式", rational_none: "分式方程无解",
  diagnose_divide: "除以含未知数的式子会漏解", diagnose_sign: "去括号符号辨析", diagnose_denominator: "去分母漏乘辨析", diagnose_square: "平方变形引入增根", diagnose_valid: "等价变形辨析", parameter: "参数代入与系数退化"
} as const;
export type EquationSkill = keyof typeof EQUATION_SKILLS;
export const EQUATION_STAGES = [
  { stage: 1, name: "第一关", title: "移项与括号", skills: ["linear_basic", "linear_both", "linear_brackets", "linear_nested", "linear_zero", "linear_identity", "linear_none"] },
  { stage: 2, name: "第二关", title: "分数与去分母", skills: ["fraction_coeff", "denominator_two", "denominator_three", "minus_fraction", "decimal_coeff", "decimal_brackets", "numeric_identity"] },
  { stage: 3, name: "第三关", title: "二次方程全解", skills: ["quadratic_monic", "quadratic_nonmonic", "quadratic_zero", "quadratic_difference", "quadratic_square", "quadratic_rational", "quadratic_formula", "quadratic_none"] },
  { stage: 4, name: "第四关", title: "分式方程与验根", skills: ["rational_linear", "rational_two", "rational_sign", "rational_product", "rational_square", "rational_quadratic", "extraneous_one", "extraneous_all", "rational_identity", "rational_none"] },
  { stage: 5, name: "第五关", title: "综合辨析与反例", skills: ["diagnose_divide", "diagnose_sign", "diagnose_denominator", "diagnose_square", "diagnose_valid", "parameter", "quadratic_formula", "quadratic_none", "extraneous_one", "extraneous_all", "rational_identity", "denominator_three"] }
] as const;
export const EQUATION_ERRORS = { format: "输入格式", domain: "原式分母限制", extraneous: "增根未剔除", missing_root: "漏解", solution_kind: "解的情况判断", diagnosis: "变形辨析", calculation: "计算或符号" } as const;
export type EquationError = keyof typeof EQUATION_ERRORS;
const DIAGNOSES = [
  { code: "valid", label: "等价变形，解集不变" }, { code: "divide", label: "除式可能为0，会漏解" },
  { code: "sign", label: "去括号时符号错误" }, { code: "denominator", label: "去分母时有项漏乘" }, { code: "square", label: "平方后可能引入增根" }
] as const;
export type EquationValues = { kind: "finite" | "none" | "all"; roots: string; excluded: string; diagnosis?: string };
export type EquationProblem = {
  id: string; skill: EquationSkill; source: EquationSource; display: string; instruction: string;
  needsDomain: boolean; diagnosis?: { transformation: string; choices: { code: string; label: string }[] };
  solution: { kind: "finite" | "none" | "all"; roots: string[]; excluded: string[] }; correctDiagnosis?: string; steps: string[];
};
export type EquationAnswer = { revealed?: boolean; revealedAt?: string; index: number; values: EquationValues; lastValues: EquationValues; correct: boolean; solved: boolean; answeredAt: string; solvedAt?: string; errors: EquationError[] };
const term = (numerator: Polynomial, denominator: Polynomial = [1]): EquationTerm => ({ numerator, denominator });
const linear = (a: number, b: number): Polynomial => [b, a];
const product = (a: Polynomial, b: Polynomial) => {
  const p = Array(a.length + b.length - 1).fill(0) as number[]; a.forEach((v, i) => b.forEach((w, j) => { p[i + j] += v * w; })); return p;
};
const polynomial = (p: Polynomial) => fractionPolynomial(p).replaceAll("−", "-");
const termText = (t: EquationTerm) => t.denominator.length === 1 && t.denominator[0] === 1 ? polynomial(t.numerator) : `(${polynomial(t.numerator)})/(${polynomial(t.denominator)})`;
export const equationSourceText = (s: EquationSource) => `${s.left.map(termText).join(" + ")} = ${s.right.map(termText).join(" + ")}`;
export const equationMethodHint = (skill: EquationSkill) => skill.startsWith("rational") || skill.startsWith("extraneous") ? "先找原式分母为0的值，再去分母求根；候选根必须回到原式检验。"
  : skill.startsWith("quadratic") ? "先整理成一般式；可因式分解时令各因式为0，否则用判别式和求根公式，重根只写一次。"
  : skill.startsWith("diagnose") ? "先判断变形是否保留原方程的全部解，再独立求原方程的解。"
  : "每次运算作用于等号两边；去括号时检查负号，系数为0时区分恒等式与矛盾式。";

function makeProblem(skill: EquationSkill, stage: number, random: () => number): EquationProblem {
  const pick = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const nz = (max = 9) => pick(1, max) * (random() < .5 ? -1 : 1);
  const a = nz(stage === 1 ? 4 : 8), b = nz(), r = pick(-9, 9), s = r + pick(1, 7), d = pick(2, 7), e = d + pick(1, 3), k = pick(1, 5);
  const X = linear(1, -r), Y = linear(1, -s), C = (n: number) => term([n]);
  let source: EquationSource = { left: [term(linear(a, b))], right: [C(a * r + b)] }, display = "", diagnosis: EquationProblem["diagnosis"], correctDiagnosis: string | undefined;
  switch (skill) {
    case "linear_basic": break;
    case "linear_both": source = { left: [term(linear(a + k, b))], right: [term(linear(k, a * r + b))] }; break;
    case "linear_brackets": source = { left: [term(linear(a, -a * r)), C(b)], right: [C(b)] }; display = `${a}(x - (${r})) + (${b}) = ${b}`; break;
    case "linear_nested": source = { left: [term(linear(-a, a * (b + r)))], right: [C(a * b)] }; display = `${a}[${b} - (x - (${r}))] = ${a * b}`; break;
    case "linear_zero": source = { left: [term(linear(a, b))], right: [C(b)] }; break;
    case "linear_identity": source = { left: [term(linear(a, b)), C(k)], right: [term(linear(a, b + k))] }; break;
    case "linear_none": source = { left: [term(linear(a, b))], right: [term(linear(a, b + k))] }; break;
    case "fraction_coeff": source = { left: [term(linear(a, b), [d])], right: [term([a * r + b], [d])] }; break;
    case "denominator_two": source = { left: [term(X, [d])], right: [term(linear(1, -s), [e])] }; break;
    case "denominator_three": source = { left: [term(linear(a, b), [d]), term(linear(-k, r), [e])], right: [term([s], [k + 1])] }; break;
    case "minus_fraction": source = { left: [term(linear(-a, -b), [d]), C(k)], right: [term(linear(1, -s), [e])] }; break;
    case "decimal_coeff": source = { left: [term(linear(a, b), [10])], right: [term([a * r + b], [10])] }; display = `${a / 10}x + (${b / 10}) = ${(a * r + b) / 10}`; break;
    case "decimal_brackets": source = { left: [term(linear(a, -a * r), [10]), term([b], [10])], right: [term([s], [10])] }; display = `${a / 10}(x - (${r})) + (${b / 10}) = ${s / 10}`; break;
    case "numeric_identity": source = { left: [term(linear(a, b), [d]), C(k)], right: [term(linear(a, b + k * d + (random() < .5 ? 0 : k)), [d])] }; break;
    case "quadratic_monic": source = { left: [term(product(X, Y))], right: [C(0)] }; break;
    case "quadratic_nonmonic": source = { left: [term(product(linear(a, -r), linear(k + 1, -s)))], right: [C(0)] }; break;
    case "quadratic_zero": source = { left: [term(product([0, 1], linear(a, b)))], right: [C(0)] }; break;
    case "quadratic_difference": source = { left: [term([-d * d, 0, k * k])], right: [C(0)] }; break;
    case "quadratic_square": source = { left: [term(product(linear(a, b), linear(a, b)))], right: [C(0)] }; break;
    case "quadratic_rational": source = { left: [term(product(linear(d, -a), linear(e, -b)))], right: [C(0)] }; break;
    case "quadratic_formula": source = { left: [term([r * r - [2, 3, 5, 6, 7, 10][pick(0, 5)], -2 * r, 1])], right: [C(0)] }; break;
    case "quadratic_none": source = { left: [term([r * r + k, -2 * r, 1])], right: [C(0)] }; break;
    case "rational_linear": source = { left: [term([a], X)], right: [C(k)] }; break;
    case "rational_two": source = { left: [term([a], X), term([b], Y)], right: [C(0)] }; break;
    case "rational_sign": source = { left: [term([a], X), term([b], X.map(n => -n))], right: [C(k)] }; break;
    case "rational_product": source = { left: [term([a], product(X, Y))], right: [term([k], X)] }; break;
    case "rational_square": source = { left: [term([k * k], product(X, X))], right: [C(1)] }; break;
    case "rational_quadratic": source = { left: [term(product(linear(d, -a), linear(e, -b)), X)], right: [C(0)] }; break;
    case "extraneous_one": source = { left: [term(product(X, Y), X)], right: [C(0)] }; break;
    case "extraneous_all": source = { left: [term(X, X)], right: [C(0)] }; break;
    case "rational_identity": source = { left: [term(product(X, Y), X)], right: [term(Y)] }; break;
    case "rational_none": source = { left: [term([k], X)], right: [C(0)] }; break;
    case "parameter": {
      const parameter = random() < .5 ? k : k + 1, constant = random() < .5 ? 0 : b;
      source = { left: [term(linear(parameter - k, b))], right: [C(b + constant)] };
      display = `已知 a = ${parameter}： (a - ${k})x + (${b}) = ${b + constant}`; break;
    }
    case "diagnose_divide": source = { left: [term(product(X, Y))], right: [C(0)] }; correctDiagnosis = "divide"; diagnosis = { transformation: `两边同时除以 x - (${r})，得到 x - (${s}) = 0。`, choices: [...DIAGNOSES] }; break;
    case "diagnose_sign": source = { left: [term(linear(-a, a * r)), C(b)], right: [C(k)] }; display = `${-a}(x - (${r})) + (${b}) = ${k}`; correctDiagnosis = "sign"; diagnosis = { transformation: `去括号得到 ${-a}x + (${-a * r + b}) = ${k}。`, choices: [...DIAGNOSES] }; if (r === 0) { source = { left: [term(linear(-a, a)), C(b)], right: [C(k)] }; display = `${-a}(x - 1) + (${b}) = ${k}`; diagnosis.transformation = `去括号得到 ${-a}x + (${-a + b}) = ${k}。`; } break;
    case "diagnose_denominator": source = { left: [term(X, [d]), C(k)], right: [C(s)] }; correctDiagnosis = "denominator"; diagnosis = { transformation: `两边乘${d}，得到 x - (${r}) + ${k} = ${s * d}。`, choices: [...DIAGNOSES] }; break;
    case "diagnose_square": { const root = r || 1; source = { left: [term([0, 1])], right: [C(root)] }; correctDiagnosis = "square"; diagnosis = { transformation: `两边平方得到 x² = ${root * root}，并认定与原方程解集相同。`, choices: [...DIAGNOSES] }; break; }
    case "diagnose_valid": correctDiagnosis = "valid"; diagnosis = { transformation: `两边同时乘${d}，得到 ${polynomial(linear(a * d, b * d))} = ${(a * r + b) * d}。`, choices: [...DIAGNOSES] }; break;
  }
  const solution = solveEquation(source), needsDomain = [...source.left, ...source.right].some(t => t.denominator.length > 1);
  const roots = solution.roots.map(rootText), excluded = solution.excluded.map(rootText), kind = solution.kind;
  const reduced = solution.reducedNumerator.map((c, i) => c === "0" ? "" : `${i ? `(${c})` : c}${i === 1 ? "x" : i === 2 ? "x²" : ""}`).filter(Boolean).reverse().join(" + ") || "0";
  const steps = [equationMethodHint(skill), ...(needsDomain ? [`原式分母不能为0：x ≠ ${excluded.join("、")}。即使约去因式，这些限制仍需保留。`] : []),
    `在原式允许范围内，移项合并后解：${reduced} = 0。`,
    ...(solution.discriminant !== null ? [`判别式 Δ = b² - 4ac = ${solution.discriminant}。Δ<0时无实根，Δ=0时有一个不同实根，Δ>0时用 x=(-b±sqrt(Δ))/(2a) 求两个实根。`] : []),
    kind === "all" ? "整理后为0=0，所以原式定义域中的所有实数都满足；分母排除值仍不能取。" : kind === "none" ? "整理并检查原式限制后，没有符合条件的实数解。" : `原方程的全部实数解：${roots.join("，")}。重根只写一次，不能遗漏零根或负根。`,
    ...(diagnosis ? [`变形辨析：${DIAGNOSES.find(d => d.code === correctDiagnosis)!.label}。`] : [])];
  return { id: "", skill, source, display: display || equationSourceText(source), instruction: "在实数范围内求原方程的全部解。", needsDomain, ...(diagnosis ? { diagnosis, correctDiagnosis } : {}), solution: { kind, roots, excluded }, steps };
}

export function equationQuestionKey(p: EquationProblem) { return `${JSON.stringify(p.source)}:${p.display}:${p.diagnosis?.transformation ?? ""}`; }
export function generateEquationRound(stage: number, weakness: Partial<Record<EquationSkill, number>> = {}, avoid: ReadonlySet<string> = new Set(), random = Math.random) {
  const config = EQUATION_STAGES[stage - 1]; if (!config) throw new Error("未知方程关卡");
  const skills: EquationSkill[] = [...config.skills];
  // 保证每种题型至少一题，余量按近期薄弱情况加权；不以重复题替代全面覆盖。
  while (skills.length < EQUATION_TOTAL) {
    const weights = config.skills.map(s => 1 + Math.min(8, weakness[s] ?? 0)), total = weights.reduce((a, b) => a + b, 0);
    let value = random() * total, index = 0; while (index < weights.length - 1 && (value -= weights[index]) >= 0) index++;
    skills.push(config.skills[index]);
  }
  for (let i = skills.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [skills[i], skills[j]] = [skills[j], skills[i]]; }
  const chosen = new Set<string>();
  return skills.map((skill, index) => {
    let problem: EquationProblem | null = null;
    for (let attempt = 0; attempt < 400; attempt++) {
      const candidate = makeProblem(skill, stage, random), key = equationQuestionKey(candidate);
      if (chosen.has(key) || attempt < 300 && avoid.has(key)) continue;
      problem = candidate; chosen.add(key); break;
    }
    if (!problem) throw new Error("未能生成不同的新题，请重新开始");
    return { ...problem, id: `equation-${index + 1}` };
  });
}

export function equationAnswerStatus(problem: EquationProblem, values: EquationValues) {
  const fail = (code: EquationError, message: string) => ({ correct: false, code: code as EquationError | null, message });
  try {
    const excluded = parseRootSet(values.excluded), expectedExcluded = problem.solution.excluded.flatMap(s => parseRootSet(s));
    if (!rootSetsEqual(excluded, expectedExcluded)) return fail("domain", problem.needsDomain ? "原式分母限制不完整或不正确；先找出所有让原分母为0的值。" : "原式没有含未知数的分母，不需要额外排除值。");
    const roots = parseRootSet(values.roots), expectedRoots = problem.solution.roots.flatMap(s => parseRootSet(s));
    if (values.kind !== "finite" && roots.length) return fail("solution_kind", "选择无解或恒等时，不要再填写有限个根。");
    if (roots.some(r => excluded.some(e => rootEqual(r, e)))) return fail("extraneous", "答案中含有原式分母为0的值，这是增根，需要剔除。");
    if (values.kind !== problem.solution.kind) return fail("solution_kind", "请重新判断：有限个实数解、无实数解，还是定义域中的所有实数都满足。");
    if (!rootSetsEqual(roots, expectedRoots)) {
      if (roots.length < expectedRoots.length && roots.every(r => expectedRoots.some(e => rootEqual(e, r)))) return fail("missing_root", "还有根被遗漏；检查零根、负根和另一个因式，重根只需写一次。");
      return fail("calculation", "解集不正确；检查移项、去括号、去分母及计算符号。");
    }
    if (problem.diagnosis && values.diagnosis !== problem.correctDiagnosis) return fail("diagnosis", "方程的解已核对，变形依据还需检查：是否漏乘、变号错误、除以可能为0的式子，或平方引入了新根。");
    return { correct: true, code: null, message: "全部解及原式限制均正确 ✓" };
  } catch (error) { return fail("format", error instanceof Error ? error.message : "请检查答案格式"); }
}
export const correctEquation = (p: EquationProblem, v: EquationValues) => equationAnswerStatus(p, v).correct;
export const equationSolutionValues = (p: EquationProblem): EquationValues => ({ kind: p.solution.kind, roots: p.solution.roots.join(","), excluded: p.solution.excluded.join(","), ...(p.correctDiagnosis ? { diagnosis: p.correctDiagnosis } : {}) });
export const equationPublicProblem = ({ solution: _solution, steps: _steps, correctDiagnosis: _diagnosis, skill, ...p }: EquationProblem) => ({ ...p,
  label: skill.startsWith("diagnose") ? "等价变形辨析" : skill === "parameter" ? "参数代入方程" : skill.startsWith("quadratic") ? "一元二次方程" : skill.startsWith("rational") || skill.startsWith("extraneous") ? "分式方程与验根" : "一次方程",
  methodHint: equationMethodHint(skill)
});
