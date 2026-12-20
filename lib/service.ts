import { oiAction, visibleOiPoints } from "./oi-actions";
import { removeLearnerWord, assertWordNotRemoved } from "./learner-word-removal";
import { usesDailyEbbinghaus } from "./daily-review-policy";
import { markWordStudyDay, syncReviewCalendar } from "./review-calendar";
import { spacedReviewDue } from "./review-spacing";
import { booksFor } from "./word-books";
import { Prisma, type Role } from "@prisma/client";
import { hash } from "bcryptjs";
import { z } from "zod";
import { db, transaction, type Tx } from "./db";
import { addDays, dateKey, dayEnd, dayStart, MAX_REVIEW_INTERVAL_DAYS, reviewDue, reviewInterval, strengthenedReviewDue, weekKey, weeklyRelease } from "./time";
import { examAwards } from "./rules";
import { newToken, tokenHash } from "./auth";
import { phonetics } from "./phonetics";
import { passwordSchema } from "./password";
import { poolAction } from "./vocabulary-pool";
import { matchesWordSpelling } from "./word-spelling";
import { learningNow, learningCalendarTime, resumeLearningClock } from "./learning-clock";
import { syncWeeklyWordGoalsTx, syncWeeklyWordGoals } from "./weekly-word-goals";
import { WORD_EARLY_BONUS_RULE } from "./weekly-word-early-bonus";
import { linkedDailyReview } from "./weekly-review-link";
import { pronunciationWriteFields } from "./pronunciation-write-guard";
import { assertDocumentPronunciationReady, canonicalDocumentTerm } from "@site/review";
import { WEEKLY_WORD_SIX_PLUS_ONE_START, weeklyNewTaskCount } from "./weekly-word-policy";
import { vocabularyTotals, codingUsageSeconds } from "./learning-totals";
import { syncWeeklyBonus, setWeeklyBonusAutoClaim } from "./weekly-bonus";
import { SELF_TEST_KIND, SELF_TEST_RULE, sampleSelfTestWords, selfTestScore } from "./self-test";
import { advanceTaskDictation, taskDictationState, taskPhaseDictation, taskPhaseComplete, type TaskDictationState } from "./task-dictation";
import { isLimitedWeeklyReview, isWeeklyOnlyNewTask, requiredLearningWords, usesWeeklyOnlyReview, weeklyReviewRewardRate, isIndependentWeeklyReview } from "./weekly-review-policy";
import { releaseAutomaticHistory } from "./weekly-only-review";
import { WEEKLY_REVIEW_RULE, isWeeklyReview, prepareWeeklyReview, syncIndependentWeeklyReview, weeklyReviewCandidates, weeklyReviewProgress } from "./weekly-review";
import { fillTaskHistory, planDailyReviews } from "./daily-reviews";
import { homeworkAction, homeworkSubmission, homeworkSnapshot, pauseHomework, type HomeworkData } from "./homework";
import { HOMEWORK_RULE } from "./homework-policy";
import { mathAction, mathSnapshot, eligibleFactorReward, type MathData } from "./math-learning";
import { isMathGameReward, mathRewardTitle } from "./math-rewards";
import { eligibleFractionReward } from "./fraction-learning";
import { isFractionReward } from "./fraction-game";
import { eligibleCurriculumReward } from "./curriculum-learning";
import { isCurriculumReward } from "./curriculum-rewards";
import { eligibleEquationReward } from "./equation-learning";
import { isEquationReward } from "./equation-rewards";
const eligibleMathReward = async (tx: Tx, runId: string, childId: string, code: string) => isCurriculumReward(code) ? eligibleCurriculumReward(tx, runId, childId, code) : isEquationReward(code) ? eligibleEquationReward(tx, runId, childId, code) : isFractionReward(code) ? eligibleFractionReward(tx, runId, childId, code) : eligibleFactorReward(tx, runId, childId, code);

export type Actor = { id: string; role: Role; name: string; selectedChildId?: string };
import { UserError } from "./errors";
export { UserError } from "./errors";
const input = z.object({ action: z.string(), data: z.unknown().optional() });
const id = z.string().min(1).max(100);
const reason = z.string().trim().min(1, "请填写原因").max(1000);
const minutes = z.number().int().min(1, "时长必须大于 0").max(10000);
const examPayload = z.object({ kind: z.enum(["zhongkao", "gaokao"]), score: z.number().int().min(0).max(150), examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), description: z.string().trim().min(1).max(300) });
function parent(actor: Actor) { if (actor.role === "child") throw new UserError("需要家长或管理员权限", 403); }
function admin(actor: Actor) { if (actor.role !== "admin") throw new UserError("需要管理员权限", 403); }
export async function child(tx: Tx, actor: Actor) {
  if (actor.role === "child") return actor.id;
  const where = { role: "child" as const, active: true, ...(actor.role === "parent" ? { parentId: actor.id } : {}) };
  const selected = actor.selectedChildId ? await tx.user.findFirst({ where: { ...where, id: actor.selectedChildId } }) : null;
  const user = selected ?? await tx.user.findFirst({ where, orderBy: { createdAt: "asc" } });
  if (!user) throw new UserError("请管理员先创建孩子账号");
  return user.id;
}
async function essayOwners(tx: Tx, childId: string) {
  const learner = await tx.user.findUniqueOrThrow({ where: { id: childId }, select: { parentId: true } });
  const administrator = await tx.user.findFirstOrThrow({ where: { role: "admin" }, select: { id: true } });
  return [administrator.id, ...(learner.parentId ? [learner.parentId] : [])];
}
async function learnerClock(tx: Tx, childId: string, requireActive = false) {
  const learner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
  if (requireActive && learner.learningPausedAt) throw new UserError("单词学习已暂停，请管理员恢复后继续；现有任务和进度已保留", 409);
  return learningNow(learner);
}

// 时间参数仅用于服务端与隔离测试；API 不接受客户端指定时间。
export async function setLearningPause(tx: Tx, childId: string, paused: boolean, now = new Date()) {
  const learner = await tx.user.findUnique({ where: { id: childId } });
  if (!learner || learner.role !== "child" || !learner.active) throw new UserError("请选择启用的孩子账号");
  if (Boolean(learner.learningPausedAt) === paused) return { message: paused ? "学习已经暂停" : "学习已经恢复" };
  await syncReviewCalendar(tx, childId, learner, dateKey(learningNow(learner, now)));
  // 已经过完的学习周先结算，休假不能追溯免除已有扣减。
  await syncWeeklyWordGoalsTx(tx, childId, now);
  const administrator = await tx.user.findFirstOrThrow({ where: { role: "admin" } });
  await pauseHomework(tx, administrator, childId, paused, now);
  await tx.user.update({ where: { id: childId }, data: paused ? { learningPausedAt: now } : resumeLearningClock(learner, now) });
  return { message: paused ? "已暂停单词学习，任务、复习和每周目标计时已冻结" : "已恢复单词学习，从暂停前的进度继续" };
}

async function advanceWaitingReview(tx: Tx, childId: string, wordId: string, nextReviewAt: Date) {
  await tx.wordReviewQueue.updateMany({
    where: { childId, wordId, eligibleAt: { gt: nextReviewAt } },
    data: { eligibleAt: nextReviewAt }
  });
}

const mistakeOutcomes = ["forgotten", "dictation_forgotten", "assessment_forgotten", "self_test_forgotten"];

// All automatic sources share the learner's day. Manual requests have no mistake log.
async function mistakesOn(tx: Tx, childId: string, day: string, wordIds?: string[]) {
  const rows = await tx.reviewLog.findMany({
    where: {
      childId, wordId: wordIds ? { in: wordIds } : undefined,
      learningAt: { gte: dayStart(day), lt: dayStart(addDays(day, 1)) },
      outcome: { in: mistakeOutcomes }
    },
    select: { wordId: true }
  });
  return new Set(rows.map(row => row.wordId));
}

async function automaticIncrement(tx: Tx, childId: string, wordId: string, effective: Date) {
  return (await mistakesOn(tx, childId, dateKey(effective), [wordId])).has(wordId) ? 0 : 1;
}

// Explicit strengthening and assessment mistakes request the earliest eligible
// daily session. A word learned or already passed today starts tomorrow.
async function addReviewPractice(tx: Tx, childId: string, wordIds: string[], count: number, effective: Date, forgotten = false) {
  const rows = await tx.wordProgress.findMany({ where: { childId, wordId: { in: wordIds } } });
  if (rows.length !== wordIds.length) throw new UserError("只能加强已经开始学习的单词");
  const today = dateKey(effective);
  const daily = usesDailyEbbinghaus(today);
  const learner = daily ? await tx.user.findUniqueOrThrow({ where: { id: childId }, select: { learningOffsetMs: true } }) : null;
  const admissions = daily ? await tx.dailyWordReview.findMany({ where: { childId, dateKey: today, wordId: { in: wordIds }, completedAt: { not: null } }, select: { wordId: true } }) : [];
  const completed = new Set(admissions.map(row => row.wordId));
  const alreadyAdded = forgotten ? await mistakesOn(tx, childId, today, wordIds) : new Set<string>();
  const learnedToday = dayStart(today).getTime() + (learner?.learningOffsetMs ?? 0);
  let readyToday = 0, paused = 0;
  for (const row of rows) {
    const nextReviewAt = daily && (completed.has(row.wordId) || row.firstLearnedAt.getTime() >= learnedToday)
      ? reviewDue(1, effective) : dayEnd(today);
    await tx.wordProgress.update({ where: { id: row.id }, data: {
      extraReviews: { increment: alreadyAdded.has(row.wordId) ? 0 : count }, needsPractice: true, nextReviewAt,
      ...(forgotten ? { forgottenCount: { increment: 1 }, passedCount: 1 } : {})
    } });
    await advanceWaitingReview(tx, childId, row.wordId, nextReviewAt);
    if (row.reviewPaused) paused++;
    else if (nextReviewAt <= dayEnd(today)) readyToday++;
  }
  return { readyToday, paused, scheduledLater: rows.length - readyToday - paused };
}

async function recordWordReview(tx: Tx, actor: Actor, item: { wordId: string; taskId: string; kind: string; result: string | null; reviewedAt?: Date | null }, remembered: boolean, reservedExtra = 0, independent = false) {
  const childId = actor.id, wordId = item.wordId;
  const progress = await tx.wordProgress.findUnique({ where: { childId_wordId: { childId, wordId } } });
  const now = new Date(), effective = await learnerClock(tx, childId, true);
  await markWordStudyDay(tx, childId, effective, now);
  // 昨日回顾若尚未到期且答对，仅记录听写，不提前推进艾宾浩斯阶梯。
  const today = dateKey(effective);
  const sameDayCorrection = usesDailyEbbinghaus(today) && item.result === "forgotten" && item.reviewedAt
    && dateKey(new Date(item.reviewedAt.getTime() - (now.getTime() - effective.getTime()))) === today;
  const previewOnly = remembered && item.kind !== "new" && progress && (independent || progress.nextReviewAt > dayEnd(today) || sameDayCorrection);
  if (previewOnly && sameDayCorrection && !independent && progress.nextReviewAt <= dayEnd(today)) {
    await tx.wordProgress.update({ where: { id: progress.id }, data: { nextReviewAt: reviewDue(1, effective) } });
  }
  if (!previewOnly) {
    if (!progress && remembered) await tx.wordProgress.create({ data: { wordId, childId, firstLearnedAt: now, passedCount: 1, nextReviewAt: reviewDue(1, effective), lastReviewedAt: now, forgottenCount: item.result === "forgotten" ? 1 : 0, extraReviews: item.result === "forgotten" ? 1 : 0, needsPractice: item.result === "forgotten" } });
    else if (progress) {
      const passed = remembered ? progress.passedCount + 1 : 1;
      const extra = remembered ? Math.max(progress.extraReviews - 1, 0, reservedExtra) : progress.extraReviews + await automaticIncrement(tx, childId, wordId, effective);
      // 最后一次加强通过后立即按正常阶梯或家长指定间隔排期。
      let nextReviewAt = remembered && extra === 0 ? reviewDue(passed, effective, progress.reviewIntervalDays) : reviewDue(1, effective);
      if (remembered && extra === 0 && progress.reviewIntervalDays === null) nextReviewAt = await spacedReviewDue(tx, childId, wordId, nextReviewAt, reviewInterval(passed), dateKey(effective));
      await tx.wordProgress.update({ where: { childId_wordId: { childId, wordId } }, data: { passedCount: passed, reviewCount: { increment: 1 }, forgottenCount: remembered ? undefined : { increment: 1 }, extraReviews: extra, needsPractice: !remembered || extra > 0, nextReviewAt, lastReviewedAt: now } });
      if (!remembered) await advanceWaitingReview(tx, childId, wordId, nextReviewAt);
    }
  }
  await tx.taskWord.update({ where: { taskId_wordId: { taskId: item.taskId, wordId } }, data: { result: remembered ? "remembered" : "forgotten", reviewedAt: now } });
  await tx.reviewLog.create({ data: { wordId, childId, taskId: item.taskId, learningAt: effective, actorId: actor.id, outcome: previewOnly ? item.kind === "previous" ? "previous_dictation" : "review_dictation" : remembered ? "remembered" : "forgotten" } });
}
export async function removeScheduledReviews(tx: Tx, childId: string, wordIds: string[], dailyOnly = false) {
  const paused = new Set(wordIds);
  const tasks = await tx.learningTask.findMany({ where: { childId, status: "claimed", words: { some: { wordId: { in: wordIds } } } }, include: { words: { orderBy: { id: "asc" } } } });
  for (const task of tasks) {
    if (dailyOnly && isIndependentWeeklyReview(task)) continue;
    const saved = task.dictation as TaskDictationState | null;
    const state = taskPhaseDictation(saved, task.words, "review");
    const pending = state.queue.slice(state.index);
    await tx.taskWord.deleteMany({ where: { taskId: task.id, wordId: { in: wordIds }, kind: { not: "new" }, OR: [{ result: null }, { result: { not: "remembered" } }] } });
    // 原本的新词后来到期时仍保留原奖励归属，仅取消这次历史复习。
    await tx.taskWord.updateMany({ where: { taskId: task.id, wordId: { in: pending.filter(id => paused.has(id)) }, kind: "new" }, data: { result: "remembered" } });
    {
      const remaining = pending.filter(id => !paused.has(id));
      const reviewStrengthened = { ...saved?.reviewStrengthened };
      for (const wordId of wordIds) delete reviewStrengthened[wordId];
      const review = remaining.length === pending.length ? state : { ...state, queue: [...state.queue.slice(0, state.index), ...remaining], revision: state.revision + 1, lastCorrect: null };
      await tx.learningTask.update({ where: { id: task.id }, data: { dictation: { ...saved, ...taskPhaseDictation(saved, task.words, "new"), review, reviewStrengthened, reviewExcluded: [...new Set([...(saved?.reviewExcluded ?? []), ...wordIds])] } } });
    }
  }
}
export async function ensureDailyReviewEntry(tx: Tx, childId: string) {
  const learner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
  const today = dateKey(learningNow(learner));
  if (learner.learningPausedAt || !usesDailyEbbinghaus(today)) return null;
  const plan = await planDailyReviews(tx, childId, booksFor(learner), today);
  if (!plan.readyIds.length) return null;
  const tasks = await tx.learningTask.findMany({ where: { childId, status: "claimed" }, include: { words: true } });
  const assigned = new Set(tasks.filter(t => !isIndependentWeeklyReview(t)).flatMap(t => taskPhaseDictation(t.dictation, t.words, "review").queue.slice(taskPhaseDictation(t.dictation, t.words, "review").index)));
  if (plan.readyIds.every(id => assigned.has(id))) return null;
  const existing = await tx.learningTask.findFirst({ where: { childId, weekKey: weekKey(dayStart(today)), kind: "review", slot: { gte: 7 }, scheduledDate: today, status: { in: ["available", "claimed"] } } });
  if (existing) return existing.id;
  const maximum = await tx.learningTask.aggregate({ where: { childId, weekKey: weekKey(dayStart(today)) }, _max: { slot: true } });
  const daily = await tx.learningTask.create({ data: { childId, weekKey: weekKey(dayStart(today)), slot: Math.max(7, (maximum._max.slot ?? 6) + 1), kind: "review", scheduledDate: today } });
  return daily.id;
}

export async function syncDueReviews(tx: Tx, childId: string, preferredTaskId?: string) {
  const learner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
  if (learner.learningPausedAt) return 0;
  const effective = learningNow(learner);
  await syncReviewCalendar(tx, childId, learner, dateKey(effective));
  const dailyEbbinghaus = usesDailyEbbinghaus(dateKey(effective));
  const weeklyOnly = usesWeeklyOnlyReview(weekKey(effective)) && !dailyEbbinghaus;
  if (weeklyOnly) await releaseAutomaticHistory(tx, childId);
  // 兼容之前已累计但仍处于长间隔的加强次数；保留已经到期或更早的安排。
  if (!weeklyOnly && !dailyEbbinghaus) await tx.wordProgress.updateMany({ where: { childId, reviewPaused: false, extraReviews: { gt: 0 }, nextReviewAt: { gt: reviewDue(1, effective) }, word: { removals: { none: { childId } }, status: "active", bookCode: { in: booksFor(learner) } } }, data: { nextReviewAt: reviewDue(1, effective), needsPractice: true } });
  const weeklyTasks = await tx.learningTask.findMany({ where: { childId, kind: "review", slot: 6, status: "claimed" } });
  for (const task of weeklyTasks) {
    await prepareWeeklyReview(tx, task, booksFor(learner), dateKey(effective));
    await syncIndependentWeeklyReview(tx, task, booksFor(learner), dateKey(effective));
    if (isLimitedWeeklyReview(task)) continue;
    const due = await tx.wordProgress.findMany({ where: { childId, reviewPaused: false, nextReviewAt: { lte: dayEnd(dateKey(effective)) }, word: { removals: { none: { childId } }, status: "active", bookCode: { in: booksFor(learner) } } }, select: { wordId: true } });
    if (due.length) {
      await tx.weeklyReviewWord.createMany({ data: due.map(w => ({ taskId: task.id, childId, wordId: w.wordId, source: "due" })), skipDuplicates: true });
      await tx.weeklyReviewWord.updateMany({ where: { taskId: task.id, wordId: { in: due.map(w => w.wordId) } }, data: { completedAt: null } });
    }
  }
  const plan = await planDailyReviews(tx, childId, booksFor(learner));
  if (plan.excludedPendingIds.length) await removeScheduledReviews(tx, childId, plan.excludedPendingIds, true);
  const dueIds = new Set(plan.dueIds);
  const due = plan.readyIds.map(wordId => ({ wordId }));
  if (!due.length) return 0;
  const claimed = await tx.learningTask.findMany({
    where: { childId, status: "claimed" },
    select: { id: true, kind: true, slot: true, weekKey: true, scheduledDate: true, claimedDate: true, weeklyReviewWords: { where: { completedAt: null }, select: { wordId: true } }, words: { where: { wordId: { in: due.map(w => w.wordId) } }, select: { id: true, wordId: true, kind: true, result: true } } },
    orderBy: { claimedAt: "desc" }
  });
  for (const progress of due) {
    // 领取的卡片必须包含到期词，不能被之前未完成的卡片占住。
    // 没有新领取动作时保留现有归属，避免每次刷新在卡片之间移动。
    const eligible = claimed.filter(t => !isIndependentWeeklyReview(t) && (!dailyEbbinghaus || t.claimedDate === dateKey(effective) || isWeeklyReview(t)) && !isWeeklyOnlyNewTask(t) && (!isLimitedWeeklyReview(t) || t.weeklyReviewWords.some(w => w.wordId === progress.wordId)));
    const target = eligible.find(t => t.weeklyReviewWords.some(w => w.wordId === progress.wordId)) ?? eligible.find(t => t.id === preferredTaskId) ?? eligible.find(t => t.words.some(w => w.wordId === progress.wordId)) ?? eligible[0];
    if (!target) continue;
    for (const source of claimed.filter(t => t.id !== target.id && !isIndependentWeeklyReview(t))) {
      const pending = source.words.find(w => w.wordId === progress.wordId && w.kind !== "new" && w.result !== "remembered");
      if (!pending) continue;
      // 只转移未完成的复习项；原新词、已完成复习和独立的 ReviewLog 保留。
      await tx.taskWord.delete({ where: { id: pending.id } });
      const sourceTask = await tx.learningTask.findUniqueOrThrow({ where: { id: source.id }, select: { dictation: true } });
      if (sourceTask.dictation) {
        const saved = sourceTask.dictation as TaskDictationState;
        const state = saved.review ?? taskDictationState(saved, []);
        const remaining = state.queue.slice(state.index).filter(id => id !== progress.wordId);
        const reserved = saved.reviewStrengthened?.[progress.wordId] ?? 0;
        if (remaining.length !== state.queue.length - state.index || reserved) {
          const next = {
            ...state, queue: [...state.queue.slice(0, state.index), ...remaining], revision: state.revision + 1,
            lastCorrect: state.queue[state.index] === progress.wordId ? null : state.lastCorrect
          };
          const reviewStrengthened = { ...saved.reviewStrengthened };
          delete reviewStrengthened[progress.wordId];
          await tx.learningTask.update({ where: { id: source.id }, data: { dictation: { ...(saved.review ? { ...saved, review: next } : next), ...(reserved ? { reviewStrengthened } : {}) } } });
          if (reserved) {
            const targetTask = await tx.learningTask.findUniqueOrThrow({ where: { id: target.id }, include: { words: { orderBy: { id: "asc" } } } });
            const targetSaved = targetTask.dictation as TaskDictationState | null;
            await tx.learningTask.update({ where: { id: target.id }, data: { dictation: {
              ...targetSaved, ...taskPhaseDictation(targetSaved, targetTask.words, "new"), review: taskPhaseDictation(targetSaved, targetTask.words, "review"),
              reviewStrengthened: { ...targetSaved?.reviewStrengthened, [progress.wordId]: (targetSaved?.reviewStrengthened?.[progress.wordId] ?? 0) + reserved }
            } } });
          }
        }
      }
    }
    if (isWeeklyReview(target) && !isLimitedWeeklyReview(target)) await tx.weeklyReviewWord.upsert({ where: { taskId_wordId: { taskId: target.id, wordId: progress.wordId } }, create: { taskId: target.id, childId, wordId: progress.wordId, source: dueIds.has(progress.wordId) ? "due" : "previous_week" }, update: { completedAt: null } });
    const existing = target.words.find(w => w.wordId === progress.wordId);
    if (existing && existing.result !== "remembered") continue;
    await tx.taskWord.upsert({
      where: { taskId_wordId: { taskId: target.id, wordId: progress.wordId } },
      update: { result: null },
      create: { taskId: target.id, wordId: progress.wordId, kind: dueIds.has(progress.wordId) ? "review" : "previous" }
    });
    const current = await tx.learningTask.findUniqueOrThrow({ where: { id: target.id }, select: { dictation: true, words: { select: { wordId: true, kind: true }, orderBy: { id: "asc" } } } });
    const original = current.dictation as TaskDictationState | null;
    const saved = original ? { ...original, reviewExcluded: original.reviewExcluded?.filter(id => id !== progress.wordId) ?? [] } : null;
    if (saved || existing?.kind === "new") {
      const state = taskPhaseDictation(saved, current.words, "review");
      const review = state.queue.slice(state.index).includes(progress.wordId) ? state : { ...state, queue: [...state.queue, progress.wordId], revision: state.revision + 1 };
      await tx.learningTask.update({ where: { id: target.id }, data: { dictation: { ...saved, ...taskPhaseDictation(saved, current.words, "new"), review } } });
    }
  }
  return due.length;
}
function payloadFor(code: string, value: unknown, rule?: { custom: boolean; inputKind: string }): Prisma.InputJsonObject {
  if (["math_preview", "toilet_saved", "coding_spend"].includes(code)) return z.object({ minutes, purpose: z.string().max(300).optional() }).parse(value);
  if (code === "math_exam") {
    const p = examPayload.parse(value);
    if (p.kind === "zhongkao" && p.score > 120) throw new UserError("中考数学满分为 120 分");
    if (dateKey(dayStart(p.examDate)) !== p.examDate || p.examDate > dateKey()) throw new UserError("考试日期无效或晚于今天");
    return p;
  }
  if (code === "en_essay_recite") return z.object({ essayId: id }).parse(value);
  if (["en_word_remembered", WEEKLY_REVIEW_RULE].includes(code)) return z.object({ taskId: id }).parse(value);
  if (code === SELF_TEST_RULE) return z.object({ assessmentId: id }).parse(value);
  if (isMathGameReward(code)) return z.object({ runId: id }).parse(value);
  if (rule?.custom) {
    const p = z.object({ amount: z.number().int().min(1).max(100000).optional(), purpose: z.string().trim().max(300).default("") }).parse(value);
    return { amount: rule.inputKind === "fixed" ? 1 : p.amount ?? 1, purpose: p.purpose };
  }
  throw new UserError("该规则不能通过普通提交触发");
}
async function ledger(tx: Tx, actor: Actor, args: {
  childId: string; code: string; seconds: number; type: string; reason: string;
  raw?: Prisma.InputJsonValue; sourceKey?: string; submissionId?: string; registeredById?: string; reversesEntryId?: string;
}) {
  if (!Number.isSafeInteger(args.seconds)) throw new UserError("时长必须为整数秒");
  const rule = await tx.rule.findUnique({ where: { code: args.code } });
  return tx.ledgerEntry.create({ data: {
    childId: args.childId, deltaSeconds: args.seconds, ruleCode: args.code,
    ruleName: rule?.name ?? (args.code === "math_exam" ? "数学考试记录" : "管理员调整"),
    type: args.type, reason: args.reason, rawInput: args.raw ?? {},
    sourceKey: args.sourceKey, actorId: actor.id, registeredById: args.registeredById ?? actor.id,
    submissionId: args.submissionId, reversesEntryId: args.reversesEntryId
  } });
}

export async function ensureTasks(childId: string) {
  return transaction(async tx => {
    const learner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
    if (learner.learningPausedAt) return;
    const effective = learningNow(learner);
    await syncReviewCalendar(tx, childId, learner, dateKey(effective));
    const bookCodes = booksFor(learner);
    const key = weekKey(effective);
    // 上周未领取的卡片释放新词，避免新一周词库被旧卡片占用。
    await tx.taskWord.deleteMany({ where: { task: { childId, weekKey: { not: key }, status: "available" } } });
    for (let slot = 0; slot < 7; slot++) await tx.learningTask.upsert({
      where: { childId_weekKey_slot: { childId, weekKey: key, slot } }, update: {},
      create: { childId, weekKey: key, slot, kind: slot < weeklyNewTaskCount(key) ? "new" : "review", scheduledDate: addDays(key, slot) }
    });
    if (key >= WEEKLY_WORD_SIX_PLUS_ONE_START) {
      const sunday = await tx.learningTask.findUniqueOrThrow({ where: { childId_weekKey_slot: { childId, weekKey: key, slot: 6 } }, include: { words: true } });
      if (sunday.kind === "new") {
        const untouched = sunday.status === "available" && !sunday.claimedAt && !sunday.claimedDate && !sunday.submissionId && !sunday.studiedAt && !sunday.learningStudiedAt && !sunday.completedAt && !sunday.dictation && sunday.words.every(w => w.result === null) && !await tx.reviewLog.count({ where: { taskId: sunday.id } });
        if (untouched) {
          await tx.taskWord.deleteMany({ where: { taskId: sunday.id } });
          await tx.learningTask.update({ where: { id: sunday.id }, data: { kind: "review" } });
        } else {
          // 已开始的第七张新词卡保留 ID、学习内容及作业关联，移到额外任务编号。
          const last = await tx.learningTask.aggregate({ where: { childId, weekKey: key }, _max: { slot: true } });
          await tx.learningTask.update({ where: { id: sunday.id }, data: { slot: (last._max.slot ?? 6) + 1 } });
          await tx.learningTask.create({ data: { childId, weekKey: key, slot: 6, kind: "review", scheduledDate: addDays(key, 6) } });
        }
      }
    }
    let replacementSundayId: string | undefined;
    if (weeklyNewTaskCount(key) === 7) {
      const sunday = await tx.learningTask.findUniqueOrThrow({ where: { childId_weekKey_slot: { childId, weekKey: key, slot: 6 } }, include: { words: true, weeklyReviewWords: true } });
      if (sunday.kind === "review") {
        // 尚未开始的旧周日卡改为新词卡，已有待复习词保留在同一张卡片中。
        if (sunday.status === "available" && !sunday.claimedAt && !sunday.claimedDate && !sunday.submissionId && !sunday.studiedAt && !sunday.learningStudiedAt && !sunday.completedAt && !sunday.dictation && !sunday.weeklyReviewPreparedAt && !sunday.weeklyReviewWords.length && sunday.words.every(w => w.result === null) && !await tx.reviewLog.count({ where: { taskId: sunday.id } })) {
          await tx.learningTask.update({ where: { id: sunday.id }, data: { kind: "new" } });
        } else {
          // 已开始的旧复习保留原 ID、队列和奖励，在空闲编号补一张周日新词卡。
          const previous = await tx.learningTask.findFirst({ where: { childId, weekKey: key, kind: "new", scheduledDate: addDays(key, 6) }, orderBy: { slot: "asc" } });
          if (previous) replacementSundayId = previous.id;
          else {
            const last = await tx.learningTask.aggregate({ where: { childId, weekKey: key }, _max: { slot: true } });
            replacementSundayId = (await tx.learningTask.create({ data: { childId, weekKey: key, slot: (last._max.slot ?? 6) + 1, kind: "new", scheduledDate: addDays(key, 6) } })).id;
          }
        }
      }
    }
    // 新词只分配给尚未领取的任务，已领取的每日内容保持不变。
    const available = await tx.learningTask.findMany({ where: { childId, weekKey: key, kind: "new", status: "available" }, include: { words: true }, orderBy: { slot: "asc" } });
    if (weeklyNewTaskCount(key) === 7) {
      const priority = available.filter(t => t.slot < 7 || t.id === replacementSundayId);
      const bound = await tx.homeworkTask.findMany({ where: { childId, linkedWordTaskId: { not: null }, status: { not: "cancelled" } }, select: { linkedWordTaskId: true } });
      // 旧版已把新词排到额外卡片时，优先补足新增的第7张；保留词条分配ID及已领取任务。
      for (const task of priority) {
        const needed = Math.max(0, 5 - task.words.filter(w => w.kind === "new").length);
        if (!needed) continue;
        const pool = await tx.taskWord.findMany({ where: { kind: "new", result: null, wordId: { notIn: task.words.map(w => w.wordId) },
          task: { childId, weekKey: key, slot: { gte: 7 }, kind: "new", status: "available", claimedAt: null, claimedDate: null, submissionId: null, studiedAt: null,
            id: { notIn: [...priority.map(t => t.id), ...bound.flatMap(t => t.linkedWordTaskId ? [t.linkedWordTaskId] : [])] } },
          word: { removals: { none: { childId } }, status: "active", bookCode: { in: bookCodes }, progress: { none: { childId } } }
        }, orderBy: { word: { entryOrder: "asc" } }, take: needed });
        for (const word of pool) {
          await tx.taskWord.update({ where: { id: word.id }, data: { taskId: task.id } });
          const source = available.find(t => t.id === word.taskId);
          if (source) source.words = source.words.filter(w => w.id !== word.id);
          task.words.push({ ...word, taskId: task.id });
        }
      }
    }
    const freshWhere = { bookCode: { in: bookCodes }, status: "active" as const, removals: { none: { childId } }, progress: { none: { childId } }, taskWords: { none: { kind: "new", task: { childId, status: { not: "completed" as const } } } } };
    const freshCount = await tx.word.count({ where: freshWhere });
  const fresh = await tx.word.findMany({ where: freshWhere, orderBy: { entryOrder: "asc" }, take: freshCount > 100 ? 100 : undefined });
    let cursor = 0;
    for (const task of available) {
      const needed = 5 - task.words.filter(w => w.kind === "new").length;
      for (const word of fresh.slice(cursor, cursor + needed)) await tx.taskWord.create({ data: { taskId: task.id, wordId: word.id, kind: "new" } });
      cursor += needed;
    }
    // 超过每周目标的新词同样生成任务卡，孩子可提前或超额领取。
    const maxSlot = await tx.learningTask.aggregate({ where: { childId, weekKey: key }, _max: { slot: true } });
    let extraSlot = (maxSlot._max.slot ?? 6) + 1;
    const availableExtra = await tx.learningTask.count({ where: { childId, weekKey: key, slot: { gte: 7 }, kind: "new", status: "available" } });
    while (cursor < fresh.length && !(freshCount > 100 && availableExtra > 0)) {
      const group = fresh.slice(cursor, cursor + 5);
      await tx.learningTask.create({ data: { childId, weekKey: key, slot: extraSlot++, kind: "new", scheduledDate: dateKey(effective), words: { create: group.map(w => ({ wordId: w.id, kind: "new" })) } } });
      cursor += group.length;
    }
    // 提前学完本周卡片后，未来每天仍然有入口完成到期历史复习。
    const due = await syncDueReviews(tx, childId);
    const usable = await tx.learningTask.count({ where: { childId, NOT: { kind: "review", slot: 6, weekKey: { gte: WEEKLY_WORD_SIX_PLUS_ONE_START } }, OR: [{ status: "claimed", claimedDate: dateKey(effective) }, { weekKey: key, status: "available", kind: "review" }] } });
    const daily = await tx.learningTask.findFirst({ where: { childId, kind: "review", scheduledDate: dateKey(effective), slot: { gte: 7 }, status: { in: ["available", "claimed"] } } });
    if (!usesWeeklyOnlyReview(key) && due && !usable && !daily) {
      const maximum = await tx.learningTask.aggregate({ where: { childId, weekKey: key }, _max: { slot: true } });
      await tx.learningTask.create({ data: { childId, weekKey: key, slot: (maximum._max.slot ?? 6) + 1, kind: "review", scheduledDate: dateKey(effective) } });
    }
    if (usesDailyEbbinghaus(dateKey(effective))) await ensureDailyReviewEntry(tx, childId);
  });
}

async function eligibleSelfTest(tx: Tx, assessmentId: string, childId: string) {
  const assessment = await tx.assessment.findUnique({ where: { id: assessmentId } });
  if (!assessment || assessment.childId !== childId || assessment.actorId !== childId || assessment.kind !== SELF_TEST_KIND || assessment.status !== "completed") throw new UserError("只能申请自己已完成的模拟自测奖励", 403);
  const items = assessment.itemIds as string[];
  const answers = (assessment.answers ?? []) as { wordId: string; correct: boolean }[];
  if (answers.length !== items.length || new Set(answers.map(a => a.wordId)).size !== items.length || answers.some(a => !items.includes(a.wordId))) throw new UserError("自测结果不完整");
  const score = selfTestScore(items.length, answers.filter(a => a.correct).length);
  if (!score.eligible) throw new UserError("正确率达到 95% 才能申请奖励");
  return score;
}

async function calculate(tx: Tx, s: { id: string; childId: string; ruleCode: string; payload: Prisma.JsonValue; rateSnapshot?: Prisma.JsonValue | null }) {
  const p = s.payload as Record<string, string | number>;
  const rule = await tx.rule.findUnique({ where: { code: s.ruleCode } });
  const rates = (s.rateSnapshot ?? {}) as Record<string, number>;
  const rate = (code: string, fallback = 0) => Number(rates[code] ?? fallback);
  if (s.ruleCode !== "math_exam" && !rule) throw new UserError("积分规则不存在");
  let seconds = 0, detail = "", limit = "可正常入账";
  let awards: ReturnType<typeof examAwards> = [];
  if (s.ruleCode === "math_preview") {
    const carry = await tx.mathCarry.findUnique({ where: { childId: s.childId } });
    const total = Number(p.minutes) * 60 + (carry?.seconds ?? 0);
    seconds = Math.floor(total / 180) * rate(s.ruleCode, rule!.rewardSeconds);
    detail = `学习 ${p.minutes} 分钟，合并历史余数 ${carry?.seconds ?? 0} 秒；本次剩余 ${total % 180} 秒`;
  } else if (s.ruleCode === "math_exam") {
    const exams = await tx.exam.findMany({ where: { childId: s.childId, active: true } });
    const previous = await tx.examReward.findMany({ where: { childId: s.childId } });
    const rules = await tx.rule.findMany();
    awards = examAwards([...exams, { id: `new:${s.id}`, kind: String(p.kind), score: Number(p.score), examDate: String(p.examDate), createdAt: new Date() }], previous, rules.filter(r => !s.rateSnapshot || rates[r.code] !== undefined).map(r => ({ ...r, rewardSeconds: rate(r.code, r.rewardSeconds), active: rates[`${r.code}:active`] === undefined ? r.active : rates[`${r.code}:active`] === 1 })));
    seconds = awards.reduce((n, a) => n + a.seconds, 0);
    detail = awards.length ? awards.map(a => a.name).join("；") : "尚未构成新的连续达标对，考试成绩仍会保存";
    const used = rules.filter(r => r.onceOnly && previous.some(a => a.ruleCode === r.code));
    limit = used.length ? `已兑现的一次性档位：${used.map(r => r.name).join("、")}` : "尚未使用一次性档位；各档位独立计算，同档位连续对不重叠";
  } else if (s.ruleCode === "en_essay_recite") {
    const essay = await tx.essay.findUnique({ where: { id: String(p.essayId) } });
    if (!essay?.active) throw new UserError("范文不存在或已停用");
    const progress = await tx.essayProgress.findUnique({ where: { childId_essayId: { childId: s.childId, essayId: essay.id } } });
    seconds = progress?.rewardGrantedAt ? 0 : rate(s.ruleCode, rule!.rewardSeconds);
    detail = essay.title; limit = progress?.rewardGrantedAt ? "本篇已奖励，本次重背不重复奖励" : "首次背诵，可获得奖励";
  } else if (isMathGameReward(s.ruleCode)) {
    const score = await eligibleMathReward(tx, String(p.runId), s.childId, s.ruleCode);
    seconds = score.totalSeconds;
    const improvement = score.improvement;
    const factorRepeat = improvement?.repeat && s.ruleCode.startsWith("math_factor_");
    detail = `${"topicTitle" in score ? score.topicTitle : mathRewardTitle(s.ruleCode)}挑战 ${score.correct}/${score.total}，正确率 ${score.percent}%，用时 ${(score.elapsedMs / 1000).toFixed(1)} 秒；` + (factorRepeat
      ? `上一次满分 ${(improvement!.previousElapsedMs! / 1000).toFixed(1)} 秒，${improvement!.improved ? `提速 ${(improvement!.improvementMs! / 1000).toFixed(1)} 秒，原提速奖励` : score.passed ? "未提速，满分鼓励奖励" : "97分以上未满分，优秀奖励"} ${score.baseSeconds / 60} 分钟${improvement!.raisesTier ? `；下次提速奖励档位 ${improvement!.nextRewardSeconds / 60} 分钟` : ""}`
      : `基础奖励 ${score.baseSeconds / 60} 分钟，提前完成奖励 ${score.speedSeconds / 60} 分钟（${score.speedUnits}个${score.speedStepMs / 1000}秒）`);
    if (improvement?.repeat && improvement.improved && (rates.factorGameVersion >= 8 || rates.fractionGameVersion >= 2 || rates.equationGameVersion >= 1)) detail += `；提速加奖：${improvement.improvementMs! / 1000}秒 × ${score.stage}关 ÷ 10，向下取整 ${improvement.bonusUnits} 份 × ${improvement.bonusRateSeconds / 60} 分钟 = ${score.improvementBonusSeconds / 60} 分钟；合计 ${score.totalSeconds / 60} 分钟`;
    limit = isCurriculumReward(s.ruleCode) ? "按开局系数、原始首次答案及服务器真实时间核对；只有满分可加提前奖，同轮只入账一次" : "按开局快照、服务端真实时间及该课题上一次满分历史核对原奖励与提速加奖；提速加奖先乘关数再向下取整；同轮只入账一次";
  } else if (s.ruleCode === SELF_TEST_RULE) {
    const score = await eligibleSelfTest(tx, String(p.assessmentId), s.childId);
    seconds = score.groups * rate(s.ruleCode, rule!.rewardSeconds);
    detail = `模拟自测 ${score.total} 个词，答对 ${score.correct} 个，正确率 ${score.percent}%；每 20 个词奖励 ${rate(s.ruleCode, rule!.rewardSeconds) / 60} 分钟`;
    limit = "正确率至少 95%；须家长或管理员审批，同一次自测只奖励一次";
  } else if (["en_word_remembered", WEEKLY_REVIEW_RULE].includes(s.ruleCode)) {
    const task = await tx.learningTask.findUnique({ where: { id: String(p.taskId) }, include: { words: { include: { word: true } } } });
    if (!task || task.childId !== s.childId || task.status !== "pending") throw new UserError("任务状态不允许审批");
    if (s.ruleCode === WEEKLY_REVIEW_RULE) {
      if (!isWeeklyReview(task) || !task.weeklyReviewPreparedAt || !task.words.length || !taskPhaseComplete(task.dictation, task.words, "review")) throw new UserError("每周复习任务尚未完整完成听写");
      if (isIndependentWeeklyReview(task)) {
        const coverage = await tx.weeklyReviewWord.findMany({ where: { taskId: task.id, word: { taskWords: { some: { taskId: task.id } }, status: "active", progress: { some: { childId: task.childId, reviewPaused: false } } } } });
        if (!coverage.length || coverage.some(w => w.source !== "weekly_extra" || !w.completedAt || !task.words.some(t => t.wordId === w.wordId && t.result === "remembered"))) throw new UserError("请单独完成本周＋1复习任务，日常复习不抵扣");
      }
      await linkedDailyReview(tx, s);
      seconds = rate(WEEKLY_REVIEW_RULE, rule!.rewardSeconds);
      detail = `每周独立听写复习：${task.words.length} 个词，完成6＋1中的＋1任务`;
      limit = seconds ? "独立周复习任务奖励，同一学习周一次；日常复习累计30词不触发奖励" : "按历史提交快照记录；日常复习不触发奖励";
    } else {
    const paid = await tx.wordProgress.findMany({ where: { childId: s.childId, wordId: { in: task.words.map(w => w.wordId) }, rewardGrantedAt: { not: null } }, select: { wordId: true } });
    const paidIds = new Set(paid.map(w => w.wordId));
    const fresh = task.words.filter(w => w.kind === "new" && !paidIds.has(w.wordId));
    seconds = fresh.length * rate(s.ruleCode, rule!.rewardSeconds);
    detail = task.kind === "review" ? `每日历史听写复习：${task.words.length} 个词，不抵扣独立周复习任务` : `${fresh.length} 个新词：${fresh.map(w => w.word.term).join("、")}`;
    limit = task.kind === "review" ? "复习只记录完成量，不触发30个新词的额外达标奖" : "同一单词只奖励一次；历史复习不重复奖励";
    }
  } else {
    const amount = rule?.custom ? Number(p.amount) : Number(p.minutes);
    seconds = amount * rate(s.ruleCode, rule!.rewardSeconds);
    detail = `${amount} ${rule?.custom ? rule.inputKind === "minutes" ? "分钟" : "次" : "分钟"}${p.purpose ? ` · ${p.purpose}` : ""}`;
  }
  return { seconds, detail, limit, awards, ruleName: rule?.name ?? "数学考试连续达标" };
}

async function createSubmission(tx: Tx, actor: Actor, data: unknown) {
  const p = z.object({ ruleCode: z.string(), payload: z.unknown(), note: z.string().max(1000).default(""), requestKey: z.string().min(8).max(100) }).parse(data);
  if (["en_word_remembered", WEEKLY_REVIEW_RULE].includes(p.ruleCode)) {
    const taskId = z.object({ taskId: id }).parse(p.payload).taskId;
    const task = await tx.learningTask.findUniqueOrThrow({ where: { id: taskId } });
    if (p.ruleCode === WEEKLY_REVIEW_RULE && !isWeeklyReview(task)) throw new UserError("每周复习奖励只适用于每周复习卡片");
    if (isWeeklyReview(task)) p.ruleCode = WEEKLY_REVIEW_RULE;
  }
  if (p.ruleCode === HOMEWORK_RULE || p.ruleCode === "homework_late") throw new UserError("请在完成作业页面执行任务");
  if (p.ruleCode === SELF_TEST_RULE) throw new UserError("请在模拟自测结果中申请奖励");
  if (p.ruleCode === WORD_EARLY_BONUS_RULE) throw new UserError("每周新词提前达标奖由真实学习提交自动发放");
  if (isMathGameReward(p.ruleCode)) throw new UserError("数学挑战奖励由游戏真实成绩自动生成");
  if (p.ruleCode === "math_exam") parent(actor);
  const rule = p.ruleCode === "math_exam" ? null : await tx.rule.findUnique({ where: { code: p.ruleCode } });
  if (p.ruleCode !== "math_exam" && (!rule?.active || rule.deletedAt)) throw new UserError("该记录项目已停用");
  const payload = payloadFor(p.ruleCode, p.payload, rule ?? undefined), childId = await child(tx, actor);
  const existing = await tx.submission.findUnique({ where: { requestKey: p.requestKey } });
  if (existing) { if (existing.submittedById !== actor.id) throw new UserError("重复请求", 409); return existing; }
  if (p.ruleCode === "en_essay_recite") {
    const essay = await tx.essay.findUnique({ where: { id: String(payload.essayId) } });
    if (!essay?.active || !(await essayOwners(tx, childId)).includes(essay.createdById)) throw new UserError("请选择可用的范文");
    const pending = await tx.submission.findFirst({ where: { childId, ruleCode: p.ruleCode, status: "pending", payload: { path: ["essayId"], equals: essay.id } } });
    if (pending) throw new UserError("这篇范文已经在等待审核");
  }
  if (["en_word_remembered", WEEKLY_REVIEW_RULE].includes(p.ruleCode)) {
    await learnerClock(tx, childId, true);
    const task = await tx.learningTask.findUnique({ where: { id: String(payload.taskId) }, include: { words: true } });
    if (!task || task.childId !== childId || task.status !== "claimed") throw new UserError("请先领取任务");
    if (p.ruleCode === WEEKLY_REVIEW_RULE) {
      await syncDueReviews(tx, childId, task.id);
      const learner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
      const coverage = await weeklyReviewProgress(tx, task.id, childId, booksFor(learner));
      if (isIndependentWeeklyReview(task)) {
        const rows = await tx.weeklyReviewWord.findMany({ where: { taskId: task.id } });
        if (rows.some(w => w.source !== "weekly_extra")) throw new UserError("日常复习不能作为独立周复习任务提交，请联系管理员处理旧任务");
      }
      if (!coverage.total || coverage.remaining) throw new UserError(coverage.remaining ? `每周独立复习还剩 ${coverage.remaining} 个词需听写` : "本次每周复习没有可考核的历史词");
      // 同步可能加入新到期词，因此重新读取队列与任务项后再校验。
      const latest = await tx.learningTask.findUniqueOrThrow({ where: { id: task.id }, include: { words: true } });
      task.words = latest.words; task.dictation = latest.dictation;
    }
    if (!task.words.length) throw new UserError("本任务的单词已全部删除，请返回任务列表选择其他任务");
    if (requiredLearningWords(task).some(w => w.result !== "remembered")) throw new UserError("请完成本组单词学习；不熟悉的词需再练习");
    if (!taskPhaseComplete(task.dictation, task.words, "review") || !taskPhaseComplete(task.dictation, task.words, "new")) throw new UserError("请先完成昨日词、到期复习和本组新词的全部听写巩固，包括追加的错词");
  }
  const currentRates = await tx.rule.findMany({ select: { code: true, rewardSeconds: true, active: true } });
  const rateSnapshot = Object.fromEntries(currentRates.flatMap(r => [[r.code, r.rewardSeconds], [`${r.code}:active`, r.active ? 1 : 0]]));
  // Only the separately completed +1 task earns its own award; preserve submitted snapshots.
  const rewardTask = p.ruleCode === WEEKLY_REVIEW_RULE ? await tx.learningTask.findUniqueOrThrow({ where: { id: String(payload.taskId) } }) : null;
  rateSnapshot[WEEKLY_REVIEW_RULE] = weeklyReviewRewardRate(undefined, rateSnapshot[WEEKLY_REVIEW_RULE], dateKey(), Boolean(rewardTask && isIndependentWeeklyReview(rewardTask)));
  const submission = await tx.submission.create({ data: { childId, submittedById: actor.id, requestKey: p.requestKey, ruleCode: p.ruleCode, payload, rateSnapshot, note: p.note } });
  if (["en_word_remembered", WEEKLY_REVIEW_RULE].includes(p.ruleCode)) {
    await tx.learningTask.update({ where: { id: String(payload.taskId) }, data: { status: "pending", submissionId: submission.id, studiedAt: new Date(), learningStudiedAt: await learnerClock(tx, childId, true) } });
    if (p.ruleCode === "en_word_remembered") await syncWeeklyWordGoalsTx(tx, childId);
  }
  await tx.submissionAudit.create({ data: { submissionId: submission.id, actorId: actor.id, action: "submitted", after: payload } });
  return submission;
}

async function claimLearningTask(tx: Tx, actor: Actor, p: { id?: string; extra: boolean }, learningDate: Date) {
      const childId = await child(tx, actor);
      if (actor.role !== "child") throw new UserError("请使用孩子账号领取学习任务", 403);
      let task;
      if (p.extra) {
        const key = weekKey(learningDate);
        const extras = await tx.learningTask.findMany({ where: { childId, weekKey: key, slot: { gte: 7 }, kind: "new", status: "available" }, include: { _count: { select: { words: { where: { kind: "new" } } } } }, orderBy: { slot: "asc" } });
        task = extras.find(t => t._count.words === 5);
        if (!task) throw new UserError("没有满5个新词的额外任务，请先完成本周任务或请家长补充词库");
      } else {
        if (!p.id) throw new UserError("请选择任务");
        task = await tx.learningTask.findUniqueOrThrow({ where: { id: p.id } });
      }
      if (task.childId !== childId || task.status !== "available") throw new UserError("该任务已领取或不属于你", 409);
      if (task.weekKey !== weekKey(learningDate)) throw new UserError("请领取本周的新任务卡");
      const assigned = await tx.taskWord.findMany({ where: { taskId: task.id } });
      if (task.kind === "new" && assigned.filter(w => w.kind === "new").length !== 5) throw new UserError("每组须满5个新词才能领取，请家长补充并启用词库后再试");
      const learner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
      if (task.kind === "new") {
        const ready = await tx.word.count({ where: { id: { in: assigned.filter(w => w.kind === "new").map(w => w.wordId) }, status: "active", bookCode: { in: booksFor(learner) }, removals: { none: { childId } }, progress: { none: { childId } } } });
        if (ready !== 5) throw new UserError("本组可学习的新词不足5个，请刷新或请家长检查词库后再领取");
      }
      if (isWeeklyReview(task)) {
        await prepareWeeklyReview(tx, task, booksFor(learner), dateKey(learningDate));
        await tx.learningTask.update({ where: { id: task.id }, data: { status: "claimed" } });
      }
      const plan = await planDailyReviews(tx, childId, booksFor(learner));
      const alreadyReviewed = isWeeklyReview(task) ? await weeklyReviewProgress(tx, task.id, childId, booksFor(learner)) : null;
      if (task.kind === "review" && !(isIndependentWeeklyReview(task) && alreadyReviewed?.total) && !plan.readyIds.length && !(alreadyReviewed?.total && !alreadyReviewed.remaining)) throw new UserError(plan.summary.deferred ? "今日复习额度已用完，其余单词将按紧迫程度排入后续日期" : "今天暂无到期复习词");
      await tx.learningTask.update({ where: { id: task.id }, data: { status: "claimed", claimedAt: new Date(), claimedDate: dateKey(learningDate) } });
      if (task.kind === "new" && !isWeeklyOnlyNewTask(task)) {
        for (const wordId of plan.previousIds) await tx.taskWord.upsert({ where: { taskId_wordId: { taskId: task.id, wordId } }, update: {}, create: { taskId: task.id, wordId, kind: "previous" } });
      }
      await syncDueReviews(tx, childId, task.id);
      if (task.kind === "new") await fillTaskHistory(tx, childId, task.id, booksFor(learner));
      return { id: task.id, message: "任务已领取，可以开始学习" };
}
async function startHomeworkWord(tx: Tx, actor: Actor, homework: import("@prisma/client").HomeworkTask) {
  const learningDate = await learnerClock(tx, homework.childId, true);
  const learner = await tx.user.findUniqueOrThrow({ where: { id: homework.childId } });
  if (homework.linkedWordTaskId) {
    const linked = await tx.learningTask.findUnique({ where: { id: homework.linkedWordTaskId } });
    if (!linked || linked.childId !== homework.childId) throw new UserError("关联单词任务不存在");
    if (linked.status === "available") await claimLearningTask(tx, actor, { id: linked.id, extra: false }, learningDate);
    return { id: linked.id, replay: homework.wordReplay || linked.status === "completed" };
  }
  const bound = await tx.homeworkTask.findMany({ where: { childId: homework.childId, linkedWordTaskId: { not: null }, status: { not: "cancelled" }, wordReplay: false, id: { not: homework.id } }, select: { linkedWordTaskId: true } });
  const excluded = bound.flatMap(t => t.linkedWordTaskId ? [t.linkedWordTaskId] : []);
  const eligible = await tx.learningTask.findMany({ where: { childId: homework.childId, OR: [{ status: "claimed" }, { status: "available", weekKey: weekKey(learningDate), id: { notIn: excluded } }] }, include: { words: true }, orderBy: [{ weekKey: "asc" }, { slot: "asc" }] });
  const continuing = eligible.find(t => t.status === "claimed");
  if (continuing) return { id: continuing.id, replay: false };
  const plan = await planDailyReviews(tx, homework.childId, booksFor(learner));
  const review = eligible.find(t => isWeeklyReview(t));
  const candidates = review ? await weeklyReviewCandidates(tx, homework.childId, booksFor(learner), review.weekKey, dateKey(learningDate)) : [];
  const newTask = eligible.find(t => t.kind === "new" && t.words.filter(w => w.kind === "new").length === 5);
  const sunday = new Date(`${dateKey(learningDate)}T12:00:00+08:00`).getUTCDay() === 0;
  const chosen = review && (plan.readyIds.length || candidates.length) && (sunday && weeklyNewTaskCount(weekKey(learningDate)) === 6 || !newTask) ? review : newTask;
  if (chosen) {
    await claimLearningTask(tx, actor, { id: chosen.id, extra: false }, learningDate);
    return { id: chosen.id, replay: false };
  }
  if ((!usesWeeklyOnlyReview(weekKey(learningDate)) || usesDailyEbbinghaus(dateKey(learningDate))) && plan.readyIds.length) {
    let daily = eligible.find(t => t.kind === "review" && t.slot >= 7 && (!usesDailyEbbinghaus(dateKey(learningDate)) || t.scheduledDate === dateKey(learningDate)));
    if (!daily) {
      const last = await tx.learningTask.aggregate({ where: { childId: homework.childId, weekKey: weekKey(learningDate) }, _max: { slot: true } });
      daily = await tx.learningTask.create({ data: { childId: homework.childId, weekKey: weekKey(learningDate), slot: Math.max(7, (last._max.slot ?? 6) + 1), kind: "review", scheduledDate: dateKey(learningDate) }, include: { words: true } });
    }
    await claimLearningTask(tx, actor, { id: daily.id, extra: false }, learningDate);
    return { id: daily.id, replay: false };
  }
  const completed = await tx.learningTask.findFirst({ where: { childId: homework.childId, status: "completed", words: { some: {} } }, orderBy: { completedAt: "desc" } });
  if (completed) return { id: completed.id, replay: true };
  throw new UserError("当前没有可学习的单词卡片，请家长补充并启用词库中的单词");
}

export async function executeAction(actor: Actor, value: unknown): Promise<unknown> {
  const { action, data } = input.parse(value);
  // 释音查询不占用数据库事务。
  if (action === "word.phonetics") { parent(actor); const p = z.object({ term: z.string().max(100) }).parse(data); return phonetics(p.term); }
  const result = await transaction(async tx => {
    if (action.startsWith("pool.")) return poolAction(tx, actor, action, data);
    if (action.startsWith("math.test.")) {
      admin(actor);
      return mathAction(tx, actor, actor.id, action.replace("math.test.", "math."), data);
    }
    if (action.startsWith("math.")) return mathAction(tx, actor, await child(tx, actor), action, data);
    if (action.startsWith("homework.")) return homeworkAction(tx, actor, await child(tx, actor), action, data, new Date(), startHomeworkWord);
    if (["submission.preview", "submission.approve", "submission.reject", "submission.resubmit"].includes(action)) {
      const p = z.object({ id }).parse(data);
      const saved = await tx.submission.findUnique({ where: { id: p.id } });
      if (saved?.ruleCode === HOMEWORK_RULE) return homeworkSubmission(tx, actor, action, data);
    }
    if (action === "user.learning-pause") {
      admin(actor);
      const p = z.object({ id, paused: z.boolean() }).strict().parse(data);
      return setLearningPause(tx, p.id, p.paused);
    }
    let learningDate = new Date();
    let learningOffsetMs = 0;
    if (["task.claim", "task.dictation-strengthen", "task.dictation", "word.review", "word.review-settings", "word.extra", "assessment.self-start", "assessment.start", "assessment.submit"].includes(action)) {
      learningDate = await learnerClock(tx, await child(tx, actor), action !== "word.review-settings");
      const learner = await tx.user.findUniqueOrThrow({ where: { id: await child(tx, actor) } });
      learningOffsetMs = learner.learningOffsetMs;
      await syncReviewCalendar(tx, learner.id, learner, dateKey(learningDate));
      if (!usesDailyEbbinghaus(dateKey(learningDate)) && usesWeeklyOnlyReview(weekKey(learningDate)) && ["task.claim", "task.dictation-strengthen", "task.dictation", "word.review"].includes(action)) await releaseAutomaticHistory(tx, actor.id);
    }
    if (action.startsWith("oi.")) return oiAction(tx, await child(tx, actor), actor.id, action, data);
    if (action === "child.select") {
      if (actor.role === "child") throw new UserError("孩子账号无需切换", 403);
      const p = z.object({ childId: id }).parse(data);
      const target = await tx.user.findFirst({ where: { id: p.childId, role: "child", active: true, ...(actor.role === "parent" ? { parentId: actor.id } : {}) } });
      if (!target) throw new UserError("不能查看这个孩子", 403);
      return { childId: target.id, message: `已切换到 ${target.name}` };
    }
    if (action === "submission.create") return createSubmission(tx, actor, data);
    if (action === "submission.resubmit") {
      const p = z.object({ id, payload: z.unknown(), note: z.string().max(1000).default("") }).parse(data);
      const s = await tx.submission.findUniqueOrThrow({ where: { id: p.id } });
      if (s.status !== "rejected" || (actor.role === "child" && s.submittedById !== actor.id)) throw new UserError("只能修改自己被退回的提交", 403);
      if (actor.role === "parent" && s.childId !== await child(tx, actor)) throw new UserError("只能处理自己孩子的记录", 403);
      const rule = await tx.rule.findUnique({ where: { code: s.ruleCode } });
      let payload = payloadFor(s.ruleCode, p.payload, rule ?? undefined);
      if (s.ruleCode === "math_exam") parent(actor);
      if (["en_word_remembered", WEEKLY_REVIEW_RULE].includes(s.ruleCode)) {
        if (payload.taskId !== (s.payload as Record<string, unknown>).taskId) throw new UserError("单词提交不能更换任务");
        payload = s.payload as Prisma.InputJsonObject;
      }
      if (s.ruleCode === SELF_TEST_RULE) {
        if (String(payload.assessmentId) !== String((s.payload as Record<string, unknown>).assessmentId)) throw new UserError("奖励申请不能更换自测");
        await eligibleSelfTest(tx, String(payload.assessmentId), s.childId);
      }
      if (isMathGameReward(s.ruleCode)) {
        if (String(payload.runId) !== String((s.payload as Record<string, unknown>).runId)) throw new UserError("奖励申请不能更换数学挑战");
        await eligibleMathReward(tx, String(payload.runId), s.childId, s.ruleCode);
      }
      await tx.submissionAudit.create({ data: { submissionId: s.id, actorId: actor.id, action: "resubmitted", before: s.payload as Prisma.InputJsonValue, after: payload } });
      await tx.submission.update({ where: { id: s.id }, data: { payload, note: p.note, status: "pending", rejectionReason: null, reviewedAt: null, reviewedById: null } });
      if (["en_word_remembered", WEEKLY_REVIEW_RULE].includes(s.ruleCode)) await learnerClock(tx, s.childId, true);
      if (["en_word_remembered", WEEKLY_REVIEW_RULE].includes(s.ruleCode)) await tx.learningTask.update({ where: { id: String((payload as Record<string, string>).taskId) }, data: { status: "pending" } });
      return { id: s.id, status: "pending", message: "已重新提交" };
    }
    if (["submission.preview", "submission.approve", "submission.reject"].includes(action)) {
      const p = z.object({ id, payload: z.unknown().optional(), reason: z.string().max(1000).optional() }).parse(data);
      const s = await tx.submission.findUniqueOrThrow({ where: { id: p.id } });
      if (s.status !== "pending") throw new UserError("该记录已经处理，请刷新", 409);
      if (actor.role === "child") {
        const learner = await tx.user.findUniqueOrThrow({ where: { id: actor.id } });
        if (s.ruleCode === SELF_TEST_RULE || action !== "submission.approve" || !learner.selfStudy || s.childId !== actor.id || s.submittedById !== actor.id) throw new UserError("需要家长或管理员审核", 403);
      } else if (actor.role === "parent") {
        const learner = await tx.user.findUnique({ where: { id: s.childId } });
        if (learner?.parentId !== actor.id) throw new UserError("只能审核自己孩子的记录", 403);
      }
      if (action === "submission.reject") {
        const why = reason.parse(p.reason);
        await tx.submission.update({ where: { id: s.id }, data: { status: "rejected", rejectionReason: why, reviewedById: actor.id, reviewedAt: new Date() } });
        await tx.submissionAudit.create({ data: { submissionId: s.id, actorId: actor.id, action: "rejected", reason: why } });
        return { message: "已退回，孩子可以修改后重新提交" };
      }
      const rule = await tx.rule.findUnique({ where: { code: s.ruleCode } });
      let payload = p.payload === undefined ? s.payload as Prisma.InputJsonObject : payloadFor(s.ruleCode, p.payload, rule ?? undefined);
      if (["en_word_remembered", WEEKLY_REVIEW_RULE].includes(s.ruleCode)) {
        if (payload.taskId !== (s.payload as Record<string, unknown>).taskId) throw new UserError("单词任务内容不可更换");
        payload = s.payload as Prisma.InputJsonObject;
      }
      if (s.ruleCode === SELF_TEST_RULE && String(payload.assessmentId) !== String((s.payload as Record<string, unknown>).assessmentId)) throw new UserError("奖励申请不能更换自测");
      if (isMathGameReward(s.ruleCode) && String(payload.runId) !== String((s.payload as Record<string, unknown>).runId)) throw new UserError("奖励申请不能更换数学挑战");
      const preview = await calculate(tx, { ...s, payload: payload as Prisma.JsonValue });
      if (action === "submission.preview") return preview;
      const now = new Date();
      if (s.ruleCode === "math_preview") {
        const carry = await tx.mathCarry.findUnique({ where: { childId: s.childId } });
        const carryBefore = carry?.seconds ?? 0;
        const carryAfter = (Number(payload.minutes) * 60 + carryBefore) % 180;
        await tx.mathCarry.upsert({ where: { childId: s.childId }, create: { childId: s.childId, seconds: carryAfter }, update: { seconds: carryAfter } });
        payload = { ...payload, carryBefore, carryAfter };
      }
      if (s.ruleCode === "math_exam") {
        const ep = examPayload.parse(payload);
        const exam = await tx.exam.create({ data: { childId: s.childId, submissionId: s.id, ...ep } });
        for (const award of preview.awards) {
          const entry = await ledger(tx, actor, { childId: s.childId, code: award.ruleCode, seconds: award.seconds, type: "reward", reason: `${ep.description} · 连续达标`, raw: { ...payload, firstExamId: award.firstExamId, secondExamId: award.secondExamId }, submissionId: s.id, registeredById: s.submittedById, sourceKey: `exam:${award.ruleCode}:${award.firstExamId}:${award.secondExamId}` });
          await tx.examReward.create({ data: { childId: s.childId, ruleCode: award.ruleCode, firstExamId: award.firstExamId.startsWith("new:") ? exam.id : award.firstExamId, secondExamId: award.secondExamId.startsWith("new:") ? exam.id : award.secondExamId, ledgerEntryId: entry.id } });
        }
      }
      if (["en_word_remembered", WEEKLY_REVIEW_RULE].includes(s.ruleCode)) {
        const taskWords = await tx.taskWord.findMany({ where: { taskId: String(payload.taskId) }, include: { word: true } });
        const paid = await tx.wordProgress.findMany({ where: { childId: s.childId, wordId: { in: taskWords.map(w => w.wordId) }, rewardGrantedAt: { not: null } }, select: { wordId: true } });
        const paidIds = new Set(paid.map(w => w.wordId));
        const rewarded = taskWords.filter(w => w.kind === "new" && !paidIds.has(w.wordId));
        payload = { ...payload, newWordCount: rewarded.length, newWords: rewarded.map(w => ({ id: w.wordId, term: w.word.term })), reviewWordCount: taskWords.filter(w => w.kind !== "new").length, ...(s.ruleCode === WEEKLY_REVIEW_RULE ? { weeklyReview: true, reviewWeekKey: (await tx.learningTask.findUniqueOrThrow({ where: { id: String(payload.taskId) } })).weekKey } : {}) };
      }
      if (s.ruleCode === "en_essay_recite") {
        const essay = await tx.essay.findUniqueOrThrow({ where: { id: String(payload.essayId) } });
        payload = { ...payload, title: essay.title };
      }
      if (s.ruleCode === SELF_TEST_RULE) payload = { ...payload, ...await eligibleSelfTest(tx, String(payload.assessmentId), s.childId) };
      if (isMathGameReward(s.ruleCode)) payload = { ...payload, ...await eligibleMathReward(tx, String(payload.runId), s.childId, s.ruleCode) };
      if (s.ruleCode !== "math_exam" || preview.awards.length === 0) await ledger(tx, actor, { childId: s.childId, code: s.ruleCode, seconds: preview.seconds, type: s.ruleCode === "coding_spend" ? "spend" : "reward", reason: s.note || preview.detail, raw: payload, submissionId: s.id, registeredById: s.submittedById, sourceKey: isMathGameReward(s.ruleCode) ? `math-${isCurriculumReward(s.ruleCode) ? "curriculum" : isEquationReward(s.ruleCode) ? "equation" : isFractionReward(s.ruleCode) ? "fraction" : "factor"}:${payload.runId}` : s.ruleCode === WEEKLY_REVIEW_RULE ? `weekly-review:${s.childId}:${payload.reviewWeekKey}` : `submission:${s.id}` });
      if (s.ruleCode === "en_essay_recite") await tx.essayProgress.upsert({ where: { childId_essayId: { childId: s.childId, essayId: String(payload.essayId) } }, create: { childId: s.childId, essayId: String(payload.essayId), rewardGrantedAt: preview.seconds ? now : undefined }, update: { rewardGrantedAt: preview.seconds ? now : undefined, needsRecite: false } });
      if (["en_word_remembered", WEEKLY_REVIEW_RULE].includes(s.ruleCode)) {
        const taskId = String(payload.taskId);
        const words = await tx.taskWord.findMany({ where: { taskId, kind: "new" }, include: { word: true } });
        for (const w of words) await tx.wordProgress.updateMany({ where: { childId: s.childId, wordId: w.wordId, rewardGrantedAt: null }, data: { rewardGrantedAt: now } });
        await tx.learningTask.update({ where: { id: taskId }, data: { status: "completed", completedAt: now } });
        const sourceDaily = await linkedDailyReview(tx, s);
        if (sourceDaily) await tx.learningTask.update({ where: { id: sourceDaily.id }, data: { status: "completed", completedAt: now } });
      }
      await tx.submission.update({ where: { id: s.id }, data: { status: "approved", payload, reviewedById: actor.id, reviewedAt: now } });
      await tx.submissionAudit.create({ data: { submissionId: s.id, actorId: actor.id, action: "approved", before: s.payload as Prisma.InputJsonValue, after: payload } });
      return { message: "审核通过，已写入积分流水", ...preview };
    }
    if (action === "task.claim") {
      return claimLearningTask(tx, actor, z.object({ id: id.optional(), extra: z.boolean().default(false) }).parse(data), learningDate);
    }
    if (action === "task.dictation-strengthen") {
      if (actor.role !== "child") throw new UserError("请使用孩子账号加强当前听写词", 403);
      const p = z.object({ taskId: id, wordId: id, phase: z.enum(["review", "new"]), revision: z.number().int().min(0) }).strict().parse(data);
      const task = await tx.learningTask.findUnique({ where: { id: p.taskId }, include: { words: { orderBy: { id: "asc" } } } });
      if (!task || task.childId !== actor.id || task.status !== "claimed") throw new UserError("只能加强自己正在听写的单词", 403);
      if (p.phase === "new" && (!taskPhaseComplete(task.dictation, task.words, "review") || requiredLearningWords(task).some(w => w.result !== "remembered"))) throw new UserError("请先完成本组正常学习");
      const state = taskPhaseDictation(task.dictation, task.words, p.phase);
      await assertWordNotRemoved(tx, actor.id, p.wordId);
      if (state.revision !== p.revision || state.queue[state.index] !== p.wordId) throw new UserError("听写进度已更新，请刷新后加强当前词", 409);
      const progress = await tx.wordProgress.findUnique({ where: { childId_wordId: { childId: actor.id, wordId: p.wordId } } });
      if (!progress) throw new UserError("只能加强已经开始学习的单词");
      const nextReviewAt = strengthenedReviewDue(progress.nextReviewAt, learningDate);
      const updated = await tx.wordProgress.update({ where: { id: progress.id }, data: { extraReviews: { increment: 1 }, needsPractice: true, nextReviewAt } });
      await advanceWaitingReview(tx, actor.id, p.wordId, nextReviewAt);
      if (p.phase === "review") {
        const saved = task.dictation as TaskDictationState | null;
        const reviewStrengthened = { ...saved?.reviewStrengthened, [p.wordId]: (saved?.reviewStrengthened?.[p.wordId] ?? 0) + 1 };
        // 保留当前队列和版本，刷新后仍可沿用输入；新增次数留给后续加强复习。
        await tx.learningTask.update({ where: { id: task.id }, data: { dictation: { ...saved, ...taskPhaseDictation(saved, task.words, "new"), review: state, reviewStrengthened } } });
      }
      return {
        extraReviews: updated.extraReviews,
        message: `已增加 1 次加强复习，当前待加强 ${updated.extraReviews} 次${updated.reviewPaused ? "，自动复习恢复后生效" : "，按后续复习日程安排"}`
      };
    }
    if (action === "task.dictation") {
      if (actor.role !== "child") throw new UserError("请使用孩子账号完成听写", 403);
      const p = z.object({ taskId: id, answer: z.string().max(100), revision: z.number().int().min(0), phase: z.enum(["review", "new"]).default("new") }).strict().parse(data);
      const task = await tx.learningTask.findUnique({ where: { id: p.taskId }, include: { words: { include: { word: true }, orderBy: { id: "asc" } } } });
      if (!task || task.childId !== actor.id || task.status !== "claimed") throw new UserError("只能听写自己领取的任务", 403);
      if (p.phase === "new" && (!taskPhaseComplete(task.dictation, task.words, "review") || requiredLearningWords(task).some(w => w.result !== "remembered"))) throw new UserError("请先完成本组正常学习");
      const state = taskPhaseDictation(task.dictation, task.words, p.phase);
      if (p.revision !== state.revision) throw new UserError("听写进度已更新，请刷新后继续；这次请求不会重复记录", 409);
      if (state.index >= state.queue.length) return { complete: true };
      const current = task.words.find(w => w.wordId === state.queue[state.index]);
      if (!current) throw new UserError("听写词已变化，请联系家长", 409);
      await assertWordNotRemoved(tx, actor.id, current.wordId);
      const independent = isIndependentWeeklyReview(task);
      if (p.phase === "review" && independent) {
        const eligible = await tx.weeklyReviewWord.findFirst({ where: { taskId: task.id, wordId: current.wordId, source: "weekly_extra", word: { status: "active", progress: { some: { childId: actor.id, reviewPaused: false } } } } });
        const postponed = await tx.wordReviewQueue.findFirst({ where: { childId: actor.id, wordId: current.wordId, eligibleAt: { gt: dayEnd(dateKey(learningDate)) } } });
        if (!eligible || postponed) throw new UserError("本词已暂停或推迟，请刷新任务", 409);
      }
      if (p.phase === "review" && !independent) {
        const learner = await tx.user.findUniqueOrThrow({ where: { id: actor.id } });
        const plan = await planDailyReviews(tx, actor.id, booksFor(learner));
        if (!plan.allowed.has(current.wordId)) throw new UserError("当前词已排入后续复习，请刷新页面继续今日任务", 409);
      }
      const correct = matchesWordSpelling(p.answer, current.word);
      await markWordStudyDay(tx, actor.id, learningDate);
      const next = advanceTaskDictation(state, correct);
      const saved = task.dictation as TaskDictationState | null;
      const reviewStrengthened = { ...saved?.reviewStrengthened };
      const recordReview = p.phase === "review" && current.result !== "remembered" && (correct || current.result !== "forgotten");
      if (recordReview) await recordWordReview(tx, actor, { ...current, kind: current.kind === "new" ? "review" : current.kind }, correct, reviewStrengthened[current.wordId] ?? 0, independent);
      if (!correct && !recordReview) {
        const nextReviewAt = reviewDue(1, learningDate);
        await tx.wordProgress.update({ where: { childId_wordId: { childId: actor.id, wordId: current.wordId } }, data: { extraReviews: { increment: await automaticIncrement(tx, actor.id, current.wordId, learningDate) }, forgottenCount: { increment: 1 }, passedCount: 1, needsPractice: true, nextReviewAt } });
        await advanceWaitingReview(tx, actor.id, current.wordId, nextReviewAt);
        await tx.reviewLog.create({ data: { childId: actor.id, wordId: current.wordId, taskId: task.id, actorId: actor.id, learningAt: learningDate, outcome: "dictation_forgotten" } });
      }
      const updatedProgress = await tx.wordProgress.update({ where: { childId_wordId: { childId: actor.id, wordId: current.wordId } }, data: { dictationAttempts: { increment: 1 }, dictationCorrect: { increment: correct ? 1 : 0 }, lastDictationAt: new Date() } });
      if (p.phase === "review" && !independent) await tx.dailyWordReview.update({ where: { childId_dateKey_wordId: { childId: actor.id, dateKey: dateKey(learningDate), wordId: current.wordId } }, data: { completedAt: correct && !next.queue.slice(next.index).includes(current.wordId) ? new Date() : null } });
      if (p.phase === "review" && !independent && correct && !next.queue.slice(next.index).includes(current.wordId)) await tx.wordReviewQueue.deleteMany({ where: { childId: actor.id, wordId: current.wordId } });
      if (p.phase === "review") await tx.weeklyReviewWord.updateMany({ where: { taskId: task.id, wordId: current.wordId }, data: { completedAt: correct && !next.queue.slice(next.index).includes(current.wordId) ? new Date() : null } });
      if (p.phase === "review" && correct) delete reviewStrengthened[current.wordId];
      const final = p.phase === "new" ? next : taskPhaseDictation(task.dictation, task.words, "new");
      const review = p.phase === "review" ? next : taskPhaseDictation(task.dictation, task.words, "review");
      await tx.learningTask.update({ where: { id: task.id }, data: { dictation: { ...saved, ...final, review, reviewStrengthened } } });
      return {
        correct, complete: next.index === next.queue.length, extraReviews: updatedProgress.extraReviews,
        nextReviewDate: updatedProgress.reviewPaused ? null : dateKey(learningCalendarTime({ learningOffsetMs, learningPausedAt: null }, updatedProgress.nextReviewAt))
      };
    }
    if (action === "word.review") {
      const p = z.object({ taskId: id, wordId: id, remembered: z.boolean() }).parse(data), childId = await child(tx, actor);
      const taskWord = await tx.taskWord.findUnique({ where: { taskId_wordId: { taskId: p.taskId, wordId: p.wordId } }, include: { task: true, word: true } });
      if (actor.role !== "child" || !taskWord || taskWord.task.childId !== childId || taskWord.task.status !== "claimed") throw new UserError("只能学习自己领取的任务", 403);
      await assertWordNotRemoved(tx, childId, p.wordId);
      if (taskWord.kind !== "new") throw new UserError("历史复习请通过听写完成");
      const taskWords = await tx.taskWord.findMany({ where: { taskId: p.taskId }, orderBy: { id: "asc" } });
      if (!taskPhaseComplete(taskWord.task.dictation, taskWords, "review")) throw new UserError("请先完成昨日词和到期词听写，再学习新词");
      if (taskWord.result === "remembered") return { message: "该单词已完成" };
      await recordWordReview(tx, actor, taskWord, p.remembered);
      return { message: p.remembered ? "已记住，复习时间已安排" : "已加入加强复习，请再练习一次" };
    }
    if (action === "word.remove") {
      const p = z.object({ wordId: id }).strict().parse(data);
      const childId = await child(tx, actor);
      return removeLearnerWord(tx, childId, actor.id, p.wordId);
    }
    if (action === "word.save") {
      parent(actor);
      const p = z.object({ id: id.optional(), bookCode: z.string().max(100).optional(), term: z.string().trim().min(1).max(100).transform(s => s.toLowerCase()), meaning: z.string().trim().min(1).max(500), example: z.string().max(5000).default(""), phrases: z.string().max(4000).default(""), tags: z.string().max(200).default(""), phoneticUK: z.string().max(200).default(""), phoneticUS: z.string().max(200).default(""), grammar: z.string().max(3000).default(""), roots: z.string().max(3000).default(""), usageNotes: z.string().max(3000).default(""), synonyms: z.string().max(2000).default(""), antonyms: z.string().max(2000).default(""), collocations: z.string().max(3000).default(""), etymology: z.string().max(3000).default(""), studyCard: z.string().max(30000).optional() }).parse(data);
      const { id: wordId, ...values } = p;
      values.term = canonicalDocumentTerm(values.term, values.meaning);
      const automatic = phonetics(values.term, values);
      const existing = wordId ? await tx.word.findUniqueOrThrow({ where: { id: wordId } }) : null;
      if (existing && actor.role === "parent" && existing.bookCode !== `parent:${actor.id}` && !(existing.bookCode === "grammar" && existing.createdById === actor.id)) throw new UserError("只能编辑自己录入的单词", 403);
      const targetBook = existing?.bookCode ?? (actor.role === "parent" ? values.bookCode || `parent:${actor.id}` : values.bookCode || "grammar");
      if (actor.role === "parent" && targetBook !== `parent:${actor.id}` && !(targetBook === "grammar" && await tx.word.findFirst({ where: { bookCode: "grammar", createdById: actor.id } }))) throw new UserError("不能向其他家长的词库录入单词", 403);
      if (actor.role === "admin" && !["grammar", "ielts"].includes(targetBook) && !await tx.user.findFirst({ where: { id: targetBook.replace(/^parent:/, ""), role: "parent" } })) throw new UserError("目标词本不存在");
      const fields = { ...values, bookCode: targetBook, phoneticUK: values.phoneticUK || automatic.uk, phoneticUS: values.phoneticUS || automatic.us, phonetic: values.phoneticUK || automatic.uk || automatic.us };
      if ((!existing && actor.role === "admin") || existing?.status === "active" && ["term", "meaning", "grammar", "phoneticUK", "phoneticUS"].some(key => fields[key as keyof typeof fields] !== existing[key as keyof typeof existing])) assertDocumentPronunciationReady(values.term, targetBook, fields);
      const active = existing ? existing.status === "active" : actor.role === "admin";
      const pronunciation = active && targetBook === "grammar" ? pronunciationWriteFields(fields) : { pronunciationKey: "" };
      if (wordId) await tx.word.update({ where: { id: wordId }, data: { ...fields, ...pronunciation } });
      else await tx.word.create({ data: { ...fields, ...pronunciation, status: active ? "active" : "pending", createdById: actor.id, approvedById: active ? actor.id : undefined } });
      return { message: wordId ? "单词已更新" : "生词已录入，请审核后加入词库" };
    }
    if (action === "word.status") {
      parent(actor);
      const p = z.object({ id, status: z.enum(["active", "archived"]) }).parse(data);
      const target = await tx.word.findUniqueOrThrow({ where: { id: p.id } });
      if (actor.role === "parent" && target.bookCode !== `parent:${actor.id}` && !(target.bookCode === "grammar" && target.createdById === actor.id)) throw new UserError("只能管理自己录入的单词", 403);
      if (p.status === "active" && target.status !== "active") assertDocumentPronunciationReady(target.term, target.bookCode, target);
      await tx.word.update({ where: { id: p.id }, data: { status: p.status, ...(p.status === "active" && target.bookCode === "grammar" ? pronunciationWriteFields(target) : {}), approvedById: p.status === "active" ? actor.id : undefined } });
      // 未领取卡片可以调整；已经学习过的卡片保留历史。
      if (p.status === "archived") await tx.taskWord.deleteMany({ where: { wordId: p.id, task: { status: "available" } } });
      return { message: p.status === "active" ? "已审核加入词库" : "已归档，不再派发复习" };
    }
    if (action === "word.review-settings") {
      parent(actor);
      const p = z.object({ wordIds: z.array(id).min(1).max(1000), paused: z.boolean().optional(), intervalDays: z.number().int().min(1).max(MAX_REVIEW_INTERVAL_DAYS).nullable().optional(), extraReviews: z.number().int().min(0).max(1000).optional() }).strict().refine(v => v.paused !== undefined || v.intervalDays !== undefined || v.extraReviews !== undefined, "请选择要调整的设置").parse(data);
      const childId = await child(tx, actor);
      const wordIds = [...new Set(p.wordIds)];
      for (const wordId of wordIds) await assertWordNotRemoved(tx, childId, wordId);
      const progressRows = await tx.wordProgress.findMany({ where: { childId, wordId: { in: wordIds } } });
      if (progressRows.length !== wordIds.length) throw new UserError("只能调整当前孩子已学习的单词");
      const unscheduled: string[] = [];
      for (const progress of progressRows) {
        const paused = p.paused ?? progress.reviewPaused;
        const interval = p.intervalDays === undefined ? progress.reviewIntervalDays : p.intervalDays;
        const extra = p.extraReviews ?? progress.extraReviews;
        let nextReviewAt = progress.nextReviewAt;
        if (!paused) {
          if (p.intervalDays !== undefined) nextReviewAt = reviewDue(progress.passedCount, learningDate, interval);
          else if (progress.reviewPaused) nextReviewAt = dayEnd(dateKey(learningDate));
          if (extra > 0) nextReviewAt = strengthenedReviewDue(nextReviewAt, learningDate);
        }
        if (paused || nextReviewAt > dayEnd(dateKey(learningDate))) unscheduled.push(progress.wordId);
        if (!paused && nextReviewAt > dayEnd(dateKey(learningDate))) await tx.wordReviewQueue.upsert({
          where: { childId_wordId: { childId, wordId: progress.wordId } },
          create: { childId, wordId: progress.wordId, eligibleAt: nextReviewAt }, update: { eligibleAt: nextReviewAt }
        });
        else if (!paused) await advanceWaitingReview(tx, childId, progress.wordId, nextReviewAt);
        await tx.wordProgress.update({ where: { id: progress.id }, data: { reviewPaused: paused, reviewIntervalDays: interval, extraReviews: extra, needsPractice: p.extraReviews === undefined ? progress.needsPractice : extra > 0, nextReviewAt } });
      }
      if (unscheduled.length) await removeScheduledReviews(tx, childId, unscheduled);
      return { message: p.paused ? "已暂停自动复习，学习记录已保留" : p.paused === false ? "已恢复自动复习" : "复习强度已更新" };
    }
    if (action === "word.extra") {
      if (actor.role === "child" && !(await tx.user.findUnique({ where: { id: actor.id }, select: { selfStudy: true } }))?.selfStudy) parent(actor);
      const p = z.object({ wordIds: z.array(id).min(1).max(1000), count: z.number().int().min(1).max(30) }).parse(data);
      const childId = await child(tx, actor);
      const wordIds = [...new Set(p.wordIds)];
      for (const wordId of wordIds) await assertWordNotRemoved(tx, childId, wordId);
      const { readyToday, scheduledLater, paused } = await addReviewPractice(tx, childId, wordIds, p.count, learningDate);
      const schedule = [readyToday ? `今日排期 ${readyToday} 个词` : "", scheduledLater ? `后续排期 ${scheduledLater} 个词` : "", paused ? `${paused} 个词暂停中` : ""].filter(Boolean);
      return { message: `已为 ${wordIds.length} 个词各增加 ${p.count} 次加强复习。${schedule.join("，")}` };
    }
    if (action === "essay.save") {
      parent(actor);
      const p = z.object({ id: id.optional(), title: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(30000), active: z.boolean().default(true) }).parse(data);
      const { id: essayId, ...fields } = p;
      if (essayId) {
        const existing = await tx.essay.findUniqueOrThrow({ where: { id: essayId } });
        if (actor.role === "parent" && existing.createdById !== actor.id) throw new UserError("只能编辑自己录入的范文", 403);
        await tx.essay.update({ where: { id: essayId }, data: fields });
      }
      else await tx.essay.create({ data: { ...fields, createdById: actor.id } });
      return { message: "范文已保存" };
    }
    if (action === "assessment.self-start") {
      if (actor.role !== "child") throw new UserError("请使用孩子账号发起模拟自测", 403);
      const p = z.object({ count: z.number().int().min(20).max(5000).multipleOf(20) }).strict().parse(data);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`self-test:${actor.id}`}))`;
      const pending = await tx.assessment.findFirst({ where: { childId: actor.id, kind: SELF_TEST_KIND, status: "pending" } });
      if (pending) return pending;
      const learner = await tx.user.findUniqueOrThrow({ where: { id: actor.id } });
      const learned = await tx.wordProgress.findMany({ where: { childId: actor.id, word: { removals: { none: { childId: actor.id } }, status: "active", bookCode: { in: booksFor(learner) } } } });
      if (p.count > learned.length) throw new UserError(`已学单词只有 ${learned.length} 个；至少学满 20 个才能自测，请选择不超过已学数量的 20 的倍数`);
      const itemIds = sampleSelfTestWords(learned, p.count, learningDate);
      return tx.assessment.create({ data: { childId: actor.id, actorId: actor.id, kind: SELF_TEST_KIND, itemIds, dateKey: dateKey(learningDate) } });
    }
    if (action === "assessment.self-reward") {
      if (actor.role !== "child") throw new UserError("请使用孩子账号申请自测奖励", 403);
      const p = z.object({ id }).strict().parse(data);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`self-test-reward:${p.id}`}))`;
      const score = await eligibleSelfTest(tx, p.id, actor.id);
      const requestKey = `self-test-reward:${p.id}`;
      const existing = await tx.submission.findUnique({ where: { requestKey } });
      if (existing) return { ...existing, message: "这次自测已申请奖励，可在提交记录中查看审核状态" };
      const rule = await tx.rule.findUnique({ where: { code: SELF_TEST_RULE } });
      if (!rule?.active || rule.deletedAt) throw new UserError("模拟自测奖励规则已停用，仍可继续自测");
      const payload = { assessmentId: p.id };
      const submission = await tx.submission.create({ data: { childId: actor.id, submittedById: actor.id, requestKey, ruleCode: SELF_TEST_RULE, payload, rateSnapshot: { [SELF_TEST_RULE]: rule.rewardSeconds }, note: `模拟自测 ${score.total} 个词，正确率 ${score.percent}%` } });
      await tx.submissionAudit.create({ data: { submissionId: submission.id, actorId: actor.id, action: "submitted", after: payload } });
      return { ...submission, message: "奖励申请已提交，等待家长或管理员审核" };
    }
    if (action === "assessment.start") {
      parent(actor); const childId = await child(tx, actor);
      const p = z.object({ wordIds: z.array(id).min(1).max(5000).optional(), count: z.number().int().min(1).max(5000).optional() }).refine(v => Boolean(v.wordIds) !== Boolean(v.count), "请点选单词或指定随机抽查数量").parse(data);
      const learner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
      const learned = await tx.word.findMany({ where: { removals: { none: { childId } }, status: "active", bookCode: { in: booksFor(learner) }, progress: { some: { childId } } }, select: { id: true } });
      if (!learned.length) throw new UserError("尚无已背单词可以考核");
      let itemIds: string[];
      if (p.wordIds) {
        itemIds = [...new Set(p.wordIds)];
        const allowed = new Set(learned.map(w => w.id));
        if (itemIds.some(wordId => !allowed.has(wordId))) throw new UserError("只能抽查当前孩子已经学习的单词");
      } else {
        if (p.count! > learned.length) throw new UserError(`已学单词只有 ${learned.length} 个，请减少抽查数量`);
        const { randomInt } = await import("node:crypto");
        for (let i = learned.length - 1; i > 0; i--) { const j = randomInt(i + 1); [learned[i], learned[j]] = [learned[j], learned[i]]; }
        itemIds = learned.slice(0, p.count).map(w => w.id);
      }
      return tx.assessment.create({ data: { childId, actorId: actor.id, kind: "word_spelling", itemIds, dateKey: dateKey(learningDate) } });
    }
    if (action === "assessment.submit") {
      if (actor.role !== "child") throw new UserError("请学生登录后完成抽查", 403);
      const p = z.object({ id, answers: z.array(z.object({ wordId: id, answer: z.string().max(100) })).min(1).max(5000) }).parse(data);
      const a = await tx.assessment.findUniqueOrThrow({ where: { id: p.id } });
      if (a.childId !== actor.id || !["word_spelling", SELF_TEST_KIND].includes(a.kind)) throw new UserError("不能提交其他人的抽查", 403);
      if (a.status === "completed") return { message: "这次抽查已经提交，不会重复记录" };
      if (a.status !== "pending") throw new UserError("这次抽查已取消，请让家长重新发起", 409);
      const itemIds = a.itemIds as string[];
      if (p.answers.length !== itemIds.length || new Set(p.answers.map(v => v.wordId)).size !== itemIds.length || p.answers.some(v => !itemIds.includes(v.wordId))) throw new UserError("请完成全部抽查词后提交");
      const words = await tx.word.findMany({ where: { id: { in: itemIds } }, select: { id: true, term: true, meaning: true, grammar: true } });
      if (words.length !== itemIds.length) throw new UserError("有抽查词已不存在，请联系家长");
      const terms = new Map(words.map(w => [w.id, w.term]));
      const wordsById = new Map(words.map(w => [w.id, w]));
      const graded = p.answers.map(v => ({ wordId: v.wordId, answer: v.answer, correct: matchesWordSpelling(v.answer, wordsById.get(v.wordId)!) }));
      await markWordStudyDay(tx, actor.id, learningDate);
      const forgotten = graded.filter(v => !v.correct).map(v => v.wordId);
      if (forgotten.length) {
        if (a.kind !== SELF_TEST_KIND) {
          const rule = await tx.rule.findUniqueOrThrow({ where: { code: "en_word_forgot" } });
          if (!rule.active) throw new UserError("单词抽查扣减规则已停用，请联系管理员");
          await tx.ledgerEntry.createMany({ data: forgotten.map(wordId => ({ childId: actor.id, deltaSeconds: rule.rewardSeconds, ruleCode: rule.code, ruleName: rule.name, type: "assessment", reason: `单词抽查：${terms.get(wordId)} 拼写错误`, rawInput: { wordId, assessmentId: a.id }, sourceKey: `assessment:${a.id}:${wordId}`, actorId: actor.id, registeredById: a.actorId })) });
        }
        await addReviewPractice(tx, actor.id, forgotten, 1, learningDate, true);
        await tx.reviewLog.createMany({ data: forgotten.map(wordId => ({ wordId, childId: actor.id, actorId: actor.id, learningAt: learningDate, outcome: a.kind === SELF_TEST_KIND ? "self_test_forgotten" : "assessment_forgotten" })) });
      }
      await tx.assessment.update({ where: { id: a.id }, data: { status: "completed", forgottenIds: forgotten, answers: graded } });
      return { message: `${a.kind === SELF_TEST_KIND ? "自测" : "抽查"}完成：答对 ${graded.length - forgotten.length} 个，答错 ${forgotten.length} 个${a.kind === SELF_TEST_KIND ? (forgotten.length ? "，不扣时长，错词已加强复习" : "，不扣时长") : ""}。` };
    }
    if (action === "assessment.words") {
      parent(actor);
      const p = z.object({ id, forgottenIds: z.array(id).max(10) }).parse(data);
      const a = await tx.assessment.findUniqueOrThrow({ where: { id: p.id } });
      if (a.status === "completed") return { message: "本次考核已经记录，不会重复扣减" };
      if (a.status !== "pending") throw new UserError("这次抽查已取消，请重新发起", 409);
      if (a.kind !== "word" || (actor.role !== "admin" && a.actorId !== actor.id)) throw new UserError("只能完成自己的单词考核", 403);
      learningDate = await learnerClock(tx, a.childId, true);
      const items = a.itemIds as string[], forgotten = [...new Set(p.forgottenIds)];
      if (forgotten.some(w => !items.includes(w))) throw new UserError("扣减项目不属于本次抽查");
      const rule = await tx.rule.findUniqueOrThrow({ where: { code: "en_word_forgot" } });
      if (!rule.active) throw new UserError("该规则已停用");
      const learner = await tx.user.findUniqueOrThrow({ where: { id: a.childId } });
      await syncReviewCalendar(tx, a.childId, learner, dateKey(learningDate));
      for (const wordId of forgotten) await assertWordNotRemoved(tx, a.childId, wordId);
      if (forgotten.length) await addReviewPractice(tx, a.childId, forgotten, 1, learningDate, true);
      for (const wordId of forgotten) {
        const word = await tx.word.findUniqueOrThrow({ where: { id: wordId } });
        await ledger(tx, actor, { childId: a.childId, code: rule.code, seconds: rule.rewardSeconds, type: "assessment", reason: `单词考核：${word.term} 未完全记住`, raw: { wordId, assessmentId: a.id }, sourceKey: `assessment:${a.id}:${wordId}` });
        await tx.reviewLog.create({ data: { wordId, childId: a.childId, actorId: actor.id, learningAt: learningDate, outcome: "assessment_forgotten" } });
      }
      await tx.assessment.update({ where: { id: a.id }, data: { status: "completed", forgottenIds: forgotten } });
      return { message: `考核已保存，${forgotten.length} 个单词已加强复习` };
    }
    if (action === "assessment.essay") {
      parent(actor); const p = z.object({ essayId: id, reason }).parse(data), childId = await child(tx, actor);
      const essay = await tx.essay.findUniqueOrThrow({ where: { id: p.essayId } });
      if (!(await essayOwners(tx, childId)).includes(essay.createdById)) throw new UserError("不能考核其他家庭的范文", 403);
      const essayProgress = await tx.essayProgress.findUnique({ where: { childId_essayId: { childId, essayId: essay.id } } });
      if (!essayProgress?.rewardGrantedAt) throw new UserError("只能考核已经背诵通过的范文");
      const rule = await tx.rule.findUniqueOrThrow({ where: { code: "en_essay_forgot" } });
      if (!rule.active) throw new UserError("该规则已停用");
      const sourceKey = `essay-check:${childId}:${essay.id}:${dateKey()}`;
      if (await tx.ledgerEntry.findUnique({ where: { sourceKey } })) throw new UserError("今天已经检查并扣减过这篇范文");
      await ledger(tx, actor, { childId, code: rule.code, seconds: rule.rewardSeconds, type: "assessment", reason: p.reason, raw: { essayId: essay.id, title: essay.title }, sourceKey });
      await tx.essayProgress.update({ where: { childId_essayId: { childId, essayId: essay.id } }, data: { needsRecite: true } });
      return { message: "已登记扣减，范文标记为需要重背" };
    }
    if (action === "weekly.auto-claim") {
      const p = z.object({ enabled: z.boolean() }).strict().parse(data);
      await setWeeklyBonusAutoClaim(tx, await child(tx, actor), p.enabled, actor.id);
      return { message: p.enabled ? "已开启每周五15:00自动领取" : "已关闭每周自动领取，重新打开后恢复" };
    }
    if (action === "weekly.confirm") {
      throw new UserError("每周奖励已改为自动领取，请在每周结算页打开自动领取开关");
    }
    if (action === "ledger.void") {
      admin(actor); const p = z.object({ id, reason }).parse(data);
      const entry = await tx.ledgerEntry.findUniqueOrThrow({ where: { id: p.id }, include: { reversal: true, submission: true } });
      if (entry.reversal || entry.reversesEntryId) throw new UserError("该流水已作废或属于冲销记录");
      const related = entry.submissionId ? await tx.ledgerEntry.findMany({ where: { submissionId: entry.submissionId, reversesEntryId: null, reversal: null } }) : [entry];
      if (entry.ruleCode === "math_preview") {
        const latest = await tx.ledgerEntry.findFirst({ where: { childId: entry.childId, ruleCode: "math_preview", reversesEntryId: null, reversal: null }, orderBy: { createdAt: "desc" } });
        if (latest?.id !== entry.id) throw new UserError("为保证余数准确，请先从最近的数学学习记录开始作废");
        const raw = entry.rawInput as Record<string, number>;
        await tx.mathCarry.update({ where: { childId: entry.childId }, data: { seconds: raw.carryBefore ?? 0 } });
      }
      const exam = entry.submissionId ? await tx.exam.findUnique({ where: { submissionId: entry.submissionId } }) : null;
      if (exam) {
        const rewards = await tx.examReward.findMany({ where: { OR: [{ firstExamId: exam.id }, { secondExamId: exam.id }] } });
        for (const award of rewards) {
          if (!related.some(e => e.id === award.ledgerEntryId)) {
            const affected = await tx.ledgerEntry.findUniqueOrThrow({ where: { id: award.ledgerEntryId } });
            related.push(affected);
          }
        }
        await tx.exam.update({ where: { id: exam.id }, data: { active: false } });
        await tx.examReward.deleteMany({ where: { ledgerEntryId: { in: related.map(e => e.id) } } });
      }
      for (const e of related) await ledger(tx, actor, { childId: e.childId, code: e.ruleCode, seconds: -e.deltaSeconds, type: "reversal", reason: p.reason, raw: { originalEntryId: e.id }, reversesEntryId: e.id, registeredById: e.registeredById });
      if (entry.submissionId) {
        const s = entry.submission!;
        await tx.submission.update({ where: { id: s.id }, data: { status: "voided" } });
        await tx.submissionAudit.create({ data: { submissionId: s.id, actorId: actor.id, action: "voided", reason: p.reason } });
        // 一次性奖励标记保留，避免作废后反复领取；重新补偿使用有理由的管理员调整。
      }
      return { message: `已新增 ${related.length} 条反向流水，原记录完整保留` };
    }
    if (action === "ledger.adjust") {
      admin(actor); const p = z.object({ minutes: z.number().int().min(-100000).max(100000).refine(n => n !== 0), reason, requestKey: id }).parse(data), childId = await child(tx, actor);
      if (await tx.ledgerEntry.findUnique({ where: { sourceKey: `adjust:${p.requestKey}` } })) return { message: "调整已记录" };
      await ledger(tx, actor, { childId, code: "admin_adjustment", seconds: p.minutes * 60, type: "adjustment", reason: p.reason, raw: { minutes: p.minutes }, sourceKey: `adjust:${p.requestKey}` });
      return { message: "管理员调整已写入流水" };
    }
    if (action === "user.create") {
      admin(actor); const p = z.object({ username: z.string().trim().min(2).max(50).regex(/^[A-Za-z0-9_@.\-]+$/), name: z.string().trim().min(1).max(30), password: passwordSchema, role: z.enum(["parent", "child"]), parentId: id.optional(), selfStudy: z.boolean().default(false), wordSource: z.enum(["family", "grammar", "ielts", "parent"]).default("family"), sourceParentId: id.optional() }).parse(data);
      const parentId = p.role === "child" ? p.parentId ?? (!p.selfStudy ? (await tx.user.findFirst({ where: { role: "parent", active: true }, orderBy: { createdAt: "asc" } }))?.id : undefined) : undefined;
      if (p.role === "child" && !p.selfStudy && !parentId) throw new UserError("需要指定家长，或启用自主学习模式");
      if (parentId && !await tx.user.findFirst({ where: { id: parentId, role: "parent", active: true } })) throw new UserError("家长账号不存在");
      if (p.wordSource === "parent" && (!p.sourceParentId || !await tx.user.findFirst({ where: { id: p.sourceParentId, role: "parent", active: true } }))) throw new UserError("请选择有效的家长词本");
      await tx.user.create({ data: { username: p.username, name: p.name, role: p.role, passwordHash: await hash(p.password, 12), parentId, selfStudy: p.role === "child" && p.selfStudy, wordSource: p.role === "child" ? p.wordSource : "family", sourceParentId: p.role === "child" ? p.sourceParentId : null } });
      return { message: "账号已创建" };
    }
    if (action === "user.update") {
      admin(actor); const p = z.object({ id, name: z.string().trim().min(1).max(30), active: z.boolean(), password: passwordSchema.optional(), parentId: id.nullable().optional(), selfStudy: z.boolean().optional(), wordSource: z.enum(["family", "grammar", "ielts", "parent"]).optional(), sourceParentId: id.nullable().optional() }).parse(data);
      const user = await tx.user.findUniqueOrThrow({ where: { id: p.id } });
      if (user.role === "admin" && !p.active) throw new UserError("不能停用唯一管理员");
      if (user.role === "parent" && !p.active && await tx.user.count({ where: { role: "child", active: true, parentId: user.id, selfStudy: false } })) throw new UserError("请先将孩子转给其他家长，或启用自主学习");
      const nextParent = p.parentId === undefined ? user.parentId : p.parentId;
      const nextSelf = p.selfStudy ?? user.selfStudy;
      const nextSource = p.wordSource ?? user.wordSource;
      const nextSourceParent = p.sourceParentId === undefined ? user.sourceParentId : p.sourceParentId;
      if (user.role === "child" && !nextSelf && !nextParent) throw new UserError("需要指定家长，或启用自主学习模式");
      if (nextParent && !await tx.user.findFirst({ where: { id: nextParent, role: "parent", active: true } })) throw new UserError("家长账号不存在");
      if (user.role === "child" && nextSource === "parent" && (!nextSourceParent || !await tx.user.findFirst({ where: { id: nextSourceParent, role: "parent", active: true } }))) throw new UserError("请选择有效的家长词本");
      await tx.user.update({ where: { id: p.id }, data: { name: p.name, active: p.active, parentId: user.role === "child" ? nextParent : undefined, selfStudy: user.role === "child" ? nextSelf : undefined, wordSource: user.role === "child" ? nextSource : undefined, sourceParentId: user.role === "child" ? nextSourceParent : undefined, passwordHash: p.password ? await hash(p.password, 12) : undefined } });
      if (user.role === "child" && (user.wordSource !== nextSource || user.parentId !== nextParent || user.sourceParentId !== nextSourceParent)) await tx.taskWord.deleteMany({ where: { task: { childId: user.id, status: "available" } } });
      if (!p.active || p.password) await tx.session.deleteMany({ where: { userId: p.id } });
      return { message: "账号已更新" };
    }
    if (action === "invite.create") {
      admin(actor); const p = z.object({ days: z.number().int().min(1).max(30).default(7) }).parse(data ?? {});
      const token = newToken();
      await tx.invite.create({ data: { tokenHash: tokenHash(token), createdById: actor.id, expiresAt: new Date(Date.now() + p.days * 86400000) } });
      return { token, message: "家长邀请码已生成，请妥善分享" };
    }
    if (action === "invite.revoke") { admin(actor); const p = z.object({ id }).parse(data); await tx.invite.update({ where: { id: p.id }, data: { expiresAt: new Date(0) } }); return { message: "邀请码已关闭" }; }
    if (action === "rule.update") {
      admin(actor); const p = z.object({ code: id, name: z.string().trim().min(1).max(100), rewardSeconds: z.number().int().min(-36000000).max(36000000).refine(n => n !== 0), active: z.boolean(), category: z.string().trim().min(1).max(60).optional(), description: z.string().trim().max(500).optional(), inputKind: z.enum(["minutes", "count", "fixed"]).optional() }).parse(data);
      const r = await tx.rule.findUniqueOrThrow({ where: { code: p.code } });
      if (r.code.startsWith("homework_")) throw new UserError("作业奖励按孩子独立设置，请在完成作业页面的作业设置中调整");
      const negative = ["coding_spend", "en_word_forgot", "en_essay_forgot"].includes(r.code);
      if (!r.custom && (negative ? p.rewardSeconds >= 0 : p.rewardSeconds <= 0)) throw new UserError(negative ? "扣减规则必须为负值" : "奖励规则必须为正值");
      await tx.rule.update({ where: { code: p.code }, data: { name: p.name, rewardSeconds: p.rewardSeconds, active: p.active, category: r.custom ? p.category : undefined, description: r.custom ? p.description : undefined, inputKind: r.custom ? p.inputKind : undefined, deletedAt: p.active ? null : undefined } });
      return { message: "系数已更新；已提交记录保留提交时的系数，历史流水不变" };
    }
    if (action === "rule.create") {
      admin(actor); const p = z.object({ name: z.string().trim().min(1).max(100), category: z.string().trim().min(1).max(60), description: z.string().trim().max(500).default(""), inputKind: z.enum(["minutes", "count", "fixed"]), rewardSeconds: z.number().int().min(-36000000).max(36000000).refine(n => n !== 0) }).parse(data);
      const { randomUUID } = await import("node:crypto");
      await tx.rule.create({ data: { code: `custom_${randomUUID().replaceAll("-", "")}`, ...p, custom: true } });
      return { message: "记录项目已创建" };
    }
    if (action === "rule.delete") {
      admin(actor); const p = z.object({ code: id }).parse(data);
      const rule = await tx.rule.findUniqueOrThrow({ where: { code: p.code } });
      if (!rule.custom) throw new UserError("内置项目可停用，不能删除");
      await tx.rule.update({ where: { code: p.code }, data: { active: false, deletedAt: new Date() } });
      return { message: "项目已移除，历史记录仍可查看" };
    }
    throw new UserError("未知操作");
  });
  if ((action === "submission.create" || action === "submission.resubmit" || action.startsWith("math.")) && actor.role === "child") {
    const learner = await db.user.findUnique({ where: { id: actor.id }, select: { selfStudy: true } });
    const submission = result as { id?: string; status?: string; rewardSubmissionId?: string | null };
    const submissionId = action.startsWith("math.") ? submission.rewardSubmissionId : submission.id;
    const saved = submissionId ? await db.submission.findUnique({ where: { id: submissionId }, select: { ruleCode: true, status: true } }) : null;
    if (learner?.selfStudy && saved?.ruleCode !== SELF_TEST_RULE && saved?.ruleCode !== HOMEWORK_RULE && submissionId && saved?.status === "pending") {
      try { await executeAction(actor, { action: "submission.approve", data: { id: submissionId } }); }
      catch (error) {
        // 末题重试可能同时到达；另一请求已完成入账时，将本次也作为成功返回。
        if ((await db.submission.findUnique({ where: { id: submissionId }, select: { status: true } }))?.status !== "approved") throw error;
      }
      return { ...submission, ...(action.startsWith("math.") ? {} : { status: "approved" }), message: "已自动记录，无需家长审核" };
    }
  }
  return result;
}

export async function getSnapshot(actor: Actor) {
  const children = await db.user.findMany({ where: { role: "child", active: true, ...(actor.role === "child" ? { id: actor.id } : actor.role === "parent" ? { parentId: actor.id } : {}) }, select: { id: true, name: true, parentId: true, selfStudy: true, wordSource: true, sourceParentId: true, learningPausedAt: true, learningOffsetMs: true }, orderBy: { createdAt: "asc" } });
  const childUser = children.find(c => c.id === actor.selectedChildId) ?? children[0] ?? null;
  if (childUser) await ensureTasks(childUser.id);
  const effective = childUser ? learningNow(childUser) : new Date();
  const learningClock = childUser ? { paused: Boolean(childUser.learningPausedAt), pausedAt: childUser.learningPausedAt, effectiveAt: effective.toISOString() } : null;
  const childId = childUser?.id ?? "missing";
  const dailyReviews = childUser ? await transaction(async tx => (await planDailyReviews(tx, childId, booksFor(childUser))).summary) : null;
  const weeklyWords = childUser ? await syncWeeklyWordGoals(childId) : null;
  const weeklyBonus = childUser ? await syncWeeklyBonus(childId) : null;
  const weeklyReviews = childUser ? await transaction(async tx => {
    const tasks = await tx.learningTask.findMany({ where: { childId, kind: "review", slot: 6, OR: [{ weekKey: weekKey(effective) }, { status: "claimed" }] } });
    const summaries: Record<string, WeeklyReviewInfo> = {};
    for (const task of tasks) {
    const coverage = task.weeklyReviewPreparedAt ? await weeklyReviewProgress(tx, task.id, childId, booksFor(childUser)) : null;
    const candidates = coverage ? [] : await weeklyReviewCandidates(tx, childId, booksFor(childUser), task.weekKey, dateKey(effective));
    const rows = coverage ? await tx.weeklyReviewWord.findMany({ where: { taskId: task.id, completedAt: null, word: { removals: { none: { childId } }, status: "active", bookCode: { in: booksFor(childUser) }, progress: { some: { childId, reviewPaused: false } } } }, select: { wordId: true } }) : candidates.filter(c => !c.completedAt);
    const admissions = await tx.dailyWordReview.findMany({ where: { childId, dateKey: dateKey(effective) }, select: { wordId: true } });
    const admitted = new Set(admissions.map(a => a.wordId));
    const postponed = new Set((await tx.wordReviewQueue.findMany({ where: { childId, eligibleAt: { gt: dayEnd(dateKey(effective)) } }, select: { wordId: true } })).map(w => w.wordId));
    const ready = rows.filter(w => !postponed.has(w.wordId));
    const readyCount = isIndependentWeeklyReview(task) ? ready.length : ready.filter(w => admitted.has(w.wordId)).length + Math.min(Math.max(0, 200 - admitted.size), ready.filter(w => !admitted.has(w.wordId)).length);
    const rate = await tx.rule.findUnique({ where: { code: WEEKLY_REVIEW_RULE } });
    const submitted = task.submissionId ? await tx.submission.findUnique({ where: { id: task.submissionId }, select: { rateSnapshot: true } }) : null;
    const snapshotRate = (submitted?.rateSnapshot as Record<string, unknown> | null)?.[WEEKLY_REVIEW_RULE];
    const rewardSeconds = weeklyReviewRewardRate(snapshotRate, rate?.active && !rate.deletedAt ? rate.rewardSeconds : 0, dateKey(), isIndependentWeeklyReview(task));
    const credited = candidates.filter(c => c.completedAt).length;
    summaries[task.id] = { taskId: task.id, previousWeekKey: addDays(task.weekKey, -7), total: coverage?.total ?? candidates.length, completed: coverage?.completed ?? credited, remaining: coverage?.remaining ?? candidates.length - credited, readyCount, rewardSeconds };
    }
    return summaries;
  }) : {};
  const weeklyReview = Object.values(weeklyReviews).find(info => info.taskId && info.previousWeekKey === addDays(weekKey(effective), -7)) ?? null;
  const bookCodes = childUser ? booksFor(childUser) : ["grammar"];
  const pronunciationWarnings = childUser ? await db.word.findMany({ where: { removals: { none: { childId } }, bookCode: { in: bookCodes }, status: "pending", progress: { some: { childId } } }, select: { id: true, term: true } }) : [];
  const visibleBooks = actor.role === "parent" ? [...new Set([...bookCodes, `parent:${actor.id}`])] : bookCodes;
  const wordScope = visibleBooks.includes("ielts") ? { OR: [
    { bookCode: { in: visibleBooks.filter(code => code !== "ielts") } },
    { bookCode: "ielts", OR: [{ progress: { some: { childId } } }, { taskWords: { some: { task: { childId, status: { not: "completed" as const } } } } }] }
  ] } : { bookCode: { in: visibleBooks } };
  const homework = childUser ? await homeworkSnapshot(childId) : null;
  const results = await Promise.all([
    db.user.findMany({ where: actor.role === "child" ? { id: actor.id } : actor.role === "parent" ? { OR: [{ id: actor.id }, { parentId: actor.id }] } : {}, select: { id: true, name: true, role: true, username: true, active: true, parentId: true, selfStudy: true, wordSource: true, sourceParentId: true, learningPausedAt: true, learningOffsetMs: true, createdAt: true }, orderBy: { createdAt: "asc" } }),
    db.rule.findMany({ orderBy: { code: "asc" } }),
    db.ledgerEntry.findMany({ where: { childId }, include: { reversal: { select: { id: true } } }, orderBy: { createdAt: "desc" } }),
    db.submission.findMany({ where: { childId, ...(actor.role === "child" ? { submittedById: actor.id } : {}) }, orderBy: { createdAt: "desc" } }),
    db.word.findMany({ where: { removals: { none: { childId } }, ...wordScope, ...(actor.role === "child" ? { status: "active" as const } : {}) }, include: { progress: { where: { childId } } }, orderBy: { entryOrder: "asc" } }),
    db.essay.findMany({ where: { createdById: { in: [actor.role === "admin" ? actor.id : (await db.user.findFirstOrThrow({ where: { role: "admin" }, select: { id: true } })).id, ...(childUser?.parentId ? [childUser.parentId] : actor.role === "parent" ? [actor.id] : [])] }, ...(actor.role === "child" ? { active: true } : {}) }, include: { progress: { where: { childId } } }, orderBy: { createdAt: "desc" } }),
    db.learningTask.findMany({ where: { childId, OR: [{ weekKey: weekKey(effective) }, { status: { in: ["claimed", "pending", "completed"] } }] }, include: { words: { where: { word: { removals: { none: { childId } } } }, include: { word: true }, orderBy: { id: "asc" } } }, orderBy: [{ weekKey: "asc" }, { slot: "asc" }] }),
    db.mathCarry.findUnique({ where: { childId } }),
    actor.role === "admin" ? db.invite.findMany({ select: { id: true, expiresAt: true, usedById: true, createdAt: true }, orderBy: { createdAt: "desc" } }) : Promise.resolve([]),
    db.assessment.findMany({ where: { childId, ...(actor.role === "child" ? { kind: { in: ["word_spelling", SELF_TEST_KIND] } } : actor.role === "admin" ? {} : { OR: [{ actorId: actor.id }, { kind: SELF_TEST_KIND }] }) }, orderBy: { createdAt: "desc" } }),
    db.exam.findMany({ where: { childId }, orderBy: { examDate: "desc" } }),
    db.submissionAudit.findMany({ where: { submissionId: { in: (await db.submission.findMany({ where: { childId }, select: { id: true } })).map(s => s.id) } }, orderBy: { createdAt: "desc" } }),
    actor.role !== "child" ? db.reviewLog.findMany({ where: { childId }, orderBy: { createdAt: "desc" }, take: 300 }) : Promise.resolve([]),
    db.oiKnowledgePoint.findMany({ where: visibleOiPoints(childId), include: { progress: { where: { childId } } }, orderBy: [{ position: "asc" }, { id: "asc" }] }),
    mistakesOn(db, childId, addDays(dateKey(effective), -1)),
    db.oiNote.findMany({ where: { childId, deletedAt: null }, orderBy: { updatedAt: "desc" }, select: { id: true, pointId: true, title: true, updatedAt: true, version: true } }),
    db.assessment.findMany({ where: { childId, status: "completed", kind: { in: ["word_spelling", SELF_TEST_KIND] } }, select: { answers: true } })
  ]);
  const [users, rules, entries, submissions, wordRows, essayRows, tasks, carry, invites, assessments, exams, audits, reviewLogs, oiRows, yesterdayMistakes, oiNotes, wordTests] = results;
  // 学习统计覆盖该孩子的所有已完成测验，不受测验发起人列表的管理权限筛选影响。
  const wordTestStats: Record<string, { attempts: number; correct: number }> = {};
  const visibleWordIds = new Set(wordRows.map(w => w.id));
  for (const test of wordTests) for (const answer of (test.answers ?? []) as { wordId: string; correct: boolean }[]) {
    if (!visibleWordIds.has(answer.wordId)) continue;
    const total = wordTestStats[answer.wordId] ?? { attempts: 0, correct: 0 };
    total.attempts++; total.correct += Number(answer.correct); wordTestStats[answer.wordId] = total;
  }
  const oiPoints = oiRows.map(({ progress, ownerChildId, ...point }) => ({ ...point, custom: ownerChildId !== null, queuePosition: progress[0]?.queuePosition ?? null, completed: progress[0]?.completed ?? false, completedAt: progress[0]?.completedAt ?? null, imported: progress[0]?.imported ?? false }));
  const words = wordRows.map(({ progress, ...word }) => ({ ...word, progress: progress[0] ? { ...progress[0], mistakenYesterday: yesterdayMistakes.has(word.id), nextReviewCalendarAt: learningCalendarTime(childUser!, progress[0].nextReviewAt).toISOString() } : null, rewardGrantedAt: progress[0]?.rewardGrantedAt ?? null }));
  const essays = essayRows.map(({ progress, ...essay }) => ({ ...essay, rewardGrantedAt: progress[0]?.rewardGrantedAt ?? null, needsRecite: progress[0]?.needsRecite ?? false }));
  const displayIds = [...new Set([actor.id, ...entries.flatMap(e => [e.actorId, e.registeredById]), ...submissions.flatMap(s => [s.submittedById, ...(s.reviewedById ? [s.reviewedById] : [])]), ...audits.map(a => a.actorId), ...(homework?.audits.map(a => a.actorId) ?? [])])];
  const displayUsers = await db.user.findMany({ where: { id: { in: displayIds } }, select: { id: true, name: true } });
  const names = Object.fromEntries(displayUsers.map(u => [u.id, u.name]));
  const week = weekKey(), weekly = entries.find(e => e.sourceKey === `weekly:${childId}:${week}`);
  const learningTotals = childUser ? { ...await vocabularyTotals(childId, bookCodes), codingSeconds: codingUsageSeconds(entries) } : null;
  const visibleTasks = tasks.map(task => isWeeklyOnlyNewTask(task) && ["available", "claimed"].includes(task.status) ? { ...task, words: requiredLearningWords(task) } : task);
  const math = childUser ? await transaction(tx => mathSnapshot(tx, childId)) : null;
  const mathTest = actor.role === "admin" ? await transaction(tx => mathSnapshot(tx, actor.id)) : null;
  if (mathTest) {
    for (const stages of [mathTest.stages, mathTest.fraction.stages, mathTest.equation.stages, ...mathTest.curriculum.map(topic => topic.stages)]) {
      for (const stage of stages) stage.unlocked = true;
    }
  }
  return JSON.parse(JSON.stringify({ pronunciationWarnings, math, mathTest, actor: { id: actor.id, name: actor.name, role: actor.role }, child: childUser, children, names, users, rules, entries, submissions, words, essays, tasks: visibleTasks, oiPoints, oiNotes, homework, weeklyWords, weeklyReview, weeklyReviews, dailyReviews, wordTestStats, learningTotals, carrySeconds: carry?.seconds ?? 0, invites, assessments, exams, audits, reviewLogs, today: dateKey(), weekKey: week, learningToday: dateKey(effective), learningWeekKey: weekKey(effective), learningClock, weekly: { claimed: Boolean(weekly), available: new Date() >= weeklyRelease(), releaseAt: weeklyRelease(), autoClaimEnabled: weeklyBonus?.enabled ?? true, nextClaimAt: weeklyBonus?.enabled ? weeklyRelease(weeklyBonus.nextWeekKey).toISOString() : null } })) as Snapshot;
}

export type WeeklyReviewInfo = { taskId: string; previousWeekKey: string; total: number; completed: number; remaining: number; readyCount: number; rewardSeconds: number };

export type Snapshot = {
  math: MathData | null;
  mathTest?: MathData | null;
  mathTesting?: boolean;
  homework?: HomeworkData | null;
  actor: Actor; child: { id: string; name: string; parentId: string | null; selfStudy: boolean; wordSource: string; sourceParentId: string | null } | null;
  children: { id: string; name: string; parentId: string | null; selfStudy: boolean; wordSource: string; sourceParentId: string | null }[];
  learningToday?: string; learningWeekKey?: string; learningClock?: { paused: boolean; pausedAt: string | null; effectiveAt: string } | null;
  names: Record<string, string>;
  users: { id: string; name: string; role: Role; username: string; active: boolean; parentId: string | null; selfStudy: boolean; wordSource: string; sourceParentId: string | null; learningPausedAt?: string | null; learningOffsetMs?: number; createdAt: string }[];
  rules: { code: string; name: string; category: string; rewardSeconds: number; description: string; active: boolean; onceOnly: boolean; inputKind: string; custom: boolean; deletedAt: string | null }[];
  wordTestStats?: Record<string, { attempts: number; correct: number }>;
  learningTotals: (Awaited<ReturnType<typeof vocabularyTotals>> & { codingSeconds: number }) | null;
  pronunciationWarnings?: { id: string; term: string }[];
  dailyReviews?: { mode?: "ebbinghaus"; todayDue?: number; overdue?: number; limit: number; scheduled: number; completed: number; remaining: number; deferred: number; due: number } | null;
  entries: { id: string; childId: string; deltaSeconds: number; ruleCode: string; ruleName: string; type: string; reason: string; rawInput: Record<string, unknown>; sourceKey: string | null; actorId: string; registeredById: string; submissionId: string | null; reversesEntryId: string | null; reversal: { id: string } | null; createdAt: string }[];
  submissions: { id: string; childId: string; submittedById: string; ruleCode: string; payload: Record<string, unknown>; note: string; status: string; rejectionReason: string | null; reviewedById: string | null; createdAt: string; reviewedAt: string | null }[];
  words: { id: string; createdAt: string; entryOrder: number; createdById: string; bookCode: string; term: string; phoneticUK: string; phoneticUS: string; phonetic: string; meaning: string; example: string; phrases: string; tags: string; grammar: string; roots: string; usageNotes: string; synonyms: string; antonyms: string; collocations: string; etymology: string; sourceNotes?: string; studyCard?: string; status: string; rewardGrantedAt: string | null; progress: { mistakenYesterday?: boolean; passedCount: number; reviewCount: number; forgottenCount: number; extraReviews: number; reviewPaused: boolean; reviewIntervalDays: number | null; dictationAttempts: number; dictationCorrect: number; lastDictationAt: string | null; nextReviewAt: string; nextReviewCalendarAt?: string; firstLearnedAt: string; lastReviewedAt: string | null; needsPractice: boolean } | null }[];
  essays: { id: string; title: string; body: string; active: boolean; createdById: string; rewardGrantedAt: string | null; needsRecite: boolean }[];
  tasks: { id: string; kind: string; slot: number; status: string; weekKey: string; scheduledDate: string; claimedDate: string | null; completedAt: string | null; studiedAt: string | null; dictation: TaskDictationState | null; words: { id: string; wordId: string; kind: string; result: string | null; word: { id: string; term: string; meaning: string; example: string; phrases: string; grammar: string; roots: string; usageNotes: string; synonyms: string; antonyms: string; collocations: string; etymology: string; sourceNotes?: string; studyCard?: string; phoneticUK: string; phoneticUS: string } }[]; submissionId: string | null }[];
  carrySeconds: number; today: string; weekKey: string;
  weekly: { claimed: boolean; available: boolean; releaseAt: string; autoClaimEnabled: boolean; nextClaimAt: string | null };
  weeklyReview?: WeeklyReviewInfo | null;
  weeklyReviews?: Record<string, WeeklyReviewInfo>;
  weeklyWords: Awaited<ReturnType<typeof syncWeeklyWordGoals>> | null;
  oiNotes: { id: string; title: string; pointId: string | null; updatedAt: string; version: number }[];
  oiPoints: { custom: boolean; queuePosition: number | null; id: string; stageCode: string; stageName: string; topicNumber: number; topicTitle: string; content: string; position: number; sourceRow: number; completed: boolean; completedAt: string | null; imported: boolean }[];
  invites: { id: string; expiresAt: string; usedById: string | null; createdAt: string }[];
  assessments: { id: string; kind: string; itemIds: string[]; forgottenIds: string[] | null; answers: { wordId: string; answer: string; correct: boolean }[] | null; status: string; dateKey: string; actorId: string; createdAt: string }[];
  exams: { id: string; score: number; kind: string; examDate: string; description: string; active: boolean }[];
  audits: { id: string; submissionId: string; actorId: string; action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; reason: string; createdAt: string }[];
  reviewLogs: { id: string; wordId: string; outcome: string; createdAt: string; actorId: string }[];
};
