import type { Prisma } from "@prisma/client";
import type { Tx } from "./db";
import { UserError } from "./errors";
import { taskPhaseComplete } from "./task-dictation";
import { WEEKLY_REVIEW_RULE, isWeeklyReview } from "./weekly-review-policy";

const correctionAction = "weekly_review_linked";

// Normal submissions accept taskId alone; reviewers cannot replace this metadata.
export async function linkedDailyReview(tx: Tx, submission: { id: string; childId: string; ruleCode: string; payload: Prisma.JsonValue }) {
  const payload = submission.payload as Record<string, unknown>;
  if (!payload.sourceDailyTaskId) return null;
  if (submission.ruleCode !== WEEKLY_REVIEW_RULE || typeof payload.sourceDailyTaskId !== "string") throw new UserError("复习奖励关联无效");
  const [source, weekly, audit] = await Promise.all([
    tx.learningTask.findUnique({ where: { id: payload.sourceDailyTaskId }, include: { words: true } }),
    tx.learningTask.findUnique({ where: { id: String(payload.taskId) } }),
    tx.submissionAudit.findFirst({ where: { submissionId: submission.id, action: correctionAction } })
  ]);
  const before = audit?.before as Record<string, unknown> | null;
  const original = before?.payload as Record<string, unknown> | undefined;
  if (!source || !weekly || !audit || original?.taskId !== source.id || source.childId !== submission.childId || weekly.childId !== submission.childId
    || source.weekKey !== weekly.weekKey || source.kind !== "review" || isWeeklyReview(source) || !isWeeklyReview(weekly)
    || source.status !== "pending" || source.submissionId !== null || weekly.submissionId !== submission.id
    || !source.words.length || source.words.some(w => w.kind === "new" || w.result !== "remembered")
    || !taskPhaseComplete(source.dictation, source.words, "review") || !taskPhaseComplete(source.dictation, source.words, "new")) {
    throw new UserError("原每日复习记录与周奖励关联不一致，请联系管理员");
  }
  return source;
}
