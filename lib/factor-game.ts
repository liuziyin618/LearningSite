import { trialRootSolution } from "./factor-trial-root";
import { algebraProduct, algebraMultiply, parseAlgebra, formatAlgebra } from "./factor-symbolic";
import { generateAdvancedRound, correctStructured, type StructuredFactor } from "./factor-advanced";
import { REPEAT_BONUS_RULES } from "./math-repeat-bonus";

// v17第五关加入分层试根；v16取消第四/五关约分，v15第四/五关25题并穿插题型；v14及更早轮次保留开局题数与规则。
export const FACTOR_TOTAL = 50;
export const FACTOR_VERSION = 17;
export const factorTotal = (version: number, stage = 1) => version >= 15 && stage >= 4 ? 25 : (version === 10 || version >= 13) && stage >= 3 ? 40 : FACTOR_TOTAL;
export const FACTOR_DURATION_MS = 600000;
export const FACTOR_SPEED_RULE = "math_factor_speed_bonus";
export const factorDuration = (version: number, stage = 1) => {
  if (version >= 12) return FACTOR_DURATION_MS;
  if (version >= 11) return stage >= 3 ? 900000 : FACTOR_DURATION_MS;
  if (version >= 10 && stage >= 2 || version >= 9 && stage === 2) return 900000;
  return version >= 4 ? FACTOR_DURATION_MS : 300000;
};
export const FACTOR_REWARD = "math_factor_95";
export const FACTOR_HIGH_REWARD = "math_factor_97";
export const FACTOR_LEGACY_REWARD = "math_factor_98";
export const FACTOR_PERFECT_REWARD = "math_factor_perfect";
export const FACTOR_TOPIC = "factorisation";
export const FACTOR_STAGES = [
  { stage: 1, name: "第一关", title: "轻松入门", description: "只练小整数一元二次式，因式常数不超过5，多数首项系数为1，少量为2", maxConstant: 5, maxLeading: 2, nonmonic: .2, fractions: 0, denominators: [1], formCounts: [50, 0, 0, 0, 0], perfectMinutes: 10, nearMinutes: 0, encouragementMinutes: 5 },
  { stage: 2, name: "第二关", title: "拆系数进阶", description: "小整数为主，逐步加入二元式、简单公因式和换元", maxConstant: 7, maxLeading: 3, nonmonic: .5, fractions: 0, denominators: [1], formCounts: [30, 10, 5, 0, 5], perfectMinutes: 15, nearMinutes: 0, encouragementMinutes: 5 },
  { stage: 3, name: "第三关", title: "分数初挑战", description: "加入10道分数系数题，分母2～3，练习精确约分", maxConstant: 12, maxLeading: 5, nonmonic: .8, fractions: 10, denominators: [2, 3], formCounts: [10, 10, 10, 10, 10], perfectMinutes: 20, nearMinutes: 0, encouragementMinutes: 5 },
  { stage: 4, name: "第四关", title: "混合攻坚", description: "20道分数系数题，更大系数与高次换元组合", maxConstant: 16, maxLeading: 6, nonmonic: .9, fractions: 20, denominators: [2, 3, 4, 5], formCounts: [10, 10, 10, 10, 10], perfectMinutes: 40, nearMinutes: 20, encouragementMinutes: 10 },
  { stage: 5, name: "第五关", title: "因式分解大师", description: "30道分数系数题，双因式分母、大系数和复杂符号", maxConstant: 20, maxLeading: 8, nonmonic: .95, fractions: 30, denominators: [2, 3, 4, 5, 6, 8], formCounts: [10, 10, 10, 10, 10], perfectMinutes: 60, nearMinutes: 30, encouragementMinutes: 15 }
] as const;
export function factorRoundConfig(version: number, stage: number) {
  const config = FACTOR_STAGES[stage - 1];
  if (!config) throw new Error("不存在的关卡");
  const total = factorTotal(version, stage), ratio = total / FACTOR_TOTAL;
  const fractions = Math.round(config.fractions * ratio);
  const advanced = version >= 14 && stage >= 4;
  const description = version >= 17 && stage === 5 ? "8题试根与降次（基础整数根、正负整数根、分数根、重根与根式综合各2题）、5题根式、5题括号公因式、7题连续分解；题型随机穿插，相邻题型不同" : version >= 16 && stage >= 4 ? stage === 4 ? "2题小系数衔接、7题根式、9题括号公因式、7题连续分解；题型随机穿插，相邻题型不同" : "8题根式、8题括号公因式、9题连续分解；题型随机穿插，相邻题型不同" : version >= 15 && stage >= 4 ? stage === 4 ? "2题小系数衔接、5题根式、7题括号公因式、6题连续分解、5题简单约分；题型随机穿插，相邻题型不同" : "4题公因式、4题根式、5题连续分解、7题约分后分解、5题约分综合；题型随机穿插，相邻题型不同，保留原式限制" : advanced ? stage === 4 ? "8题小系数衔接、10题根式、12题括号公因式、10题连续分解；由浅入深" : "6题公因式、6题根式、8题连续分解、12题约分后分解、8题约分综合；保留原式限制" : config.description.replace(/\d+道分数/, `${fractions}道分数`);
  return { ...config, title: advanced ? stage === 4 ? "根式与连续分解" : version >= 17 ? "试根与综合分解" : version >= 16 ? "根式与综合分解" : "约分与综合分解" : config.title, advanced, total, fractions, formCounts: config.formCounts.map(count => Math.round(count * ratio)),
    crossMin: Math.ceil(total * .84), crossMax: Math.floor(total * .96),
    description };
}
export const stageReward = (stage: number, perfect = true) => `math_factor_stage_${stage}_${perfect ? "perfect" : "excellent"}`;
export const stageEncouragement = (stage: number) => `math_factor_stage_${stage}_encouragement`;
export const FACTOR_STAGE_RULES = FACTOR_STAGES.flatMap(s => [
  { code: stageReward(s.stage), name: `因式分解${s.name}闯关成功`, rewardSeconds: s.perfectMinutes * 60, description: `${s.name}：规定时间内完成本轮题目，首次全对100分；首次通关前使用本档；基础档互斥，可加提前完成奖励` },
  ...(s.nearMinutes ? [{ code: stageReward(s.stage, false), name: `因式分解${s.name}优秀奖励`, rewardSeconds: s.nearMinutes * 60, description: `${s.name}：规定时间内完成本轮题目，首次97分以上但不足100分，未通关，可重试；基础档互斥，不叠加提前完成奖励` }] : []),
  { code: stageEncouragement(s.stage), name: `因式分解${s.name}鼓励奖励`, rewardSeconds: s.encouragementMinutes * 60, description: `${s.name}：规定时间内完成本轮题目，首次达到95分，未命中更高档时每次奖励；不叠加提前完成奖励` }
]);
export const stageSpeedRule = (stage: number) => stage === 2 ? FACTOR_SPEED_RULE : `math_factor_stage_${stage}_speed`;
export const FACTOR_SPEED_DEFAULT = { code: FACTOR_SPEED_RULE, name: "因式分解提前完成奖励", rewardSeconds: 300, description: "第二关新轮次100分通关且在规定时间内做完，每完整提前30秒额外奖励5分钟；不足30秒不计，未满分、超时、练习、退出无提前完成奖励" };
export const factorSpeedStep = (version: number, stage: number) => version >= 5 ? stage === 1 ? 60000 : stage === 5 ? 10000 : 30000 : 30000;
export const FACTOR_SPEED_RULES = [FACTOR_SPEED_DEFAULT, ...[1, 3, 4, 5].map(stage => ({ code: stageSpeedRule(stage), name: `因式分解${FACTOR_STAGES[stage - 1].name}提前完成奖励`, rewardSeconds: stage === 1 ? 300 : 600, description: `${FACTOR_STAGES[stage - 1].name}新轮次100分通关且在本轮限时内做完，每完整提前${factorSpeedStep(5, stage) / 1000}秒额外奖励${stage === 1 ? 5 : 10}分钟；不足一个时段不计，未满分、超时、练习、退出无提前完成奖励` }))];
export const stageImprovementRule = (stage: number) => `math_factor_stage_${stage}_improvement`;
export const FACTOR_REPEAT_ENCOURAGEMENT = "math_factor_stage_5_repeat_encouragement";
export const FACTOR_REPEAT_INCREMENT = "math_factor_stage_5_improvement_increment";
export const FACTOR_REPEAT_EXCELLENT = "math_factor_stage_5_repeat_excellent";
// 与旧计时规则分开，分式化简继续使用原有规则。
export const FACTOR_REPEAT_RULES = [
  REPEAT_BONUS_RULES[0],
  ...FACTOR_STAGES.map(s => ({ code: stageImprovementRule(s.stage), name: `因式分解${s.name}再次满分提速`, rewardSeconds: (s.stage <= 4 ? s.stage * 5 : 20) * 60, description: `首次满分通关后，${factorDuration(FACTOR_VERSION, s.stage) / 60000}分钟内再次满分且严格快于上一次满分用时才奖励；不叠加原基础奖和提前完成奖。第五关另有累计提速档位。` })),
  { code: FACTOR_REPEAT_ENCOURAGEMENT, name: "因式分解第五关再次满分鼓励", rewardSeconds: 900, description: "第五关首次通关后，在本轮限时内满分但未快于上一次满分用时，奖励15分钟；与提速和97分优秀奖励互斥。" },
  { code: FACTOR_REPEAT_EXCELLENT, name: "因式分解第五关再次挑战97分优秀", rewardSeconds: 600, description: "第五关首次通关后，在本轮限时内完成全部题目，首次得分达到97分但不足100分，奖励10分钟；不改变满分用时基线或递增档位，不叠加其他奖励。" },
  { code: FACTOR_REPEAT_INCREMENT, name: "因式分解第五关提速递增", rewardSeconds: 600, description: "再次满分且比上一次满分快超过10秒，下一轮提速奖励档位增加10分钟；恰好10秒不递增。档位按学习账号独立累计。" }
];
export const isFactorReward = (code: string) => [FACTOR_REWARD, FACTOR_HIGH_REWARD, FACTOR_LEGACY_REWARD, FACTOR_PERFECT_REWARD, ...FACTOR_SPEED_RULES.map(r => r.code), ...FACTOR_STAGE_RULES.map(r => r.code), ...FACTOR_REPEAT_RULES.map(r => r.code)].includes(code);
export const FACTOR_SKILLS = {
  trial_root: "试根与降次", cross_positive: "十字交叉 · 同号", cross_negative: "十字交叉 · 异号", cross_nonmonic: "十字交叉 · 首项系数",
  square_sum: "完全平方和", square_diff: "完全平方差", difference_squares: "平方差"
};
export type FactorSkill = keyof typeof FACTOR_SKILLS;
export type Scalar = number | string;
export type Factors = [Scalar, Scalar, Scalar, Scalar];
export type FactorForm = { kind: "quadratic" | "bivariate" | "power" | "mixed" | "common"; power: number; secondVariable: boolean; commonCoefficient: number; commonX: number; commonY: number; structured?: StructuredFactor };
export type FactorProblem = { id: string; a: Scalar; b: Scalar; c: Scalar; skill: FactorSkill; factors: Factors; form?: FactorForm };
export type FactorPublicProblem = Omit<FactorProblem, "factors">;
export type FactorAnswer = { revealed?: boolean; revealedAt?: string; index: number; factors: Factors; correct: boolean; answeredAt: string; solved?: boolean; lastFactors?: Factors; solvedAt?: string };
const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : Math.abs(a);
const gcdBig = (a: bigint, b: bigint): bigint => b ? gcdBig(b, a % b) : a < 0n ? -a : a;
function rational(value: Scalar): [bigint, bigint] {
  const text = String(value).replaceAll("−", "-").replaceAll(" ", "");
  if (!/^[+-]?\d{1,6}(?:\/[+-]?\d{1,6})?$/.test(text)) throw new Error("请输入整数或分数，如 -3/4");
  const [n, d = "1"] = text.split("/"), numerator = BigInt(n), denominator = BigInt(d);
  if (!denominator) throw new Error("分母不能为0");
  const common = gcdBig(numerator, denominator), sign = denominator < 0n ? -1n : 1n;
  return [numerator / common * sign, denominator / common * sign];
}
const scalarOf = (n: bigint, d: bigint): Scalar => {
  const common = gcdBig(n, d), sign = d < 0n ? -1n : 1n, nn = n / common * sign, dd = d / common * sign;
  return dd === 1n ? Number(nn) : `${nn}/${dd}`;
};
export function validScalar(value: Scalar) { try { const [n, d] = rational(value); return n <= 10000n && n >= -10000n && d <= 1000n; } catch { return false; } }
export function scalarEqual(a: Scalar, b: Scalar) { const [n, d] = rational(a), [m, q] = rational(b); return n * q === m * d; }
export function scalarValue(a: Scalar) { const [n, d] = rational(a); return Number(n) / Number(d); }
export function scalarTimes(a: Scalar, b: Scalar): Scalar { const [n, d] = rational(a), [m, q] = rational(b); return scalarOf(n * m, d * q); }
export function scalarPlus(a: Scalar, b: Scalar): Scalar { const [n, d] = rational(a), [m, q] = rational(b); return scalarOf(n * q + m * d, d * q); }
export function expandFactors([a, b, c, d]: Factors) { return [scalarTimes(a, c), scalarPlus(scalarTimes(a, d), scalarTimes(b, c)), scalarTimes(b, d)] as const; }
export function correctFactors(problem: Pick<FactorProblem, "a" | "b" | "c"> & Partial<Pick<FactorProblem,"form">>, factors: Factors) {
  if (problem.form?.structured) return correctStructured(problem.form.structured, factors);
  try { return factors.every(validScalar) && !scalarEqual(factors[0], 0) && !scalarEqual(factors[2], 0)
    && expandFactors(factors).every((n, i) => scalarEqual(n, [problem.a, problem.b, problem.c][i])); } catch { return false; }
}
export function factorScore(total: number, correct: number, elapsedMs: number, mode: string, version = 5, stage = 1) {
  const durationMs = factorDuration(version, stage), speedStepMs = factorSpeedStep(version, stage), expectedTotal = factorTotal(version, stage);
  const timed = mode === "challenge" && total === expectedTotal && elapsedMs >= 0 && elapsedMs <= durationMs && Number.isInteger(correct) && correct >= 0 && correct <= expectedTotal;
  const points = correct * (100 / expectedTotal), passed = timed && correct === expectedTotal, percent = total ? Math.round(correct / total * 10000) / 100 : 0;
  if (version >= 4) {
    const eligible = timed && !!FACTOR_STAGES[stage - 1] && points >= 95;
    const rewardCode = !eligible ? null : passed ? stageReward(stage) : stage >= 4 && points >= 97 ? stageReward(stage, false) : stageEncouragement(stage);
    return { total, correct, points, percent, stage, eligible, passed, rewardCode, durationMs, speedStepMs, speedUnits: passed ? Math.floor((durationMs - elapsedMs) / speedStepMs) : 0 };
  }
  if (version === 3) {
    const eligible = timed && !!FACTOR_STAGES[stage - 1] && (passed || stage >= 4 && points >= 97);
    return { total, correct, points, percent, stage, eligible, passed, rewardCode: eligible ? stageReward(stage, passed) : null, durationMs, speedStepMs, speedUnits: 0 };
  }
  const eligible = timed && correct >= (version < 2 ? 49 : 48);
  return { total, correct, points, percent, stage, eligible, passed, durationMs, speedStepMs, speedUnits: 0,
    rewardCode: eligible ? correct === 50 ? FACTOR_PERFECT_REWARD : version < 2 ? FACTOR_LEGACY_REWARD : correct >= 49 ? FACTOR_HIGH_REWARD : FACTOR_REWARD : null };
}
export function factorRewardBreakdown(score: ReturnType<typeof factorScore>, rates: Record<string, number>) {
  const baseSeconds = score.eligible && score.rewardCode && rates[`${score.rewardCode}:active`] === 1 ? Math.max(0, rates[score.rewardCode] ?? 0) : 0;
  // 早期v4仅有通用计时快照，保留其原金额；新开局按关卡专用快照计算。
  const stageCode = stageSpeedRule(score.stage), speedCode = rates[stageCode] !== undefined ? stageCode : FACTOR_SPEED_RULE;
  // 鼓励/优秀档也有基础奖，但只有全部首次答对并通关才能叠加计时奖。
  const speedUnits = score.passed ? score.speedUnits : 0;
  const speedSeconds = baseSeconds > 0 && rates[`${speedCode}:active`] === 1 ? speedUnits * Math.max(0, rates[speedCode] ?? 0) : 0;
  return { baseSeconds, speedSeconds, totalSeconds: baseSeconds + speedSeconds, speedUnits };
}
const superscripts = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const powerText = (letter: string, power: number) => !power ? "" : power === 1 ? letter : `${letter}${String(power).split("").map(n => superscripts[Number(n)]).join("")}`;
const monomial = (x: number, y: number) => `${powerText("x", x)}${powerText("y", y)}`;
export function factorBasis(form?: FactorForm) {
  const power = form?.power ?? 1, y = form?.secondVariable ? 1 : 0;
  const outside = `${form && form.commonCoefficient !== 1 ? form.commonCoefficient : ""}${monomial(form?.commonX ?? 0, form?.commonY ?? 0)}`;
  return { u: monomial(power, 0), v: monomial(0, y), middle: monomial(power, y), outside, kind: form?.kind ?? "quadratic" };
}
export function coefficientTerm(n: Scalar, unit: string) {
  const negative = scalarValue(n) < 0, abs = scalarTimes(n, negative ? -1 : 1), coefficient = String(abs);
  return scalarEqual(n, 0) ? "0" : `${negative ? "−" : ""}${unit && scalarEqual(abs, 1) ? "" : unit && coefficient.includes("/") ? `(${coefficient})` : coefficient}${unit}`;
}
export function polynomial(a: Scalar, b: Scalar, c: Scalar, form?: FactorForm) {
  if (form?.structured) return form.structured.denominator ? `(${form.structured.expression}) / (${form.structured.denominator})` : form.structured.expression;
  const p = form?.power ?? 1, y = form?.secondVariable ? 1 : 0, gx = form?.commonX ?? 0, gy = form?.commonY ?? 0, g = form?.commonCoefficient ?? 1;
  const terms: [Scalar, string][] = [[scalarTimes(a, g), monomial(2 * p + gx, gy)], [scalarTimes(b, g), monomial(p + gx, y + gy)], [scalarTimes(c, g), monomial(gx, 2 * y + gy)]];
  return terms.filter(([n]) => !scalarEqual(n, 0)).map(([n, unit], i) => `${scalarValue(n) < 0 ? i ? " − " : "−" : i ? " + " : ""}${coefficientTerm(scalarTimes(n, scalarValue(n) < 0 ? -1 : 1), unit)}`).join("");
}
export function factorExpression([a, b, c, d]: Factors, form?: FactorForm) {
  if (form?.structured) return [a,b,c,d].slice(0,form.structured.slots).map(f=>`(${f})`).join("");
  const basis = factorBasis(form);
  const linear = (n: Scalar, k: Scalar) => `${coefficientTerm(n, basis.u)}${scalarValue(k) < 0 ? " − " : " + "}${coefficientTerm(scalarTimes(k, scalarValue(k) < 0 ? -1 : 1), basis.v)}`;
  return `${basis.outside}(${linear(a, b)})(${linear(c, d)})`;
}
export function factorExplanation(problem: FactorProblem) {
  if (problem.form?.structured) {
    const p=problem.form.structured, fs=problem.factors.slice(0,p.slots).map(String), product=(f:string[])=>formatAlgebra(algebraProduct(f)), grouped=(f:string[])=>f.map(v=>`(${v})`).join(" × ");
    const steps:string[]=[];
    if(p.denominator) steps.push(`先确定取值范围：${p.restrictions?.join("，")}；约分后仍保留。`,`分子可分解为 (${p.denominator}) × (${product(fs)})。先展开核对：两者乘积等于原分子。`,`约去分子、分母共同的 (${p.denominator})，剩下 ${product(fs)}。只能约去相乘的因式。`);
    if(p.kind==="trial-root") {
      steps.push(...trialRootSolution(p.expression, fs));
    } else if(p.kind==="nested") {
      const first=product(fs.slice(0,2)),second=product(fs.slice(2));
      steps.push(`令 t=x²，把四次式看成关于t的二次式，分解并代回得到 (${first})(${second})。`,`第一个括号用平方差公式：${first} = ${grouped(fs.slice(0,2))}。`,`第二个括号同样分解：${second} = ${grouped(fs.slice(2))}。`);
    } else if(p.slots===3) {
      const rest=product(fs.slice(1)), groups=[...parseAlgebra(rest)].reverse().map(([key,value])=>`(${formatAlgebra(new Map([[key,value]]))})(${fs[0]})`).join(" + ");steps.push(`先按共同括号分组，重写为 ${groups}。`,`提出整个公因式 (${fs[0]})，得到 (${fs[0]}) × (${rest})。`,`再分解剩余的二次式：${rest} = ${grouped(fs.slice(1))}；可展开核对首项、交叉项与常数项。`);
    } else {
      const parts=fs.map(f=>{const poly=parseAlgebra(f);return {lead:formatAlgebra(new Map([...poly].filter(([key])=>key.startsWith("1,")))),constant:formatAlgebra(new Map([...poly].filter(([key])=>key.startsWith("0,"))))};});
      const cross= formatAlgebra(parseAlgebra(`(${parts[0].lead})(${parts[1].constant})+(${parts[1].lead})(${parts[0].constant})`));
      steps.push(`用十字交叉寻找两个一次因式：首项乘积要与二次项相同，常数乘积要与末项相同。`,`首项选择 ${parts[0].lead} 与 ${parts[1].lead}，乘积为 ${formatAlgebra(algebraMultiply(parseAlgebra(parts[0].lead),parseAlgebra(parts[1].lead)))}。`,`常数选择 ${parts[0].constant} 与 ${parts[1].constant}，乘积为 ${formatAlgebra(algebraMultiply(parseAlgebra(parts[0].constant),parseAlgebra(parts[1].constant)))}。`,`核对交叉项：(${parts[0].lead})(${parts[1].constant}) + (${parts[1].lead})(${parts[0].constant}) = ${cross}，正好对应中间项。`,`组合成 ${grouped(fs)}，展开得到 ${product(fs)}，与原式一致。`);
    }
    steps.push(`完整结果：${grouped(fs)}${p.restrictions?`，且 ${p.restrictions.join("，")}`:""}。每个括号都是一次因式，不再保留二次式。`);
    return {factors:problem.factors,expression:factorExpression(problem.factors,problem.form)+(p.restrictions?`；${p.restrictions.join("，")}`:""),steps};
  }
  const [a, b, c, d] = problem.factors, basis = factorBasis(problem.form);
  return { factors: problem.factors, expression: factorExpression(problem.factors, problem.form),
    steps: [...(basis.outside ? [`先提出公因式 ${basis.outside}，再分解括号内的式子。`] : []),
      ...(problem.skill.startsWith("cross") ? [`首项系数相乘：${a} × ${c} = ${problem.a}`, `末项系数相乘：(${b}) × (${d}) = ${problem.c}`, `交叉相乘再相加：${a} × (${d}) + (${b}) × ${c} = ${problem.b}`, `对应中间项 ${coefficientTerm(problem.b, basis.middle)}`]
      : problem.skill === "difference_squares" ? ["平方差公式：A² − B² = (A + B)(A − B)", `取 A = ${coefficientTerm(a, basis.u)}，B = ${coefficientTerm(scalarTimes(b, scalarValue(b) < 0 ? -1 : 1), basis.v)}`]
      : [`完全平方公式：A² ${scalarValue(b) < 0 ? "−" : "+"} 2AB + B² = (A ${scalarValue(b) < 0 ? "−" : "+"} B)²`, `中间项必须等于 ${a} × (${b}) × 2 = ${problem.b}`])] };
}

// 各关保持十字交叉/公式题比例，入门关简化形式，后续逐步增加系数与形式难度。
export const factorQuestionKey = (p: FactorProblem) => polynomial(p.a, p.b, p.c, p.form);
// 默认兼容旧50题题组；新开局显式传入当前版本。
export function generateFactorRound(level: number, weakness: Partial<Record<FactorSkill, number>> = {}, random = Math.random, avoid: ReadonlySet<string> = new Set(), version = 9): FactorProblem[] {
  if (version >= 14 && level >= 4) return generateAdvancedRound(level, random, avoid, version >= 15 ? 25 : 40, version >= 15, version);
  const config = factorRoundConfig(version, level), total = config.total;
  const integer = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const sign = () => random() < .5 ? -1 : 1;
  const shuffle = <T,>(items: T[]) => { for (let i = items.length - 1; i > 0; i--) { const j = integer(0, i); [items[i], items[j]] = [items[j], items[i]]; } return items; };
  const crossCount = integer(config.crossMin, config.crossMax), squareCount = integer(level === 1 ? Math.max(1, total - crossCount - 5) : 1, total - crossCount - 1), nonmonicCount = Math.ceil(crossCount * config.nonmonic);
  const kinds: FactorForm["kind"][] = ["quadratic", "bivariate", "power", "mixed", "common"];
  // 先打散题型与形式的配对，生成后再打散题序，避免公式只落在某种形式。
  const forms = shuffle(kinds.flatMap((kind, i) => Array<FactorForm["kind"]>(config.formCounts[i]).fill(kind)));
  const fractionPositions = new Set(shuffle(Array.from({ length: total }, (_, i) => i)).slice(0, config.fractions));
  const pickSkill = (): FactorSkill => {
    const skills: FactorSkill[] = ["cross_positive", "cross_negative"], weights = skills.map(s => 1 + Math.min(10, weakness[s] ?? 0));
    return random() * (weights[0] + weights[1]) < weights[0] ? skills[0] : skills[1];
  };
  const monicCount = crossCount - nonmonicCount;
  // 入门小系数题池里，同号/异号各有20个不同交叉式，先规划数量避免薄弱加权耗尽某一类。
  const positiveCount = Math.max(monicCount - 20, Math.min(20, Math.round(monicCount * (1 + Math.min(10, weakness.cross_positive ?? 0)) / (2 + Math.min(10, weakness.cross_positive ?? 0) + Math.min(10, weakness.cross_negative ?? 0)))));
  const monicSkills = level === 1 ? [...Array<FactorSkill>(positiveCount).fill("cross_positive"), ...Array<FactorSkill>(monicCount - positiveCount).fill("cross_negative")] : Array.from({ length: monicCount }, pickSkill);
  const skills: FactorSkill[] = shuffle([...Array<FactorSkill>(nonmonicCount).fill("cross_nonmonic"), ...monicSkills,
    ...Array.from({ length: squareCount }, (_, i): FactorSkill => i % 2 ? "square_sum" : "square_diff"), ...Array<FactorSkill>(total - crossCount - squareCount).fill("difference_squares")]);
  const problems: FactorProblem[] = [], seen = new Set<string>();
  let positionAttempts = 0;
  for (let attempt = 0; problems.length < total && attempt < 40000; attempt++) {
    positionAttempts++;
    const position = problems.length, skill = skills[position], kind = forms[position], fraction = fractionPositions.has(position);
    const form: FactorForm = { kind, power: kind === "power" ? integer(2, level >= 3 ? 3 : 2) : kind === "mixed" ? 2 : 1,
      secondVariable: kind === "bivariate" || kind === "mixed" || kind === "common" && random() < .5,
      commonCoefficient: kind === "common" ? integer(2, level >= 4 ? 6 : 4) : 1, commonX: kind === "common" ? integer(1, level >= 4 ? 3 : 2) : 0, commonY: 0 };
    let a = 1, c = 1, b = integer(1, config.maxConstant), d = integer(1, config.maxConstant);
    if (skill === "cross_nonmonic") { a = integer(2, config.maxLeading); c = integer(1, config.maxLeading - 1); b *= sign(); d *= sign(); }
    else if (skill === "cross_positive") { const s = sign(); b *= s; d *= s; }
    else if (skill === "cross_negative") { b *= sign(); d *= b < 0 ? 1 : -1; }
    else { a = level === 1 ? 1 : integer(1, config.maxLeading - 1); c = a; b *= skill === "square_diff" ? -1 : 1; d = skill === "difference_squares" ? -b : b; }
    if (gcd(a, b) !== 1 || gcd(c, d) !== 1) continue;
    if (!form.secondVariable && form.power > 1) {
      const reducible = (n: number, k: number) => form.power === 2 ? k < 0 && Number.isInteger(Math.sqrt(-n * k)) : Number.isInteger(Math.cbrt(n)) && Number.isInteger(Math.cbrt(Math.abs(k)));
      if (reducible(a, b) || reducible(c, d)) continue;
    }
    const denominator = fraction ? config.denominators[integer(0, config.denominators.length - 1)] : 1;
    const secondDenominator = fraction && (skill.startsWith("square") || skill === "difference_squares") ? denominator : fraction && level >= 4 ? config.denominators[integer(0, config.denominators.length - 1)] : 1;
    const factors: Factors = [scalarTimes(a, `1/${denominator}`), scalarTimes(b, `1/${denominator}`), scalarTimes(c, `1/${secondDenominator}`), scalarTimes(d, `1/${secondDenominator}`)];
    const [A, B, C] = expandFactors(factors);
    if (skill.startsWith("cross") && (scalarEqual(B, 0) || scalarEqual(factors[0], factors[2]) && scalarEqual(factors[1], factors[3]))) continue;
    if (skill === "cross_nonmonic" && scalarEqual(A, 1)) continue;
    if (fraction && ![A, B, C].some(v => String(v).includes("/"))) continue;
    const key = polynomial(A, B, C, form); if (seen.has(key)) continue;
    // 入门关题池有限：先尝试新题，确实不足时允许个别旧题，仍保证关卡难度与覆盖率。
    if (avoid.has(key) && positionAttempts < 100) continue;
    positionAttempts = 0;
    seen.add(key); problems.push({ id: `q${position + 1}`, a: A, b: B, c: C, skill, factors, form });
  }
  if (problems.length !== total) throw new Error("题目生成失败，请重新开始");
  return shuffle(problems).map((p, i) => ({ ...p, id: `q${i + 1}` }));
}
