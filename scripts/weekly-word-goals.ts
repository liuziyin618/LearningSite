import "dotenv/config";
import { db } from "../lib/db";
import { runWeeklyWordGoals } from "../lib/weekly-word-goals";
import { runWeeklyBonuses } from "../lib/weekly-bonus";
import { processHomeworkPenalties } from "../lib/homework";

async function main() {
  const results = await Promise.allSettled([runWeeklyBonuses(), runWeeklyWordGoals(), processHomeworkPenalties()]);
  const errors = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
  if (errors.length) throw new AggregateError(errors.map(r => r.reason), "自动任务执行失败");
  console.log("自动检查完成：周五固定奖励、每周单词目标及作业逾期");
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
