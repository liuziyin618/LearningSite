import type { Tx } from "./db";
import { addDays, dateKey, dayEnd, MAX_REVIEW_INTERVAL_DAYS } from "./time";
import { booksFor } from "./word-books";

export const REVIEW_SPACING_START = "2026-11-25";

// Keep the 1/2-day learning steps exact. Mature reviews can move only later,
// within a small, bounded window; this is not a daily review quota.
export function reviewSpreadDays(interval: number) {
  return interval < 4 ? 0 : Math.max(0, Math.min(7, Math.max(1, Math.floor(interval * 0.15)), MAX_REVIEW_INTERVAL_DAYS - interval));
}

export function chooseReviewDate(nominal: Date, interval: number, load: ReadonlyMap<string, number>) {
  const first = dateKey(nominal);
  let chosen = first;
  for (let step = 1; step <= reviewSpreadDays(interval); step++) {
    const day = addDays(first, step);
    if ((load.get(day) ?? 0) < (load.get(chosen) ?? 0)) chosen = day;
  }
  return chosen === first ? nominal : dayEnd(chosen);
}

/** Called exactly once when a successful review schedules its NEXT cycle.
 * Never called on page reads: a date must not drift each time the page opens.
 * The caller excludes mistakes, strengthening steps and parent-fixed intervals.
 */
export async function spacedReviewDue(tx: Tx, childId: string, wordId: string, nominal: Date, interval: number, today: string) {
  if (today < REVIEW_SPACING_START || !reviewSpreadDays(interval)) return nominal;
  const owner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
  const scheduled = await tx.wordProgress.findMany({ where: {
    childId, wordId: { not: wordId }, reviewPaused: false,
    nextReviewAt: { gte: new Date(`${dateKey(nominal)}T00:00:00+08:00`), lte: dayEnd(addDays(dateKey(nominal), reviewSpreadDays(interval))) },
    word: { removals: { none: { childId } }, status: "active", bookCode: { in: booksFor(owner) } }
  }, select: { nextReviewAt: true } });
  const load = new Map<string, number>();
  for (const row of scheduled) { const day = dateKey(row.nextReviewAt); load.set(day, (load.get(day) ?? 0) + 1); }
  return chooseReviewDate(nominal, interval, load);
}

/** Deterministic one-off repair: all fixed dates count toward the forecast.
 * A saved repair plan, rather than re-running this on refresh, makes it idempotent.
 */
export function spreadReviewBatch(candidates: { id: string; nominal: Date; interval: number }[], fixed: Date[]) {
  const load = new Map<string, number>();
  for (const time of fixed) { const day = dateKey(time); load.set(day, (load.get(day) ?? 0) + 1); }
  const assignments = [...candidates].sort((a, b) => reviewSpreadDays(a.interval) - reviewSpreadDays(b.interval) || a.nominal.getTime() - b.nominal.getTime() || a.id.localeCompare(b.id)).map(row => {
    const nextReviewAt = chooseReviewDate(row.nominal, row.interval, load), day = dateKey(nextReviewAt);
    load.set(day, (load.get(day) ?? 0) + 1);
    return { id: row.id, nextReviewAt };
  });
  return { assignments, load };
}
