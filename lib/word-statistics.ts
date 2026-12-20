import type { Snapshot } from "./service";
import { dateKey, dayStart, reviewInterval } from "./time";
export type LearningWord = Snapshot["words"][number];
export function wordStatistics(words: LearningWord[], assessments: Snapshot["assessments"], today: string, totals?: Record<string, { attempts: number; correct: number }>) {
  const quizzes = new Map<string, { attempts: number; correct: number }>(Object.entries(totals ?? {}));
  for (const assessment of totals ? [] : assessments) {
    if (assessment.status !== "completed" || !["word_spelling", "word_self_test"].includes(assessment.kind)) continue;
    for (const answer of assessment.answers ?? []) {
      const score = quizzes.get(answer.wordId) ?? { attempts: 0, correct: 0 };
      score.attempts++; score.correct += Number(answer.correct); quizzes.set(answer.wordId, score);
    }
  }
  return new Map(words.map(word => {
    const p = word.progress, quiz = quizzes.get(word.id) ?? { attempts: 0, correct: 0 };
    const days = p ? Math.round((dayStart(dateKey(new Date(p.nextReviewAt))).getTime() - dayStart(today).getTime()) / 86400000) : null;
    const due = Boolean(p && word.status === "active" && !p.reviewPaused && days !== null && days <= 0);
    const dictationAccuracy = p?.dictationAttempts ? p.dictationCorrect / p.dictationAttempts * 100 : null;
    const quizAccuracy = quiz.attempts ? quiz.correct / quiz.attempts * 100 : null;
    const weak = Boolean(p && (p.needsPractice || p.extraReviews > 0 || (dictationAccuracy !== null && dictationAccuracy < 80) || (quizAccuracy !== null && quizAccuracy < 80)));
    const stable = Boolean(p && !weak && p.passedCount >= 4 && p.reviewCount >= 3 && (dictationAccuracy === null || dictationAccuracy >= 95) && (quizAccuracy === null || quizAccuracy >= 95));
    const pauseCandidate = Boolean(stable && p && p.passedCount >= 7 && p.reviewCount >= 6);
    return [word.id, { due, overdue: due && days! < 0, days, weak, stable, pauseCandidate, dictationAccuracy, quizAccuracy, quiz, interval: p ? reviewInterval(p.passedCount, p.reviewIntervalDays) : null }] as const;
  }));
}
export type WordStatistic = ReturnType<typeof wordStatistics> extends Map<string, infer V> ? V : never;
export function sortLearningWords(words: LearningWord[], sort: string, stats: Map<string, WordStatistic>) {
  return [...words].sort((a, b) => {
    const ap = a.progress, bp = b.progress;
    const nullLast = (x: number | null | undefined, y: number | null | undefined, descending = false) => x == null ? y == null ? 0 : 1 : y == null ? -1 : (x - y) * (descending ? -1 : 1);
    let result = 0;
    if (sort === "term") result = a.term.localeCompare(b.term, "en");
    if (sort === "due") result = nullLast(ap && !ap.reviewPaused && a.status === "active" ? new Date(ap.nextReviewAt).getTime() : null, bp && !bp.reviewPaused && b.status === "active" ? new Date(bp.nextReviewAt).getTime() : null);
    if (sort === "forgotten") result = nullLast(ap?.forgottenCount, bp?.forgottenCount, true);
    if (sort === "extra") result = nullLast(ap?.extraReviews, bp?.extraReviews, true);
    if (sort === "passed") result = nullLast(ap?.passedCount, bp?.passedCount, true);
    if (sort === "accuracy") result = nullLast(stats.get(a.id)?.dictationAccuracy, stats.get(b.id)?.dictationAccuracy);
    if (sort === "recent") result = nullLast(ap?.lastReviewedAt ? new Date(ap.lastReviewedAt).getTime() : null, bp?.lastReviewedAt ? new Date(bp.lastReviewedAt).getTime() : null, true);
    if (sort === "dictation") result = nullLast(ap?.lastDictationAt ? new Date(ap.lastDictationAt).getTime() : null, bp?.lastDictationAt ? new Date(bp.lastDictationAt).getTime() : null, true);
    if (sort === "learned") result = nullLast(ap ? new Date(ap.firstLearnedAt).getTime() : null, bp ? new Date(bp.firstLearnedAt).getTime() : null, true);
    if (sort === "newest") result = b.entryOrder - a.entryOrder;
    return result || a.entryOrder - b.entryOrder;
  });
}
