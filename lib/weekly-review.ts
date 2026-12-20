import { usesDailyEbbinghaus } from "./daily-review-policy";
import type { Tx } from "./db";
import { addDays, dayStart, dayEnd } from "./time";
import { taskPhaseDictation } from "./task-dictation";

import { WEEKLY_WORD_SIX_PLUS_ONE_START } from "./weekly-word-policy";
import { WEEKLY_REVIEW_WORDS, isWeeklyReview, isIndependentWeeklyReview, usesWeeklyOnlyReview } from "./weekly-review-policy";
export { isWeeklyReview, WEEKLY_REVIEW_RULE } from "./weekly-review-policy";

export async function weeklyReviewCandidates(tx: Tx, childId: string, bookCodes: string[], key: string, today: string) {
  if (key >= WEEKLY_WORD_SIX_PLUS_ONE_START) {
    const postponed = await tx.wordReviewQueue.findMany({ where: { childId, eligibleAt: { gt: dayEnd(today) } }, select: { wordId: true } });
    // 按艾宾浩斯到期时间优先选取；不足时补充最近将到期的已学词，领取后固定清单。
    const progress = await tx.wordProgress.findMany({ where: { childId, reviewPaused: false,
      wordId: { notIn: postponed.map(w => w.wordId) }, word: { removals: { none: { childId } }, status: "active", bookCode: { in: bookCodes } } },
      orderBy: [{ nextReviewAt: "asc" }, { extraReviews: "desc" }, { word: { entryOrder: "asc" } }],
      take: WEEKLY_REVIEW_WORDS, select: { wordId: true, nextReviewAt: true } });
    // The +1 is a separate practice session. Never import daily pass marks.
    if (isIndependentWeeklyReview({ kind: "review", slot: 6, weekKey: key })) return progress.map(p => ({ wordId: p.wordId, source: "weekly_extra", completedAt: null }));
    if (usesWeeklyOnlyReview(key)) {
      const allProgress = await tx.wordProgress.findMany({ where: { childId, reviewPaused: false, wordId: { notIn: postponed.map(w => w.wordId) }, word: { removals: { none: { childId } }, status: "active", bookCode: { in: bookCodes } } }, select: { wordId: true } });
      const active = new Set(allProgress.map(p => p.wordId));
      const through = today < addDays(key, 6) ? today : addDays(key, 6);
      const records = await tx.dailyWordReview.findMany({ where: { childId, dateKey: { gte: key, lte: through } }, orderBy: [{ dateKey: "desc" }, { completedAt: "desc" }, { wordId: "asc" }] });
      const latest = new Map<string, typeof records[number]>();
      for (const row of records) if (!latest.has(row.wordId) && (!usesDailyEbbinghaus(today) || row.completedAt)) latest.set(row.wordId, row);
      // A new day's unattempted admission must not erase an earlier real pass.
      // An actual subsequent failure remains uncredited until a later complete pass.
      const failures = usesDailyEbbinghaus(today) && latest.size ? await tx.reviewLog.findMany({ where: { childId, wordId: { in: [...latest.keys()] }, outcome: { in: ["forgotten", "dictation_forgotten"] } }, select: { wordId: true, createdAt: true } }) : [];
      const credited = [...latest.values()].filter(r => r.completedAt && active.has(r.wordId) && !failures.some(f => f.wordId === r.wordId && f.createdAt > r.completedAt!)).slice(0, WEEKLY_REVIEW_WORDS).map(r => ({ wordId: r.wordId, source: "completed_this_week", completedAt: r.completedAt! }));
      const creditedIds = new Set(credited.map(r => r.wordId));
      return [...credited, ...progress.filter(p => !creditedIds.has(p.wordId) && (!usesDailyEbbinghaus(today) || p.nextReviewAt <= dayEnd(today))).slice(0, WEEKLY_REVIEW_WORDS - credited.length).map(p => ({ wordId: p.wordId, source: "due", completedAt: null }))];
    }
    return progress.map(p => ({ wordId: p.wordId, source: "due", completedAt: null }));
  }
  const logs = await tx.reviewLog.findMany({ where: { childId, taskId: { not: null }, outcome: { in: ["remembered", "previous_dictation", "review_dictation"] }, OR: [
    { learningAt: { gte: dayStart(addDays(key, -7)), lt: dayStart(key) } },
    { learningAt: null, createdAt: { gte: dayStart(addDays(key, -7)), lt: dayStart(key) } }
  ] }, select: { wordId: true, taskId: true } });
  const previousIds = new Set(logs.map(l => l.wordId));
  // 卡片已提交的上一周新词同样纳入；提交日期以学习时间为准。
  const studied = await tx.learningTask.findMany({ where: { childId, kind: "new", OR: [
    { learningStudiedAt: { gte: dayStart(addDays(key, -7)), lt: dayStart(key) } },
    { learningStudiedAt: null, studiedAt: { gte: dayStart(addDays(key, -7)), lt: dayStart(key) } }
  ] }, select: { words: { where: { kind: "new" }, select: { wordId: true } } } });
  for (const task of studied) for (const w of task.words) previousIds.add(w.wordId);
  const [waiting, claimed] = await Promise.all([
    tx.wordReviewQueue.findMany({ where: { childId, eligibleAt: { lte: dayEnd(today) } }, select: { wordId: true } }),
    tx.learningTask.findMany({ where: { childId, status: "claimed" }, include: { words: true } })
  ]);
  const pendingIds = new Set(waiting.map(w => w.wordId));
  for (const task of claimed) {
    const state = taskPhaseDictation(task.dictation, task.words, "review");
    for (const wordId of state.queue.slice(state.index)) pendingIds.add(wordId);
  }
  const progress = await tx.wordProgress.findMany({ where: { childId, reviewPaused: false, word: { removals: { none: { childId } }, status: "active", bookCode: { in: bookCodes } }, OR: [{ wordId: { in: [...new Set([...previousIds, ...pendingIds])] } }, { nextReviewAt: { lte: dayEnd(today) } }] }, orderBy: { word: { entryOrder: "asc" } }, select: { wordId: true } });
  return progress.map(p => ({ wordId: p.wordId, source: previousIds.has(p.wordId) ? "previous_week" : "due", completedAt: null }));
}

export async function prepareWeeklyReview(tx: Tx, task: { id: string; childId: string; weekKey: string; kind: string; slot: number; weeklyReviewPreparedAt: Date | null }, bookCodes: string[], today: string) {
  if (!isWeeklyReview(task) || task.weeklyReviewPreparedAt) return;
  const candidates = await weeklyReviewCandidates(tx, task.childId, bookCodes, task.weekKey, today);
  const current = await tx.learningTask.findUniqueOrThrow({ where: { id: task.id }, include: { words: true } });
  const state = taskPhaseDictation(current.dictation, current.words, "review");
  const passed = new Set(state.queue.slice(0, state.index)), pending = new Set(state.queue.slice(state.index));
  const ids = new Map(candidates.map(c => [c.wordId, { source: c.source, completedAt: c.completedAt }]));
  for (const w of current.words) if (!usesWeeklyOnlyReview(task.weekKey) || ids.has(w.wordId) || ids.size < WEEKLY_REVIEW_WORDS) ids.set(w.wordId, ids.get(w.wordId) ?? { source: "due", completedAt: null });
  if (isIndependentWeeklyReview(task)) {
    if (current.words.length || state.index) throw new Error("独立周复习需要单独的未完成任务，不能沿用日常复习完成量");
    if (candidates.length) await tx.taskWord.createMany({ data: candidates.map(c => ({ taskId: task.id, wordId: c.wordId, kind: "review" })), skipDuplicates: true });
  }
  if (ids.size) await tx.weeklyReviewWord.createMany({ skipDuplicates: true, data: [...ids].map(([wordId, value]) => ({ taskId: task.id, childId: task.childId, wordId, source: value.source, completedAt: value.completedAt ?? (passed.has(wordId) && !pending.has(wordId) ? new Date() : null) })) });
  const credited = candidates.filter(c => c.completedAt);
  if (usesWeeklyOnlyReview(task.weekKey) && credited.length) {
    await tx.taskWord.createMany({ skipDuplicates: true, data: credited.map(c => ({ taskId: task.id, wordId: c.wordId, kind: "review", result: "remembered", reviewedAt: c.completedAt })) });
    const creditedIds = new Set(credited.map(c => c.wordId));
    const prefix = [...new Set([...state.queue.slice(0, state.index), ...creditedIds])];
    const review = { ...state, queue: [...prefix, ...state.queue.slice(state.index).filter(id => !creditedIds.has(id))], index: prefix.length, revision: state.revision + 1, lastCorrect: null };
    await tx.learningTask.update({ where: { id: task.id }, data: { dictation: { ...taskPhaseDictation(current.dictation, current.words, "new"), review } } });
  }
  await tx.learningTask.update({ where: { id: task.id }, data: { weeklyReviewPreparedAt: new Date() } });
}

export async function weeklyReviewProgress(tx: Tx, taskId: string, childId: string, bookCodes: string[]) {
  const items = await tx.weeklyReviewWord.findMany({ where: { taskId, word: { removals: { none: { childId } }, status: "active", bookCode: { in: bookCodes }, progress: { some: { childId, reviewPaused: false } } } } });
  return { total: items.length, completed: items.filter(i => i.completedAt).length, remaining: items.filter(i => !i.completedAt).length };
}

// Parent pauses/postponements may temporarily remove a pending word. Restore it
// when eligible again without borrowing daily completion or changing the fixed list.
export async function syncIndependentWeeklyReview(tx: Tx, task: { id: string; childId: string; kind: string; slot: number; weekKey: string }, bookCodes: string[], today: string) {
  if (!isIndependentWeeklyReview(task)) return;
  const [current, rows, postponed] = await Promise.all([
    tx.learningTask.findUniqueOrThrow({ where: { id: task.id }, include: { words: { orderBy: { id: "asc" } } } }),
    tx.weeklyReviewWord.findMany({ where: { taskId: task.id, source: "weekly_extra", completedAt: null, word: { removals: { none: { childId: task.childId } }, status: "active", bookCode: { in: bookCodes }, progress: { some: { childId: task.childId, reviewPaused: false } } } }, select: { wordId: true } }),
    tx.wordReviewQueue.findMany({ where: { childId: task.childId, eligibleAt: { gt: dayEnd(today) } }, select: { wordId: true } })
  ]);
  const deferred = new Set(postponed.map(w => w.wordId));
  const pending = rows.filter(w => !deferred.has(w.wordId)).map(w => w.wordId), allowed = new Set(pending);
  const state = taskPhaseDictation(current.dictation, current.words, "review");
  const passed = state.queue.slice(0, state.index), tail = state.queue.slice(state.index).filter(id => allowed.has(id));
  const queue = [...passed, ...tail, ...pending.filter(id => !tail.includes(id))];
  const remove = current.words.filter(w => !allowed.has(w.wordId) && !passed.includes(w.wordId) && w.result !== "remembered");
  const add = pending.filter(id => !current.words.some(w => w.wordId === id));
  if (!remove.length && !add.length && JSON.stringify(queue) === JSON.stringify(state.queue)) return;
  if (remove.length) await tx.taskWord.deleteMany({ where: { taskId: task.id, wordId: { in: remove.map(w => w.wordId) } } });
  if (add.length) await tx.taskWord.createMany({ data: add.map(wordId => ({ taskId: task.id, wordId, kind: "review" })), skipDuplicates: true });
  const saved = current.dictation as import("./task-dictation").TaskDictationState | null;
  await tx.learningTask.update({ where: { id: task.id }, data: { dictation: { ...saved, ...taskPhaseDictation(saved, current.words, "new"), review: { ...state, queue, revision: state.revision + 1, lastCorrect: null }, reviewExcluded: (saved?.reviewExcluded ?? []).filter(id => !allowed.has(id)) } } });
}
