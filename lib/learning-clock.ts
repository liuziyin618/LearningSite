// 单词日程使用学习时间，流水、审批与历史记录仍使用真实时间。
export type LearningClock = { learningPausedAt: Date | null; learningOffsetMs: number };
export function learningNow(clock: LearningClock, now = new Date()) {
  return new Date((clock.learningPausedAt ?? now).getTime() - clock.learningOffsetMs);
}
export function learningCalendarTime(clock: LearningClock, value: Date, now = new Date()) {
  return new Date(value.getTime() + clock.learningOffsetMs + (clock.learningPausedAt ? Math.max(0, now.getTime() - clock.learningPausedAt.getTime()) : 0));
}
export function resumeLearningClock(clock: LearningClock, now = new Date()) {
  return { learningPausedAt: null, learningOffsetMs: clock.learningOffsetMs + (clock.learningPausedAt ? Math.max(0, now.getTime() - clock.learningPausedAt.getTime()) : 0) };
}
