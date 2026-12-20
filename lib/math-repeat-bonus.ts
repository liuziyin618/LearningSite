export const repeatBonusRule = (topic: "factor" | "fraction") => `math_${topic}_repeat_time_bonus`;
export const REPEAT_BONUS_RULES = (["factor", "fraction"] as const).map(topic => ({
  code: repeatBonusRule(topic), name: `${topic === "factor" ? "因式分解" : "分式化简"}再次满分提速加奖`,
  rewardSeconds: 60,
  description: "通关后再次在该关限时内满分且快于上一次满分，在当前奖励上另加 floor(提速毫秒×关数÷10000) 份奖励；默认每份1分钟，不足一份舍去；每次提速均可获得，开局保存系数和启用快照。"
}));

// 先乘关数再向下取整，保留服务端毫秒精度，不提前舍去不足1秒的提速。
export function repeatTimeBonus(improvementMs: number | null, stage: number, rates: Record<string, number>, code: string, eligible: boolean) {
  const rateSeconds = rates[`${code}:active`] === 1 ? Math.max(0, rates[code] ?? 0) : 0;
  const units = eligible && improvementMs !== null && Number.isFinite(improvementMs) && improvementMs > 0 && Number.isInteger(stage) && stage >= 1 && stage <= 5
    ? Math.floor(improvementMs * stage / 10000) : 0;
  return { bonusUnits: units, bonusRateSeconds: rateSeconds, bonusSeconds: units * rateSeconds };
}
