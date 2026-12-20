import type { Tx } from "./db";
import { learningNow, type LearningClock } from "./learning-clock";
import { addDays, dateKey, dayStart, dayEnd } from "./time";
import { booksFor } from "./word-books";

export const REVIEW_ROLLOVER_START = "2026-11-21";
const DAY = 86400000;
type ScheduledWord = { id: string; wordId: string; nextReviewAt: Date; firstLearnedAt: Date; lastReviewedAt: Date | null };

/** Shift a whole schedule only when an actually due day was completely missed.
 * Empty days must still elapse, otherwise a long review interval could never mature.
 * Review history and mastery stages are not altered by a schedule delay.
 */
export function rollReviewDates(words: ScheduledWord[], days: string[], activeDays: Set<string>, offsetMs: number) {
  const dates = new Map(words.map(w => [w.id, new Date(w.nextReviewAt)]));
  const shifts: { dateKey: string; shiftedWords: number }[] = [];
  for (const day of days) {
    const end = dayEnd(day).getTime();
    const eligible = words.filter(w => Math.max(w.firstLearnedAt.getTime(), w.lastReviewedAt?.getTime() ?? 0) - offsetMs <= end);
    const missed = !activeDays.has(day) && eligible.some(w => dates.get(w.id)!.getTime() <= end);
    if (missed) for (const word of eligible) dates.set(word.id, new Date(dates.get(word.id)!.getTime() + DAY));
    shifts.push({ dateKey: day, shiftedWords: missed ? eligible.length : 0 });
  }
  return { shifts, updates: words.filter(w => dates.get(w.id)!.getTime() !== w.nextReviewAt.getTime()).map(w => ({ id: w.id, wordId: w.wordId, nextReviewAt: dates.get(w.id)! })) };
}

export async function markWordStudyDay(tx: Tx, childId: string, learningDate: Date, now = new Date()) {
  const day = dateKey(learningDate);
  if (day < REVIEW_ROLLOVER_START) return;
  await tx.wordReviewDay.upsert({ where: { childId_dateKey: { childId, dateKey: day } }, create: { childId, dateKey: day, studiedAt: now }, update: {} });
  // A day may already have a calendar row without an activity timestamp.
  await tx.wordReviewDay.updateMany({ where: { childId, dateKey: day, studiedAt: null }, data: { studiedAt: now } });
}

export async function syncReviewCalendar(tx: Tx, childId: string, learner: LearningClock, today = dateKey(learningNow(learner))) {
  if (learner.learningPausedAt || today <= REVIEW_ROLLOVER_START) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`review-calendar:${childId}`}))`;
  const previous = await tx.wordReviewDay.findFirst({ where: { childId, settledAt: { not: null } }, orderBy: { dateKey: "desc" } });
  const from = previous ? addDays(previous.dateKey, 1) : REVIEW_ROLLOVER_START;
  if (from >= today) return;
  const start = dayStart(from), end = dayStart(today), offset = learner.learningOffsetMs;
  const owner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
  const [words, recorded, logs, postponed] = await Promise.all([
    tx.wordProgress.findMany({ where: { childId, reviewPaused: false, word: { removals: { none: { childId } }, status: "active", bookCode: { in: booksFor(owner) } } }, select: { id: true, wordId: true, nextReviewAt: true, firstLearnedAt: true, lastReviewedAt: true, lastDictationAt: true } }),
    tx.wordReviewDay.findMany({ where: { childId, dateKey: { gte: from, lt: today }, studiedAt: { not: null } } }),
    tx.reviewLog.findMany({ where: { childId, OR: [{ learningAt: { gte: start, lt: end } }, { learningAt: null, createdAt: { gte: new Date(start.getTime() + offset), lt: new Date(end.getTime() + offset) } }] }, select: { learningAt: true, createdAt: true } }),
    tx.wordReviewQueue.findMany({ where: { childId }, select: { wordId: true, eligibleAt: true } })
  ]);
  const active = new Set(recorded.map(r => r.dateKey));
  for (const log of logs) active.add(dateKey(log.learningAt ?? new Date(log.createdAt.getTime() - offset)));
  // Compatibility for real activity predating this release; merely opening a page is not study.
  for (const word of words) for (const time of [word.firstLearnedAt, word.lastReviewedAt, word.lastDictationAt]) if (time) active.add(dateKey(new Date(time.getTime() - offset)));
  // Explicit parent postponements are fixed dates, independent of the automatic calendar.
  const fixed = new Set(postponed.filter(w => w.eligibleAt >= start).map(w => w.wordId));
  const automatic = words.filter(w => !fixed.has(w.wordId));
  const days: string[] = [];
  for (let day = from; day < today; day = addDays(day, 1)) days.push(day);
  const plan = rollReviewDates(automatic, days, active, offset);
  for (const update of plan.updates) await tx.wordProgress.update({ where: { id: update.id }, data: { nextReviewAt: update.nextReviewAt } });
  const now = new Date();
  for (const shift of plan.shifts) await tx.wordReviewDay.upsert({ where: { childId_dateKey: { childId, dateKey: shift.dateKey } },
    create: { childId, ...shift, settledAt: now }, update: { settledAt: now, shiftedWords: shift.shiftedWords } });
}
