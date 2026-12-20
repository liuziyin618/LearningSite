import { addDays, dateKey, weekKey } from "./time";

export const WEEKLY_WORD_START = "2026-10-05";
export const WEEKLY_WORD_SEVEN_DAYS_START = "2026-10-12";
export const WEEKLY_WORD_SIX_PLUS_ONE_START = "2026-10-26";
export const WEEKLY_WORD_TARGET = 30;
export const WEEKLY_WORD_TASKS = 6;

// 已结束的学习周沿用当时目标；本周起恢复 6 张新词卡和 1 张复习卡。
export function weeklyWordTarget(key: string) {
  return key >= WEEKLY_WORD_SEVEN_DAYS_START && key < WEEKLY_WORD_SIX_PLUS_ONE_START ? 35 : WEEKLY_WORD_TARGET;
}
export function weeklyNewTaskCount(key: string) { return weeklyWordTarget(key) / 5; }

export function firstWordGoalWeek(createdAt: Date) {
  const monday = weekKey(createdAt);
  const first = dateKey(createdAt) === monday ? monday : addDays(monday, 7);
  return first > WEEKLY_WORD_START ? first : WEEKLY_WORD_START;
}
