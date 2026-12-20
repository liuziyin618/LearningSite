import type { Tx } from "./db";
import { dayStart, dayEnd } from "./time";
import { isIndependentWeeklyReview } from "./weekly-review-policy";
import { taskPhaseDictation } from "./task-dictation";

// The real review date is the schedule: no minimum, quota, or future-word filler.
export async function planEbbinghausDailyReviews(tx: Tx, childId: string, bookCodes: string[], today: string, learner: { learningOffsetMs: number; learningPausedAt: Date | null }) {
  const start = dayStart(today), end = dayEnd(today), learnedBefore = new Date(start.getTime() + learner.learningOffsetMs);
  const [progress, admissions, claimed, waiting] = await Promise.all([
    tx.wordProgress.findMany({ where: { childId, reviewPaused: false, firstLearnedAt: { lt: learnedBefore }, word: { removals: { none: { childId } }, status: "active", bookCode: { in: bookCodes } } }, orderBy: [{ nextReviewAt: "asc" }, { extraReviews: "desc" }, { forgottenCount: "desc" }, { word: { entryOrder: "asc" } }] }),
    tx.dailyWordReview.findMany({ where: { childId, dateKey: today } }),
    tx.learningTask.findMany({ where: { childId, status: "claimed" }, include: { words: true } }),
    tx.wordReviewQueue.findMany({ where: { childId, eligibleAt: { gt: end } }, select: { wordId: true } })
  ]);
  const postponed = new Set(waiting.map(w => w.wordId));
  const eligible = progress.filter(w => !postponed.has(w.wordId));
  const oldPending = new Set<string>(), retryIds = new Set<string>();
  for (const task of claimed) {
    if (isIndependentWeeklyReview(task)) continue;
    const state = taskPhaseDictation(task.dictation, task.words, "review");
    for (const wordId of state.queue.slice(state.index)) {
      oldPending.add(wordId);
      // A wrong word's retry remains required even after its next date changes.
      if (task.claimedDate === today && (task.words.find(w => w.wordId === wordId)?.result === "forgotten" || state.queue.indexOf(wordId) < state.index || state.queue.filter(id => id === wordId).length > 1)) retryIds.add(wordId);
    }
  }
  const due = eligible.filter(w => w.nextReviewAt <= end);
  const completed = new Set(admissions.filter(a => a.completedAt).map(a => a.wordId));
  const required = eligible.filter(w => !completed.has(w.wordId) && (w.nextReviewAt <= end || retryIds.has(w.wordId)));
  if (!learner.learningPausedAt) {
    const admitted = new Set(admissions.map(a => a.wordId));
    const fresh = required.filter(w => !admitted.has(w.wordId));
    if (fresh.length) await tx.dailyWordReview.createMany({ data: fresh.map(w => ({ childId, dateKey: today, wordId: w.wordId })), skipDuplicates: true });
  }
  const readyIds = learner.learningPausedAt ? [] : required.map(w => w.wordId);
  const allowed = new Set([...completed, ...readyIds]);
  const dueIds = due.filter(w => allowed.has(w.wordId) && !completed.has(w.wordId)).map(w => w.wordId);
  const todayDue = due.filter(w => w.nextReviewAt >= start && !completed.has(w.wordId)).length;
  const overdue = due.filter(w => w.nextReviewAt < start && !completed.has(w.wordId)).length;
  return { allowed, dueIds, readyIds, previousIds: [] as string[], excludedPendingIds: [...oldPending].filter(id => !allowed.has(id)),
    summary: { mode: "ebbinghaus" as const, limit: allowed.size, scheduled: allowed.size, completed: completed.size, remaining: readyIds.length, due: dueIds.length, deferred: 0, todayDue, overdue } };
}
