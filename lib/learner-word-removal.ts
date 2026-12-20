import type { Tx } from "./db";
import { UserError } from "./errors";
import { booksFor } from "./word-books";
import { taskPhaseDictation, type TaskDictationQueue, type TaskDictationState } from "./task-dictation";

export function removeWordFromQueue(state: TaskDictationQueue, wordId: string): TaskDictationQueue {
  return { queue: state.queue.filter(id => id !== wordId), index: state.queue.slice(0, state.index).filter(id => id !== wordId).length, revision: state.revision + 1, lastCorrect: null };
}

export async function assertWordNotRemoved(tx: Tx, childId: string, wordId: string) {
  if (await tx.learnerWordRemoval.findUnique({ where: { childId_wordId: { childId, wordId } } })) throw new UserError("这个词已从当前学习者的词库删除，请刷新页面", 409);
}

// Call only after resolving the authenticated actor's own/authorized child.
// This transaction never changes shared Word content, completed tasks or rewards.
export async function removeLearnerWord(tx: Tx, childId: string, actorId: string, wordId: string) {
  const learner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
  const word = await tx.word.findFirst({ where: { id: wordId, bookCode: { in: booksFor(learner) } } });
  if (!word) throw new UserError("只能删除当前学习者词库中的单词", 403);
  const existing = await tx.learnerWordRemoval.findUnique({ where: { childId_wordId: { childId, wordId } } });
  if (existing) return { message: "该词已删除，不再安排学习和复习" };
  await tx.learnerWordRemoval.createMany({ data: [{ childId, wordId, removedById: actorId }], skipDuplicates: true });
  // Preserve progress as history. Exclusion is durable even if another entry point
  // changes reviewPaused, the shared word or the next review date later.
  await tx.wordReviewQueue.deleteMany({ where: { childId, wordId } });
  await tx.dailyWordReview.deleteMany({ where: { childId, wordId, completedAt: null } });
  const tasks = await tx.learningTask.findMany({ where: { childId, status: { in: ["available", "claimed"] }, words: { some: { wordId } } }, include: { words: { orderBy: { id: "asc" } } } });
  for (const task of tasks) {
    if (task.status === "claimed") {
      const saved = task.dictation as TaskDictationState | null;
      const reviewStrengthened = { ...saved?.reviewStrengthened };
      delete reviewStrengthened[wordId];
      await tx.learningTask.update({ where: { id: task.id }, data: { dictation: {
        ...saved, ...removeWordFromQueue(taskPhaseDictation(saved, task.words, "new"), wordId),
        review: removeWordFromQueue(taskPhaseDictation(saved, task.words, "review"), wordId),
        reviewStrengthened, reviewExcluded: [...new Set([...(saved?.reviewExcluded ?? []), wordId])]
      } } });
    }
    await tx.taskWord.deleteMany({ where: { taskId: task.id, wordId } });
  }
  await tx.weeklyReviewWord.deleteMany({ where: { childId, wordId, completedAt: null, task: { status: { in: ["available", "claimed"] } } } });
  // An in-progress test's fixed questions and reward thresholds must not silently
  // change. Cancel it; a new test samples the remaining vocabulary normally.
  const tests = await tx.assessment.findMany({ where: { childId, status: "pending", kind: { in: ["word", "word_spelling", "word_self_test"] } } });
  const affected = tests.filter(test => (test.itemIds as string[]).includes(wordId));
  if (affected.length) await tx.assessment.updateMany({ where: { id: { in: affected.map(test => test.id) } }, data: { status: "cancelled" } });
  return { message: `已删除 ${word.term}，后续学习和复习已取消${affected.length ? "；相关未完成测验已取消，可重新发起" : ""}` };
}
