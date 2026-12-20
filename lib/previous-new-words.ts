import type { Tx } from "./db";
import { addDays, dayStart } from "./time";

// 昨日回顾只覆盖昨日首次学会的新词，不能把昨日到期复习再次展开为次日回顾。
export async function previousNewWordIds(tx: Tx, childId: string, today: string) {
  const start = dayStart(today), yesterday = dayStart(addDays(today, -1));
  const logs = await tx.reviewLog.findMany({ where: { childId, taskId: { not: null }, outcome: "remembered", OR: [
    { learningAt: { gte: yesterday, lt: start } },
    { learningAt: null, createdAt: { gte: yesterday, lt: start } }
  ] }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { wordId: true, taskId: true, createdAt: true } });
  if (!logs.length) return [];
  const bindings = await tx.taskWord.findMany({ where: { kind: "new", task: { childId }, taskId: { in: [...new Set(logs.map(l => l.taskId!))] } }, select: { taskId: true, wordId: true } });
  const newWords = new Set(bindings.map(w => `${w.taskId}:${w.wordId}`));
  const candidates = logs.filter(l => newWords.has(`${l.taskId}:${l.wordId}`));
  if (!candidates.length) return [];
  // 原新词任务跨日未提交时，新词也可能再次作为到期词听写；不能仅按 kind=new 判定首次学习。
  const firstPasses = await tx.reviewLog.groupBy({ by: ["wordId"], where: { childId, outcome: "remembered", wordId: { in: [...new Set(candidates.map(l => l.wordId))] } }, _min: { createdAt: true } });
  const firstByWord = new Map(firstPasses.map(l => [l.wordId, l._min.createdAt?.getTime()]));
  return [...new Set(candidates.filter(l => l.createdAt.getTime() === firstByWord.get(l.wordId)).map(l => l.wordId))];
}
