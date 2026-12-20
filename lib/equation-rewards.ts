import { FACTOR_STAGE_RULES, FACTOR_SPEED_RULES, factorSpeedStep, factorRewardBreakdown, stageReward, stageEncouragement } from "./factor-game";
import { repeatTimeBonus } from "./math-repeat-bonus";
import { EQUATION_TOTAL, EQUATION_VERSION, equationDuration } from "./equation-game";

export const equationRuleCode = (code: string) => code.replace(/^math_factor_/, "math_equation_");
export const EQUATION_REPEAT_RULE = "math_equation_repeat_time_bonus";
export const EQUATION_RULES = [
  ...[...FACTOR_STAGE_RULES, ...FACTOR_SPEED_RULES].map(r => ({ ...r, rewardSeconds: r.code === "math_factor_stage_4_perfect" ? 1800 : r.rewardSeconds, code: equationRuleCode(r.code), name: r.name.replaceAll("因式分解", "方程与验根"), description: r.description.replaceAll("因式分解", "方程与验根") })),
  { code: EQUATION_REPEAT_RULE, name: "方程与验根再次满分提速加奖", rewardSeconds: 60, description: "第五关通关后再次10分钟内40题全部首次答对且快于上一有效满分，在原奖励上加 floor(提速毫秒×关数÷10000)份，每份默认1分钟；开局保存系数和历史基线。" }
];
export const isEquationReward = (code: string) => EQUATION_RULES.some(r => r.code === code);
export function equationScore(total: number, correct: number, elapsedMs: number, mode: string, stage: number, version = EQUATION_VERSION) {
  const durationMs = equationDuration(version);
  const points = correct * 100 / EQUATION_TOTAL, percent = total ? Math.round(correct / total * 10000) / 100 : 0;
  const timed = mode === "challenge" && Number.isInteger(stage) && stage >= 1 && stage <= 5 && total === EQUATION_TOTAL && Number.isInteger(correct) && correct >= 0 && correct <= total && Number.isFinite(elapsedMs) && elapsedMs >= 0 && elapsedMs <= durationMs;
  const passed = timed && correct === total, eligible = timed && points >= 95;
  const rewardCode = !eligible ? null : equationRuleCode(passed ? stageReward(stage) : stage >= 4 && points >= 97 ? stageReward(stage, false) : stageEncouragement(stage));
  const speedStepMs = factorSpeedStep(5, stage);
  return { total, correct, points, percent, stage, passed, eligible, rewardCode, durationMs, speedStepMs, speedUnits: passed ? Math.floor((durationMs - elapsedMs) / speedStepMs) : 0 };
}
export type EquationTimingSnapshot = { previousRunId: string | null; previousElapsedMs: number | null };
export function equationOutcome(total: number, correct: number, elapsedMs: number, mode: string, stage: number, rates: Record<string, number>, snapshot: EquationTimingSnapshot, version = EQUATION_VERSION) {
  const score = equationScore(total, correct, elapsedMs, mode, stage, version);
  const mapped = Object.fromEntries(Object.entries(rates).map(([key, value]) => [key.replace(/^math_equation_/, "math_factor_"), value]));
  const original = factorRewardBreakdown({ ...score, rewardCode: score.rewardCode?.replace(/^math_equation_/, "math_factor_") ?? null }, mapped);
  const repeat = stage === 5 && snapshot.previousRunId !== null && snapshot.previousElapsedMs !== null;
  const improvementMs = repeat ? snapshot.previousElapsedMs! - elapsedMs : null, improved = repeat && score.passed && improvementMs! > 0;
  const bonus = repeatTimeBonus(improvementMs, stage, rates, EQUATION_REPEAT_RULE, improved && original.baseSeconds > 0);
  return { score, reward: { ...original, improvementBonusSeconds: bonus.bonusSeconds, totalSeconds: original.totalSeconds + bonus.bonusSeconds }, improvement: {
    repeat, previousRunId: snapshot.previousRunId, previousElapsedMs: snapshot.previousElapsedMs, improvementMs, improved, ...bonus,
    raisesTier: false, nextRewardSeconds: 0
  } };
}
