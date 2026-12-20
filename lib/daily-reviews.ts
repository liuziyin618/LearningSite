import { usesDailyEbbinghaus } from "./daily-review-policy";
import { planEbbinghausDailyReviews } from "./ebbinghaus-daily-reviews";
import { syncReviewCalendar } from "./review-calendar";
import { learningNow } from "./learning-clock";
import type { Tx } from "./db";
import { dateKey, dayStart, dayEnd, weekKey } from "./time";
import { isWeeklyReview, usesWeeklyOnlyReview } from "./weekly-review-policy";
import { taskPhaseDictation, type TaskDictationState } from "./task-dictation";
import { isSupplementalReview, MIN_HISTORY_WORDS, selectSupplementalReviews } from "./history-review-policy";
import { previousNewWordIds } from "./previous-new-words";

export const DAILY_REVIEW_LIMIT = 200;

// 每个孩子每天持久保存已安排的不同历史词；完成后也不释放额度。
// 复习日期保持原值，未选中的逾期词次日继续参与排序，不伪造复习结果。
export async function planDailyReviews(tx: Tx, childId: string, bookCodes: string[], today?: string) {
  const learner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
  today ??= dateKey(learningNow(learner));
  await syncReviewCalendar(tx, childId, learner, today);
  if (usesDailyEbbinghaus(today)) return planEbbinghausDailyReviews(tx, childId, bookCodes, today, learner);
  if (usesWeeklyOnlyReview(weekKey(dayStart(today)))) {
    const [tasks, progress] = await Promise.all([
      tx.learningTask.findMany({ where: { childId, kind: "review", status: "claimed" }, include: { weeklyReviewWords: true, words: true } }),
      tx.wordProgress.findMany({ where: { childId, reviewPaused: false, word: { removals: { none: { childId } }, status: "active", bookCode: { in: bookCodes } } }, select: { wordId: true, nextReviewAt: true } })
    ]);
    const active = new Set(progress.map(p => p.wordId));
    const all = new Set(tasks.flatMap(t => isWeeklyReview(t) ? t.weeklyReviewWords.map(w => w.wordId) : t.words.map(w => w.wordId)).filter(id => active.has(id)));
    const pending = new Set(tasks.flatMap(t => isWeeklyReview(t) ? t.weeklyReviewWords.filter(w => !w.completedAt).map(w => w.wordId) : taskPhaseDictation(t.dictation, t.words, "review").queue.slice(taskPhaseDictation(t.dictation, t.words, "review").index)).filter(id => active.has(id)));
    if (pending.size && !learner.learningPausedAt) await tx.dailyWordReview.createMany({ data: [...pending].map(wordId => ({ childId, dateKey: today!, wordId })), skipDuplicates: true });
    return { allowed: all, dueIds: progress.filter(p => pending.has(p.wordId) && p.nextReviewAt <= dayEnd(today!)).map(p => p.wordId), readyIds: [...pending], previousIds: [], excludedPendingIds: [],
      summary: { limit: 30, scheduled: all.size, completed: all.size - pending.size, remaining: pending.size, due: pending.size, deferred: 0 } };
  }
  const start = dayStart(today);
  const [progress, claimed, todayLogs, yesterdayIds, waiting, weeklyItems] = await Promise.all([
    tx.wordProgress.findMany({ where: { childId, reviewPaused: false, word: { removals: { none: { childId } }, status: "active", bookCode: { in: bookCodes } } },
      orderBy: [{ nextReviewAt: "asc" }, { extraReviews: "desc" }, { needsPractice: "desc" }, { forgottenCount: "desc" }, { word: { entryOrder: "asc" } }], select: { wordId: true, nextReviewAt: true } }),
    tx.learningTask.findMany({ where: { childId, status: "claimed" }, include: { words: { orderBy: { id: "asc" } } } }),
    tx.reviewLog.findMany({ where: { childId, taskId: { not: null }, OR: [{ learningAt: { gte: start, lte: dayEnd(today) } }, { learningAt: null, createdAt: { gte: start, lte: dayEnd(today) } }], outcome: { in: ["remembered", "forgotten", "previous_dictation", "review_dictation"] } }, select: { wordId: true, taskId: true, outcome: true, createdAt: true } }),
    previousNewWordIds(tx, childId, today),
    tx.wordReviewQueue.findMany({ where: { childId }, select: { wordId: true, eligibleAt: true } }),
    tx.weeklyReviewWord.findMany({ where: { childId, completedAt: null, task: { status: "claimed" } }, select: { wordId: true } })
  ]);
  // 上线当天兼容已完成的旧历史复习，新词正常学习与新词巩固不占额度。
  if (todayLogs.length && !learner.learningPausedAt) {
    const tasks = await tx.learningTask.findMany({ where: { childId, id: { in: [...new Set(todayLogs.map(l => l.taskId!))] } }, include: { words: true } });
    const byId = new Map(tasks.map(t => [t.id, t]));
    const historical = todayLogs.filter(log => {
      const task = byId.get(log.taskId!);
      return task?.words.some(w => w.wordId === log.wordId && w.kind !== "new") || (task?.dictation as TaskDictationState | null)?.review?.queue.includes(log.wordId);
    });
    const entries = new Map<string, Date | null>();
    for (const log of historical) entries.set(log.wordId, log.outcome === "forgotten" ? entries.get(log.wordId) ?? null : log.createdAt);
    if (entries.size) await tx.dailyWordReview.createMany({ data: [...entries].map(([wordId, completedAt]) => ({ childId, dateKey: today, wordId, completedAt })), skipDuplicates: true });
  }
  let admissions = await tx.dailyWordReview.findMany({ where: { childId, dateKey: today } });
  const admitted = new Set(admissions.map(a => a.wordId));
  const completed = new Set(admissions.filter(a => a.completedAt).map(a => a.wordId));
  const active = new Set(progress.map(p => p.wordId));
  const pending = new Set(claimed.flatMap(t => {
    const state = taskPhaseDictation(t.dictation, t.words, "review");
    return state.queue.slice(state.index);
  }).filter(wordId => active.has(wordId)));
  const regularPending = new Set(claimed.flatMap(t => {
    const state = taskPhaseDictation(t.dictation, t.words, "review");
    return state.queue.slice(state.index).filter(wordId => !isSupplementalReview(t.words.find(w => w.wordId === wordId)?.kind ?? ""));
  }));
  const postponed = new Set(waiting.filter(w => w.eligibleAt > dayEnd(today)).map(w => w.wordId));
  const previous = yesterdayIds.filter(wordId => active.has(wordId) && !completed.has(wordId) && !postponed.has(wordId));
  const previousSet = new Set(previous);
  const weeklyIds = new Set(weeklyItems.map(w => w.wordId).filter(wordId => active.has(wordId) && !postponed.has(wordId)));
  const waitingIds = new Set(waiting.filter(w => w.eligibleAt <= dayEnd(today)).map(w => w.wordId));
  const candidates = progress.filter(p => p.nextReviewAt <= dayEnd(today) || pending.has(p.wordId) || previousSet.has(p.wordId) || weeklyIds.has(p.wordId) || waitingIds.has(p.wordId));
  const fresh = candidates.filter(p => !admitted.has(p.wordId)).slice(0, Math.max(0, DAILY_REVIEW_LIMIT - admissions.length));
  if (fresh.length && !learner.learningPausedAt) {
    await tx.dailyWordReview.createMany({ data: fresh.map(p => ({ childId, dateKey: today, wordId: p.wordId })), skipDuplicates: true });
    admissions = await tx.dailyWordReview.findMany({ where: { childId, dateKey: today } });
    for (const a of admissions) admitted.add(a.wordId);
  }
  // 尚未领取的正常昨日回顾仍由新卡片带入；超额词与已领取未完成词跨日保留。
  const carry = progress.filter(p => p.nextReviewAt > dayEnd(today) && (regularPending.has(p.wordId) || (previousSet.has(p.wordId) && !admitted.has(p.wordId))) && !waitingIds.has(p.wordId));
  if (carry.length && !learner.learningPausedAt) await tx.wordReviewQueue.createMany({ data: carry.map(p => ({ childId, wordId: p.wordId, eligibleAt: dayStart(today) })), skipDuplicates: true });
  for (const p of carry) waitingIds.add(p.wordId);
  return {
    allowed: admitted,
    dueIds: progress.filter(p => p.nextReviewAt <= dayEnd(today) && admitted.has(p.wordId)).map(p => p.wordId),
    readyIds: candidates.filter(p => admitted.has(p.wordId) && (p.nextReviewAt <= dayEnd(today) || weeklyIds.has(p.wordId) || waitingIds.has(p.wordId))).map(p => p.wordId),
    previousIds: previous.filter(wordId => admitted.has(wordId)),
    excludedPendingIds: [...pending].filter(wordId => !admitted.has(wordId)),
    summary: { limit: DAILY_REVIEW_LIMIT, scheduled: admissions.length, completed: admissions.filter(a => a.completedAt && !pending.has(a.wordId)).length,
      due: candidates.filter(p => admitted.has(p.wordId) && (p.nextReviewAt <= dayEnd(today) || weeklyIds.has(p.wordId) || waitingIds.has(p.wordId))).length,
      remaining: admissions.filter(a => (!a.completedAt || pending.has(a.wordId)) && candidates.some(p => p.wordId === a.wordId)).length,
      deferred: candidates.filter(p => !admitted.has(p.wordId)).length }
  };
}

// 仅在领取新词卡时补足，已开始的任务不因刷新追加或换词。
export async function fillTaskHistory(tx: Tx, childId: string, taskId: string, bookCodes: string[]) {
  const learner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
  if (learner.learningPausedAt) return;
  const task = await tx.learningTask.findUniqueOrThrow({ where: { id: taskId }, include: { words: true } });
  if (usesWeeklyOnlyReview(task.weekKey)) return;
  if (task.childId !== childId || task.kind !== "new" || task.status !== "claimed") return;
  const needed = MIN_HISTORY_WORDS - task.words.filter(w => w.kind !== "new").length;
  if (needed <= 0) return;
  const today = dateKey(learningNow(learner)), start = dayStart(today), end = dayEnd(today);
  // 先预留所有正常到期/昨日/跨日排队词的额度，补充词不挤占它们。
  const plan = await planDailyReviews(tx, childId, bookCodes, today);
  const capacity = Math.min(needed, DAILY_REVIEW_LIMIT - plan.summary.scheduled);
  if (capacity <= 0) return;
  const [progress, postponed, assessments] = await Promise.all([
    tx.wordProgress.findMany({ where: { childId, reviewPaused: false,
      firstLearnedAt: { lt: new Date(start.getTime() + learner.learningOffsetMs) },
      word: { removals: { none: { childId } }, status: "active", bookCode: { in: bookCodes } } }, include: { word: { select: { entryOrder: true } } } }),
    tx.wordReviewQueue.findMany({ where: { childId, eligibleAt: { gt: end } }, select: { wordId: true } }),
    tx.assessment.findMany({ where: { childId, kind: { in: ["word_spelling", "word_self_test"] }, status: "completed" }, orderBy: { createdAt: "desc" }, select: { answers: true } })
  ]);
  const excluded = new Set([...plan.allowed, ...task.words.map(w => w.wordId), ...postponed.map(w => w.wordId)]);
  const quiz = new Map<string, { attempts: number; correct: number }>();
  for (const assessment of assessments) for (const answer of (assessment.answers ?? []) as { wordId: string; correct: boolean }[]) {
    const score = quiz.get(answer.wordId) ?? { attempts: 0, correct: 0 };
    if (score.attempts < 10) { score.attempts++; score.correct += Number(answer.correct); quiz.set(answer.wordId, score); }
  }
  const chosen = selectSupplementalReviews(progress.filter(p => !excluded.has(p.wordId)).map(p => ({ ...p,
    entryOrder: p.word.entryOrder,
    lastPracticedAt: new Date(Math.max(p.firstLearnedAt.getTime(), p.lastReviewedAt?.getTime() ?? 0, p.lastDictationAt?.getTime() ?? 0)),
    quizAttempts: quiz.get(p.wordId)?.attempts ?? 0, quizCorrect: quiz.get(p.wordId)?.correct ?? 0
  })), capacity, end);
  if (!chosen.length) return;
  await tx.dailyWordReview.createMany({ data: chosen.map(w => ({ childId, dateKey: today, wordId: w.wordId })), skipDuplicates: true });
  for (const word of chosen) await tx.taskWord.create({ data: { taskId, ...word } });
}
