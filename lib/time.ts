export const ZONE = "Asia/Shanghai";
export function dateKey(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
export function dayStart(key = dateKey()) { return new Date(`${key}T00:00:00+08:00`); }
export function dayEnd(key = dateKey()) { return new Date(`${key}T23:59:59+08:00`); }
export function addDays(key: string, days: number): string { return dateKey(new Date(dayStart(key).getTime() + days * 86400000)); }
export function weekKey(date = new Date()): string {
  const key = dateKey(date);
  const day = new Date(`${key}T12:00:00+08:00`).getUTCDay();
  return addDays(key, -(day === 0 ? 6 : day - 1));
}
export function weeklyRelease(key = weekKey()) { return new Date(`${addDays(key, 4)}T15:00:00+08:00`); }
// Each interval starts at the last effective learning/review, then repeats the final interval.
export const REVIEW_INTERVALS = [1, 2, 4, 7, 15, 30, 60, 90, 120] as const;
export const MAX_REVIEW_INTERVAL_DAYS = REVIEW_INTERVALS[REVIEW_INTERVALS.length - 1];
export function reviewInterval(passedCount: number, fixedDays: number | null = null) {
  return fixedDays ?? REVIEW_INTERVALS[Math.min(Math.max(passedCount - 1, 0), REVIEW_INTERVALS.length - 1)];
}
export function reviewDue(passedCount: number, date = new Date(), fixedDays: number | null = null) {
  return dayEnd(addDays(dateKey(date), reviewInterval(passedCount, fixedDays)));
}
export function strengthenedReviewDue(nextReviewAt: Date, date = new Date()) {
  const tomorrow = reviewDue(1, date);
  return nextReviewAt < tomorrow ? nextReviewAt : tomorrow;
}
export function formatDuration(seconds: number): string {
  const sign = seconds < 0 ? "−" : "";
  const minutes = Math.floor(Math.abs(seconds) / 60);
  return minutes < 60 ? `${sign}${minutes} 分钟` : `${sign}${Math.floor(minutes / 60)} 小时${minutes % 60 ? ` ${minutes % 60} 分钟` : ""}`;
}
export function shortDate(value: string | Date) {
  return new Intl.DateTimeFormat("zh-CN", { timeZone: ZONE, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value));
}
