import { FACTOR_STAGE_RULES, stageReward, stageEncouragement } from "./factor-game";
import { curriculumTopic, curriculumDuration, CURRICULUM_VERSION } from "./math-curriculum";
export const curriculumRuleCode = (code: string) => code.replace(/^math_factor_/, "math_curriculum_");
export const CURRICULUM_SPEED_RULE = "math_curriculum_perfect_speed";
export const CURRICULUM_RULES = [
  ...FACTOR_STAGE_RULES.map(r => ({ ...r, rewardSeconds: r.code === "math_factor_stage_4_perfect" ? 1800 : r.rewardSeconds, code: curriculumRuleCode(r.code), name: r.name.replace("因式分解", "数学专题"), description: r.description.replace("因式分解", "数学专题").replace("首次通关前使用本档；", "前四关通关后仅练习，第五关可重复挑战；") })),
  { code: CURRICULUM_SPEED_RULE, name: "数学专题满分提前完成", rewardSeconds: 60, description: "新增数学专题共用系数，只有规定时间内本轮全部题目首次答对100分，每完整提前1分钟额外奖励1分钟；未满分、练习、超时或退出不加奖。开局保存系数和开关。" }
];
export const isCurriculumReward = (code: string) => CURRICULUM_RULES.some(r => r.code === code);
export function curriculumScore(topicCode: string, total: number, correct: number, elapsed: number, mode: string, stage: number, rates: Record<string, number>, version = CURRICULUM_VERSION) {
  const topic = { ...curriculumTopic(topicCode), durationMs: curriculumDuration(version) }, points = correct * 100 / topic.total;
  const valid = mode === "challenge" && total === topic.total && Number.isInteger(correct) && correct >= 0 && correct <= total && Number.isInteger(stage) && stage >= 1 && stage <= 5 && Number.isFinite(elapsed) && elapsed >= 0 && elapsed <= topic.durationMs;
  const passed = valid && correct === total, eligible = valid && points >= 95;
  const rewardCode = eligible ? curriculumRuleCode(passed ? stageReward(stage) : stage >= 4 && points >= 97 ? stageReward(stage, false) : stageEncouragement(stage)) : null;
  const rate = (code: string) => rates[`${code}:active`] === 1 ? Math.max(0, rates[code] ?? 0) : 0;
  const baseSeconds = rewardCode ? rate(rewardCode) : 0, speedUnits = passed && baseSeconds > 0 ? Math.floor((topic.durationMs - elapsed) / 60000) : 0;
  const speedSeconds = speedUnits * rate(CURRICULUM_SPEED_RULE);
  return { total, correct, stage, points, percent: total ? Math.round(correct / total * 10000) / 100 : 0, passed, eligible, rewardCode, baseSeconds, speedSeconds, speedUnits, speedStepMs: 60000, totalSeconds: baseSeconds + speedSeconds, improvementBonusSeconds: 0, improvement: null, topicTitle: topic.title };
}
