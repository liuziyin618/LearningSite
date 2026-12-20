import { learningNow, learningCalendarTime } from "./learning-clock";
import { db, transaction, type Tx } from "./db";
import { addDays, dayStart, weekKey } from "./time";
import { firstWordGoalWeek, weeklyWordTarget } from "./weekly-word-policy";
import { syncWordEarlyBonusTx } from "./weekly-word-early-bonus";

async function progress(tx: Tx, childId: string, key: string) {
  const tasks = await tx.learningTask.findMany({
    where: { childId, kind: "new", OR: [{ learningStudiedAt: { gte: dayStart(key), lt: dayStart(addDays(key, 7)) } }, { learningStudiedAt: null, studiedAt: { gte: dayStart(key), lt: dayStart(addDays(key, 7)) } }] },
    select: { words: { where: { kind: "new" }, select: { wordId: true } } }
  });
  const words = new Set(tasks.flatMap(task => task.words.map(word => word.wordId)));
  return { completedWords: words.size, completedTasks: tasks.filter(task => task.words.length > 0).length };
}

// 页面、提交和定时任务共用同一事务，重复或并发运行不重复奖惩。
export async function syncWeeklyWordGoals(childId: string, now = new Date()) {
  return transaction(tx => syncWeeklyWordGoalsTx(tx, childId, now));
}

export async function syncWeeklyWordGoalsTx(tx: Tx, childId: string, now = new Date()) {
    const learner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
    const currentWeek = weekKey(learningNow(learner, now)), startsAt = firstWordGoalWeek(learner.createdAt);
    const rate = await tx.rule.findUniqueOrThrow({ where: { code: "en_word_remembered" } });
    const unitSeconds = Math.max(0, rate.rewardSeconds);
    if (currentWeek < startsAt || !learner.active || learner.role !== "child") {
      const targetWords = weeklyWordTarget(currentWeek < startsAt ? startsAt : currentWeek);
      return { active: false, startsAt, targetWords, targetTasks: targetWords / 5, completedWords: 0, completedTasks: 0, remainingWords: targetWords, unitSeconds, potentialPenaltySeconds: 0, deadline: learningCalendarTime(learner, dayStart(addDays(startsAt, 7)), now).toISOString(), earlyBonus: null };
    }
    const administrator = await tx.user.findFirstOrThrow({ where: { role: "admin" }, select: { id: true } });
    const settled = new Set((await tx.weeklyWordGoal.findMany({ where: { childId, settledAt: { not: null } }, select: { weekKey: true } })).map(goal => goal.weekKey));
    let earlyBonus: Awaited<ReturnType<typeof syncWordEarlyBonusTx>> = null;
    // 停机期间遗漏的周也会补结算；已有周沿用创建时保存的系数。
    for (let key = startsAt; key <= currentWeek; key = addDays(key, 7)) {
      const bonus = await syncWordEarlyBonusTx(tx, learner, key, administrator.id, now);
      if (key === currentWeek) earlyBonus = bonus;
      if (settled.has(key)) continue;
      const goal = await tx.weeklyWordGoal.upsert({
        where: { childId_weekKey: { childId, weekKey: key } }, update: {},
        create: { childId, weekKey: key, targetWords: weeklyWordTarget(key), rewardSeconds: unitSeconds }
      });
      // 调整未结算目标时保留奖励系数快照；已结算的周不修改。
      if (!goal.settledAt && goal.targetWords !== weeklyWordTarget(key)) {
        await tx.weeklyWordGoal.update({ where: { id: goal.id }, data: { targetWords: weeklyWordTarget(key) } });
        goal.targetWords = weeklyWordTarget(key);
      }
      if (key === currentWeek || goal.settledAt) continue;
      const done = await progress(tx, childId, key);
      const missing = Math.max(0, goal.targetWords - done.completedWords);
      if (missing && goal.rewardSeconds) {
        await tx.ledgerEntry.createMany({ skipDuplicates: true, data: {
          childId, ruleCode: rate.code, ruleName: "每周单词任务未完成扣减", type: "penalty",
          deltaSeconds: -missing * goal.rewardSeconds,
          sourceKey: `weekly-word-goal:${childId}:${key}`,
          actorId: administrator.id, registeredById: administrator.id,
          reason: `${key} 当周目标 ${goal.targetWords} 词，完成 ${done.completedWords} 词，缺少 ${missing} 词，系统自动扣减`,
          rawInput: { weekKey: key, targetWords: goal.targetWords, ...done, missingWords: missing, unitSeconds: goal.rewardSeconds, automatic: true }
        } });
      }
      await tx.weeklyWordGoal.update({ where: { id: goal.id }, data: { ...done, settledAt: now } });
    }
    const goal = await tx.weeklyWordGoal.findUniqueOrThrow({ where: { childId_weekKey: { childId, weekKey: currentWeek } } });
    const done = await progress(tx, childId, currentWeek);
    const remainingWords = Math.max(0, goal.targetWords - done.completedWords);
    return { active: true, startsAt, targetWords: goal.targetWords, targetTasks: goal.targetWords / 5, ...done, remainingWords, unitSeconds: goal.rewardSeconds, potentialPenaltySeconds: remainingWords * goal.rewardSeconds, deadline: learningCalendarTime(learner, dayStart(addDays(currentWeek, 7)), now).toISOString(), earlyBonus };
}

export async function runWeeklyWordGoals(now = new Date()) {
  const children = await db.user.findMany({ where: { role: "child", active: true }, select: { id: true } });
  for (const learner of children) await syncWeeklyWordGoals(learner.id, now);
  return children.length;
}
