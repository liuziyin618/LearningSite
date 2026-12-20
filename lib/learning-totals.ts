import { db } from "./db";

export const VOCABULARY_TARGET = 8000;

export function codingUsageSeconds(entries: { ruleCode: string; type: string; deltaSeconds: number; rawInput: unknown; reversal: unknown }[]) {
  return entries.filter(e => e.ruleCode === "coding_spend" && e.type === "spend" && !e.reversal).reduce((sum, entry) => {
    const input = entry.rawInput && typeof entry.rawInput === "object" && !Array.isArray(entry.rawInput) ? entry.rawInput as Record<string, unknown> : {};
    // 实际使用时长来自原始分钟数，不受扣减系数调整影响；旧流水缺少输入时兼容扣减秒数。
    const minutes = input.minutes;
    return sum + (typeof minutes === "number" && Number.isFinite(minutes) && minutes >= 0 ? Math.round(minutes * 60) : Math.max(0, -entry.deltaSeconds));
  }, 0);
}

export async function vocabularyTotals(childId: string, bookCodes: string[]) {
  const [learned, library] = await Promise.all([
    db.word.findMany({ where: { progress: { some: { childId } } }, select: { term: true } }),
    db.word.findMany({ where: { removals: { none: { childId } }, status: "active", bookCode: { in: bookCodes } }, select: { term: true } })
  ]);
  const terms = (words: { term: string }[]) => new Set(words.map(w => w.term.trim().toLowerCase()));
  const learnedTerms = terms(learned), libraryTerms = terms(library);
  return { learnedWords: learnedTerms.size, targetWords: VOCABULARY_TARGET, remainingWords: Math.max(0, VOCABULARY_TARGET - learnedTerms.size),
    libraryWords: libraryTerms.size, libraryRemainingWords: [...libraryTerms].filter(term => !learnedTerms.has(term)).length };
}
