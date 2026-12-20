import { FACTOR_REPEAT_ENCOURAGEMENT, FACTOR_REPEAT_INCREMENT, FACTOR_REPEAT_EXCELLENT, factorDuration, factorTotal, factorRewardBreakdown, factorScore, stageImprovementRule } from "./factor-game";
import { repeatBonusRule, repeatTimeBonus } from "./math-repeat-bonus";

export const factorUnlockTarget = (stage: number) => stage >= 1 && stage <= 4 ? [360000, 480000, 540000, 570000][stage - 1] : null;
export type FactorTimingSnapshot = { previousRunId: string | null; previousElapsedMs: number | null; stage5Boosts: number };
export type FactorTimingRun = { id: string; stage: number | null; mode: string; status: string; cursor: number; correctCount: number; elapsedMs: number | null; startedAt: Date; finishedAt: Date | null; rateSnapshot: unknown };

// 失败、练习、超时均不重置上一次满分基线。解锁取历史最佳，之后变慢不会重新锁关。
export function factorTimingState(runs: FactorTimingRun[], stage: number | null, asOf = new Date()) {
  const passed = runs.filter(r => r.stage === stage && !((r.rateSnapshot as Record<string, number>).factorProgressResetAt <= asOf.getTime()) && r.mode === "challenge" && r.status === "completed" && r.cursor === factorTotal((r.rateSnapshot as Record<string, number>).factorGameVersion ?? 1, stage ?? 1) && r.correctCount === r.cursor && r.finishedAt && r.elapsedMs !== null
    && r.elapsedMs === r.finishedAt.getTime() - r.startedAt.getTime() && r.elapsedMs >= 0 && r.elapsedMs <= factorDuration((r.rateSnapshot as Record<string, number>).factorGameVersion ?? 1, stage ?? 1))
    .sort((a, b) => a.finishedAt!.getTime() - b.finishedAt!.getTime() || a.startedAt.getTime() - b.startedAt.getTime() || a.id.localeCompare(b.id));
  let previous: FactorTimingRun | null = null, stage5Boosts = 0;
  for (const run of passed) {
    if (stage === 5 && previous && ((run.rateSnapshot as Record<string, number>).factorGameVersion ?? 1) >= 6 && previous.elapsedMs! - run.elapsedMs! > 10000) stage5Boosts++;
    previous = run;
  }
  return { previousRunId: previous?.id ?? null, previousElapsedMs: previous?.elapsedMs ?? null, stage5Boosts,
    bestMs: passed.length ? Math.min(...passed.map(r => r.elapsedMs!)) : null, passed: passed.length > 0, perfectCount: passed.length };
}

export function factorOutcome(total: number, correct: number, elapsedMs: number, mode: string, version: number, stage: number, rates: Record<string, number>, snapshot: FactorTimingSnapshot | null) {
  let score = factorScore(total, correct, elapsedMs, mode, version, stage);
  const repeat = version >= 6 && snapshot?.previousRunId != null && snapshot.previousElapsedMs != null;
  const improvementMs = repeat ? snapshot.previousElapsedMs! - elapsedMs : null;
  const improved = repeat && score.passed && improvementMs! > 0;
  const activeRate = (code: string) => rates[`${code}:active`] === 1 ? Math.max(0, rates[code] ?? 0) : 0;
  const repeatCode = stageImprovementRule(stage), baseRate = activeRate(repeatCode);
  const currentRewardSeconds = baseRate > 0 ? baseRate + (stage === 5 ? (snapshot?.stage5Boosts ?? 0) * activeRate(FACTOR_REPEAT_INCREMENT) : 0) : 0;
  const encouragementSeconds = stage === 5 ? activeRate(FACTOR_REPEAT_ENCOURAGEMENT) : 0;
  // v6轮次仍按原来的“仅满分”规则结算；v7才增加97分以上未满分的独立档。
  const excellent = repeat && version >= 7 && stage === 5 && score.eligible && score.points >= 97 && !score.passed;
  const excellentSeconds = stage === 5 && version >= 7 ? activeRate(FACTOR_REPEAT_EXCELLENT) : 0;
  const raisesTier = stage === 5 && improved && improvementMs! > 10000;
  if (repeat) score = { ...score, eligible: score.passed && (improved || stage === 5) || excellent, rewardCode: score.passed ? improved ? repeatCode : stage === 5 ? FACTOR_REPEAT_ENCOURAGEMENT : null : excellent ? FACTOR_REPEAT_EXCELLENT : null, speedUnits: 0 };
  const repeatSeconds = score.eligible ? improved ? currentRewardSeconds : excellent ? excellentSeconds : encouragementSeconds : 0;
  const bonus = repeatTimeBonus(improvementMs, stage, rates, repeatBonusRule("factor"), version >= 8 && improved && repeatSeconds > 0);
  const original = repeat ? { baseSeconds: repeatSeconds, speedSeconds: 0, totalSeconds: repeatSeconds, speedUnits: 0 } : factorRewardBreakdown(score, rates);
  const reward = { ...original, improvementBonusSeconds: bonus.bonusSeconds, totalSeconds: original.totalSeconds + bonus.bonusSeconds };
  return { score, reward, improvement: version >= 6 ? { repeat, previousRunId: snapshot?.previousRunId ?? null, previousElapsedMs: snapshot?.previousElapsedMs ?? null,
    improvementMs, improved, ...bonus, stage5Boosts: snapshot?.stage5Boosts ?? 0, raisesTier, currentRewardSeconds,
    nextRewardSeconds: currentRewardSeconds + (raisesTier && baseRate > 0 ? activeRate(FACTOR_REPEAT_INCREMENT) : 0), encouragementSeconds, excellentSeconds, unlockTargetMs: factorUnlockTarget(stage) } : null };
}
