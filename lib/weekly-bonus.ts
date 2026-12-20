import { db, transaction, type Tx } from "./db";
import { addDays, weekKey, weeklyRelease } from "./time";

export const AUTO_WEEKLY_BONUS_START = "2026-10-12";

async function settingsFor(tx: Tx, childId: string) {
  const learner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
  const first = weekKey(learner.createdAt);
  const settings = await tx.weeklyBonusSettings.upsert({ where: { childId }, update: {}, create: {
    childId, nextWeekKey: first > AUTO_WEEKLY_BONUS_START ? first : AUTO_WEEKLY_BONUS_START
  } });
  return { learner, settings };
}

// 使用真实北京时间自然周，不受单词学习休假时钟影响；时间参数仅供服务端/隔离测试。
export async function syncWeeklyBonusTx(tx: Tx, childId: string, now = new Date()) {
  const { learner, settings } = await settingsFor(tx, childId);
  if (!settings.enabled || !learner.active || learner.role !== "child") return settings;
  const currentWeek = weekKey(now), rule = await tx.rule.findUniqueOrThrow({ where: { code: "weekly_bonus" } });
  let next = settings.nextWeekKey;
  const administrator = await tx.user.findFirstOrThrow({ where: { role: "admin" }, select: { id: true } });
  while (next <= currentWeek && weeklyRelease(next) <= now) {
    if (rule.active) await tx.ledgerEntry.createMany({ skipDuplicates: true, data: {
      childId, deltaSeconds: rule.rewardSeconds, ruleCode: rule.code, ruleName: rule.name, type: "weekly",
      reason: `${next} 自然周固定奖励（自动领取）`, sourceKey: `weekly:${childId}:${next}`,
      actorId: administrator.id, registeredById: administrator.id,
      rawInput: { weekKey: next, automatic: true, rewardSeconds: rule.rewardSeconds }
    } });
    next = addDays(next, 7);
  }
  if (next === settings.nextWeekKey) return settings;
  return tx.weeklyBonusSettings.update({ where: { childId }, data: { nextWeekKey: next } });
}

export async function syncWeeklyBonus(childId: string, now = new Date()) {
  return transaction(tx => syncWeeklyBonusTx(tx, childId, now));
}

export async function setWeeklyBonusAutoClaim(tx: Tx, childId: string, enabled: boolean, actorId: string, now = new Date()) {
  const { settings } = await settingsFor(tx, childId);
  if (settings.enabled !== enabled) await tx.weeklyBonusSettings.update({ where: { childId }, data: {
    enabled, updatedById: actorId, ...(enabled ? { nextWeekKey: weekKey(now) } : {})
  } });
  // 关闭先保存，不发放；开启时只检查当前周，不补发关闭期间跨过的周。
  return syncWeeklyBonusTx(tx, childId, now);
}

export async function runWeeklyBonuses(now = new Date()) {
  const children = await db.user.findMany({ where: { role: "child", active: true }, select: { id: true } });
  const results = await Promise.allSettled(children.map(child => syncWeeklyBonus(child.id, now)));
  const errors = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
  if (errors.length) throw new AggregateError(errors.map(r => r.reason), "每周固定奖励自动发放失败");
  return children.length;
}
