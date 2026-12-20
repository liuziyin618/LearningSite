import type { Tx } from "./db";
import { taskPhaseDictation, type TaskDictationState } from "./task-dictation";
import { WEEKLY_ONLY_REVIEW_START } from "./weekly-review-policy";

// Release only unfinished automatic history requirements. Keep every task-word,
// answered prefix, log, progress value, new-word queue, and reward untouched.
export async function releaseAutomaticHistory(tx: Tx, childId: string, apply = true) {
  const tasks = await tx.learningTask.findMany({ where: { childId, kind: "new", status: "claimed", weekKey: { gte: WEEKLY_ONLY_REVIEW_START } }, include: { words: { orderBy: { id: "asc" } } } });
  const changes = [];
  for (const task of tasks) {
    const saved = task.dictation as TaskDictationState | null;
    const review = taskPhaseDictation(saved, task.words, "review");
    const excluded = [...new Set([...(saved?.reviewExcluded ?? []), ...task.words.filter(w => w.kind !== "new").map(w => w.wordId), ...review.queue.slice(review.index)])];
    const pending = review.queue.length - review.index;
    if (!pending && excluded.every(id => saved?.reviewExcluded?.includes(id))) continue;
    const next = { ...saved, ...taskPhaseDictation(saved, task.words, "new"), review: { ...review, queue: review.queue.slice(0, review.index), revision: review.revision + 1, lastCorrect: null }, reviewExcluded: excluded };
    if (apply) await tx.learningTask.update({ where: { id: task.id }, data: { dictation: next } });
    changes.push({ taskId: task.id, releasedWords: new Set(review.queue.slice(review.index)).size, preservedPassedRounds: review.index, before: task.dictation, after: next });
  }
  return changes;
}
