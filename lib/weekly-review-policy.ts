import { usesDailyEbbinghaus } from "./daily-review-policy";
import { WEEKLY_WORD_SIX_PLUS_ONE_START } from "./weekly-word-policy";

export const WEEKLY_REVIEW_RULE = "en_word_weekly_review";
export const REVIEW_REWARD_CORRECTION_START = "2026-11-25";
export const INDEPENDENT_WEEKLY_REVIEW_START = "2026-11-23";
export const WEEKLY_REVIEW_DESCRIPTION = "6＋1中的独立周复习任务：单独领取并完成最多30个已学词的听写，任务奖励10分钟；日常到期复习不累计触发奖励，也不抵扣本任务。周一至周六完成并提交30个不同新词，另奖10分钟";
export function isIndependentWeeklyReview(task: { kind: string; slot: number; weekKey: string }) { return isWeeklyReview(task) && task.weekKey >= INDEPENDENT_WEEKLY_REVIEW_START; }
export function weeklyReviewRewardRate(submittedRate: unknown, configuredRate: number, today: string, independent = false) {
  if (typeof submittedRate === "number") return submittedRate;
  return independent || today < REVIEW_REWARD_CORRECTION_START ? configuredRate : 0;
}
export function isWeeklyReview(task: { kind: string; slot: number }) { return task.kind === "review" && task.slot === 6; }

export const WEEKLY_REVIEW_WORDS = 30;
export const WEEKLY_ONLY_REVIEW_START = "2026-11-09";
export function usesWeeklyOnlyReview(key: string) { return key >= WEEKLY_ONLY_REVIEW_START; }
export function isWeeklyOnlyNewTask(task: { kind: string; weekKey: string; claimedDate?: string | null; scheduledDate?: string }) { return task.kind === "new" && usesWeeklyOnlyReview(task.weekKey) && !usesDailyEbbinghaus(task.claimedDate ?? task.scheduledDate ?? task.weekKey); }
export function requiredLearningWords<T extends { kind: string }>(task: { kind: string; weekKey: string; claimedDate?: string | null; scheduledDate?: string; words: T[] }) {
  return isWeeklyOnlyNewTask(task) ? task.words.filter(w => w.kind === "new") : task.words;
}
export function isLimitedWeeklyReview(task: { kind: string; slot: number; weekKey: string }) {
  return isWeeklyReview(task) && task.weekKey >= WEEKLY_WORD_SIX_PLUS_ONE_START;
}
