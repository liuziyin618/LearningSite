export const MIN_HISTORY_WORDS = 20;
export const isSupplementalReview = (kind: string) => kind.startsWith("supplement_");

type Candidate = {
  wordId: string; nextReviewAt: Date; lastPracticedAt: Date; entryOrder: number;
  needsPractice: boolean; extraReviews: number; forgottenCount: number; passedCount: number;
  dictationAttempts: number; dictationCorrect: number; quizAttempts: number; quizCorrect: number;
};

// 到期队列已由正常分配处理；补充词分层选取，保存后不随刷新重新抽样。
export function selectSupplementalReviews(words: Candidate[], count: number, todayEnd: Date, random = Math.random) {
  const soonEnd = todayEnd.getTime() + 3 * 86400000;
  return words.map(word => {
    const weak = word.needsPractice || word.extraReviews > 0 || word.forgottenCount > 0 && word.passedCount < 3
      || word.dictationAttempts > 0 && word.dictationCorrect / word.dictationAttempts < 0.8
      || word.quizAttempts > 0 && word.quizCorrect / word.quizAttempts < 0.8;
    // 将未来三天到期的词留在第四层，其余历史词按最久未练习优先。
    const tier = weak ? 2 : word.nextReviewAt.getTime() > soonEnd ? 3 : 4;
    const weight = 1 + Number(word.needsPractice) * 12 + word.extraReviews * 5
      + word.forgottenCount * 3 / Math.max(1, word.passedCount)
      + 5 / Math.max(1, word.passedCount)
      + (word.dictationAttempts ? (1 - word.dictationCorrect / word.dictationAttempts) * 10 : 0)
      + (word.quizAttempts ? (1 - word.quizCorrect / word.quizAttempts) * 10 : 0);
    return { ...word, tier, rank: -Math.log(Math.max(Number.EPSILON, random())) / weight };
  }).sort((a, b) => a.tier - b.tier || (a.tier === 3 ? a.lastPracticedAt.getTime() - b.lastPracticedAt.getTime() : a.rank - b.rank) || a.entryOrder - b.entryOrder)
    .slice(0, Math.max(0, count)).map(w => ({ wordId: w.wordId, kind: w.tier === 2 ? "supplement_weak" : w.tier === 3 ? "supplement_old" : "supplement_soon" }));
}
