import type { User } from "@prisma/client";
import type { Tx } from "./db";
import { learningNow, learningCalendarTime } from "./learning-clock";
import { addDays, dayStart } from "./time";
import { firstWordGoalWeek } from "./weekly-word-policy";

export const WORD_EARLY_BONUS_RULE = "en_word_weekly_early";
export const WORD_EARLY_BONUS_START = "2026-11-09";
export const WORD_EARLY_BONUS_TARGET = 30;

// 与周新词目标共用学习时钟和真实提交时间；晚审核不会错过周六截止。
export async function syncWordEarlyBonusTx(tx: Tx, learner: User, key: string, administratorId: string, now: Date) {
  if (key < WORD_EARLY_BONUS_START || key < firstWordGoalWeek(learner.createdAt) || !learner.active || learner.role !== "child") return null;
  const sourceKey = `weekly-word-early:${learner.id}:${key}`;
  const rule = await tx.rule.findUnique({ where: { code: WORD_EARLY_BONUS_RULE } });
  const effective = learningNow(learner, now), end = dayStart(addDays(key, 6));
  const deadline = learningCalendarTime(learner, new Date(end.getTime() - 1), now).toISOString();
  const tasks = await tx.learningTask.findMany({ where: { childId: learner.id, kind: "new", OR: [
    { learningStudiedAt: { gte: dayStart(key), lt: end, lte: effective } },
    { learningStudiedAt: null, studiedAt: { gte: dayStart(key), lt: end, lte: effective } }
  ] }, select: { id: true, studiedAt: true, learningStudiedAt: true, words: { where: { kind: "new" }, select: { wordId: true } } } });
  tasks.sort((a, b) => (a.learningStudiedAt ?? a.studiedAt)!.getTime() - (b.learningStudiedAt ?? b.studiedAt)!.getTime() || a.id.localeCompare(b.id));
  const words = new Set<string>(), taskIds: string[] = [];
  let earnedAt: Date | null = null, learningEarnedAt: Date | null = null;
  for (const task of tasks) {
    taskIds.push(task.id);
    for (const word of task.words) words.add(word.wordId);
    if (words.size >= WORD_EARLY_BONUS_TARGET) {
      learningEarnedAt = task.learningStudiedAt ?? task.studiedAt;
      earnedAt = task.studiedAt ?? learningCalendarTime(learner, learningEarnedAt!, now);
      break;
    }
  }
  const enabled = Boolean(rule?.active && !rule.deletedAt && rule.rewardSeconds > 0);
  let entry = await tx.ledgerEntry.findUnique({ where: { sourceKey }, include: { reversal: { select: { id: true } } } });
  if (!entry && earnedAt && enabled) {
    await tx.ledgerEntry.createMany({ skipDuplicates: true, data: {
      childId: learner.id, ruleCode: WORD_EARLY_BONUS_RULE, ruleName: rule!.name, type: "reward",
      deltaSeconds: rule!.rewardSeconds, sourceKey, actorId: administratorId, registeredById: administratorId,
      reason: `${key} 当周周一至周六完成并提交30个不同新词，提前达标奖励`,
      rawInput: { weekKey: key, targetWords: WORD_EARLY_BONUS_TARGET, wordIds: [...words].slice(0, WORD_EARLY_BONUS_TARGET), taskIds,
        earnedAt: earnedAt.toISOString(), learningEarnedAt: learningEarnedAt!.toISOString(), learningDeadlineExclusive: end.toISOString(), rewardSeconds: rule!.rewardSeconds, automatic: true }
    } });
    entry = await tx.ledgerEntry.findUniqueOrThrow({ where: { sourceKey }, include: { reversal: { select: { id: true } } } });
  }
  const status = entry ? entry.reversal ? "reversed" : "awarded" : !enabled ? "disabled" : effective >= end ? "expired" : "progress";
  return { status, enabled, targetWords: WORD_EARLY_BONUS_TARGET, completedWords: Math.min(words.size, WORD_EARLY_BONUS_TARGET),
    rewardSeconds: entry?.deltaSeconds ?? Math.max(0, rule?.rewardSeconds ?? 600), deadline, awardedAt: entry?.createdAt.toISOString() ?? null };
}
