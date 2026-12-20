import { fractionScore, fractionRewardBreakdown } from "./fraction-game";
import { repeatBonusRule, repeatTimeBonus } from "./math-repeat-bonus";

export type FractionTimingSnapshot = { previousRunId: string | null; previousElapsedMs: number | null };
type TimingRun = { id: string; stage: number | null; mode: string; status: string; cursor: number; correctCount: number;
  elapsedMs: number | null; startedAt: Date; finishedAt: Date | null };

export function fractionTimingState(runs: TimingRun[], stage: number): FractionTimingSnapshot {
  const last = runs.filter(run => run.stage === stage && run.mode === "challenge" && run.status === "completed" && run.cursor === 50 && run.correctCount === 50
    && run.finishedAt && run.elapsedMs !== null && run.elapsedMs >= 0 && run.elapsedMs <= 600000 && run.elapsedMs === run.finishedAt.getTime() - run.startedAt.getTime())
    .sort((a, b) => a.finishedAt!.getTime() - b.finishedAt!.getTime() || a.startedAt.getTime() - b.startedAt.getTime() || a.id.localeCompare(b.id)).at(-1);
  return { previousRunId: last?.id ?? null, previousElapsedMs: last?.elapsedMs ?? null };
}

export function fractionOutcome(total: number, correct: number, elapsedMs: number, mode: string, version: number, stage: number, rates: Record<string, number>, snapshot: FractionTimingSnapshot | null) {
  const score = fractionScore(total, correct, elapsedMs, mode, stage), original = fractionRewardBreakdown(score, rates);
  const repeat = version >= 2 && snapshot?.previousRunId != null && snapshot.previousElapsedMs != null;
  const improvementMs = repeat ? snapshot.previousElapsedMs! - elapsedMs : null;
  const improved = repeat && score.passed && improvementMs! > 0;
  const bonus = repeatTimeBonus(improvementMs, stage, rates, repeatBonusRule("fraction"), improved && original.baseSeconds > 0);
  return { score, reward: { ...original, improvementBonusSeconds: bonus.bonusSeconds, totalSeconds: original.totalSeconds + bonus.bonusSeconds },
    improvement: version >= 2 ? { repeat, previousRunId: snapshot?.previousRunId ?? null, previousElapsedMs: snapshot?.previousElapsedMs ?? null,
      improvementMs, improved, ...bonus, raisesTier: false, nextRewardSeconds: 0 } : null };
}
