"use client";
import { BookOpen, CheckCheck } from "lucide-react";
import { formatDuration, shortDate } from "@/lib/time";
import { WEEKLY_WORD_SIX_PLUS_ONE_START } from "@/lib/weekly-word-policy";
import { useLearning } from "./learning-context";

export function WeeklyWordProgress() {
  const { data } = useLearning();
  const goal = data.weeklyWords;
  if (!goal) return null;
  const sixPlusOne = (data.learningWeekKey ?? data.weekKey) >= WEEKLY_WORD_SIX_PLUS_ONE_START;
  const availableWords = new Set(data.tasks.filter(task => task.kind === "new" && !task.studiedAt && ["available", "claimed"].includes(task.status)).flatMap(task => task.words.filter(word => word.kind === "new").map(word => word.wordId))).size;
  const supplyShortfall = Math.max(0, goal.remainingWords - availableWords);
  const bonus = goal.earlyBonus;
  return <section className={`weekly-word-goal ${goal.active && !goal.remainingWords ? "achieved" : ""}`} aria-label="每周单词背诵任务">
    <div className="weekly-word-heading"><span className="stat-icon blue">{goal.active && !goal.remainingWords ? <CheckCheck size={22} /> : <BookOpen size={22} />}</span><div><h2>{goal.active ? goal.remainingWords ? <>本周还需背诵 <b>{goal.remainingWords}</b> 个新词</> : "本周新词目标已完成" : `${goal.startsAt} 起开始记录每周单词任务`}</h2><p>每周 {goal.targetTasks} 张新词卡片，共 {goal.targetWords} 个词{sixPlusOne ? " + 1 组30词艾宾浩斯复习（6+1）" : ""}{goal.active ? ` · 已完成 ${goal.completedWords} 词、${goal.completedTasks} 张卡片` : " · 开始前不扣减"}</p></div></div>
    {goal.active && <div className="progress-track" aria-label={`本周完成 ${goal.completedWords} / ${goal.targetWords} 词`}><span style={{ width: `${Math.min(100, goal.completedWords / goal.targetWords * 100)}%` }} /></div>}
    <p className="weekly-word-detail">{data.learningClock?.paused ? "学习已暂停，本周目标与截止时间已冻结；恢复后继续计时，不因休假产生扣减。" : goal.active ? `截至 ${shortDate(goal.deadline)}；每缺 1 词扣减 ${formatDuration(goal.unitSeconds)}${goal.remainingWords ? `，按当前进度将扣减 ${formatDuration(goal.potentialPenaltySeconds)}` : ""}。` : `未完成时，每缺 1 词按单词奖励系数扣减（当前 ${formatDuration(goal.unitSeconds)}）。`}学完整张卡片并提交即计入；历史复习和再次学习不重复计数。</p>
    {bonus && <p className="weekly-word-detail" role="status" aria-label="每周新词提前达标奖">
      <strong>提前达标奖：{bonus.status === "awarded" ? `+${formatDuration(bonus.rewardSeconds)} 已自动入账。` : bonus.status === "reversed" ? "本周奖励已撤销。" : bonus.status === "disabled" ? "当前已停用。" : bonus.status === "expired" ? "本周未在奖励截止前完成，未获额外奖励。" : `周一至周六完成并提交30个不同新词，额外 +${formatDuration(bonus.rewardSeconds)}。`}</strong>
      {bonus.status === "progress" && <>奖励截止 {shortDate(bonus.deadline)}；已完成 {bonus.completedWords}/30 词，达标自动入账，每周一次。休假按学习日程顺延。</>}
      {bonus.status === "expired" && <>正常新词奖励照常发放。</>}
    </p>}
    {goal.active && supplyShortfall > 0 && <p className="weekly-word-detail orange-text">当前任务中的新词不足，还需补充 {supplyShortfall} 个新词才能完成本周目标，请家长或管理员补充词库。</p>}
  </section>;
}
