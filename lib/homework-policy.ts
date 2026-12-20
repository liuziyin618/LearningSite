export const HOMEWORK_RULE = "homework_complete";
export const HOMEWORK_PENALTY_RULE = "homework_late";
export const PERIODS: Record<string, string> = { daily: "当天作业", weekly: "周作业", monthly: "月作业", long: "长期作业" };
export const WORD_STUDY_KIND = "英语单词卡片学习";
export function homeworkTemplateKey(template: { id: string; period: string }, day: string, monday: string) {
  const periodKey = template.period === "weekly" ? monday : template.period === "monthly" ? day.slice(0, 7) : template.period === "long" ? "once" : day;
  return `${template.id}:${periodKey}`;
}
export const HOMEWORK_KINDS = ["复习书本＋课堂笔记", "改今日错题", "写作业", "以前错题打印测试"];
export const HOMEWORK_STATUS: Record<string, string> = { available: "待领取", running: "进行中", paused: "已暂停", pending: "等待检查", completed: "已通过", needs_work: "需要补做", cancelled: "已取消" };
export type PlanBlock = { kind: "study" | "meal" | "rest" | "free"; title: string; start: number; end: number; taskId?: string };
export type DayScheduleItem = { id: string; title: string; subject: string; kind: string; requirements: string; estimatedMinutes: number; startMinute?: number | null };
export type PlanOptions = { arrivalMinute: number; dinnerStartMinute: number; dinnerEndMinute: number; endMinute: number; focusMinutes: number; restMinutes: number };
export const clockText = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
export const clockMinute = (value: string) => { const [h, m] = value.split(":").map(Number); return h * 60 + m; };
export function homeworkDeadline(date: string, minute: number) { return new Date(`${date}T00:00:00+08:00`).getTime() + minute * 60000; }
export function makeHomeworkPlan(tasks: { id: string; title: string; estimatedMinutes: number; startMinute?: number | null }[], options: PlanOptions) {
  const conflicts: string[] = [];
  const blocks: PlanBlock[] = [], { dinnerStartMinute: dinnerStart, dinnerEndMinute: dinnerEnd, focusMinutes, restMinutes } = options;
  let cursor = options.arrivalMinute, focus = 0;
  const meal = () => {
    if (cursor >= dinnerStart && cursor < dinnerEnd) {
      blocks.push({ kind: "meal", title: "吃饭＋溜达", start: cursor, end: dinnerEnd }); cursor = dinnerEnd; focus = 0; return true;
    }
    return false;
  };
  for (const task of tasks) {
    if (task.startMinute != null) {
      if (task.startMinute < cursor || task.startMinute >= options.endMinute || task.startMinute >= dinnerStart && task.startMinute < dinnerEnd) conflicts.push(`${task.title} 的开始时间与前一任务或晚饭冲突`);
      while (cursor < task.startMinute) {
        if (meal()) continue;
        const end = Math.min(task.startMinute, cursor < dinnerStart ? dinnerStart : Infinity);
        if (end > cursor) { blocks.push({ kind: "free", title: "待安排 / 自主休息", start: cursor, end }); if (end - cursor >= restMinutes) focus = 0; }
        cursor = end;
      }
    }
    const firstBlock = blocks.length;
    let remaining = task.estimatedMinutes;
    while (remaining > 0) {
      if (meal()) continue;
      if (focus >= focusMinutes) {
        // 晚饭时段也算休息，不在它前面重复插入一个跨越晚饭的休息。
        const end = Math.min(cursor + restMinutes, cursor < dinnerStart ? dinnerStart : Infinity);
        if (end > cursor) blocks.push({ kind: "rest", title: "休息、远眺", start: cursor, end });
        cursor = end; focus = 0; continue;
      }
      const length = Math.min(remaining, focusMinutes - focus, cursor < dinnerStart ? dinnerStart - cursor : Infinity);
      blocks.push({ kind: "study", title: task.title, taskId: task.id, start: cursor, end: cursor + length });
      cursor += length; focus += length; remaining -= length;
    }
    if (task.startMinute != null && blocks.slice(firstBlock).find(b => b.taskId === task.id)?.start !== task.startMinute) conflicts.push(`${task.title} 的指定开始时间需避开晚饭或休息`);
  }
  if (options.arrivalMinute < dinnerEnd && !blocks.some(b => b.kind === "meal")) blocks.push({ kind: "meal", title: "吃饭＋溜达", start: Math.max(dinnerStart, options.arrivalMinute), end: dinnerEnd });
  blocks.sort((a, b) => a.start - b.start);
  return { blocks, conflicts, finishMinute: Math.max(cursor, ...blocks.map(b => b.end)), overflowMinutes: Math.max(0, cursor - options.endMinute), studyMinutes: tasks.reduce((sum, t) => sum + t.estimatedMinutes, 0) };
}
export function homeworkReward(task: { rewardEligible: boolean; rewardSeconds: number; submittedAt: Date | null; deadline: Date; penaltyStatus: string; waivedReward: boolean; deadlineSuspended: boolean; linkedWordTaskId: string | null }) {
  if (!task.rewardEligible || task.linkedWordTaskId || !task.submittedAt) return 0;
  if (task.penaltyStatus === "exempt") return task.waivedReward ? task.rewardSeconds : 0;
  return task.penaltyStatus !== "charged" && !task.deadlineSuspended && task.submittedAt <= task.deadline ? task.rewardSeconds : 0;
}
