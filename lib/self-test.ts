export const SELF_TEST_KIND = "word_self_test";
export const SELF_TEST_RULE = "en_word_self_test";
export const SELF_TEST_GROUP = 20;

type LearnedWord = {
  wordId: string;
  needsPractice: boolean;
  extraReviews: number;
  forgottenCount: number;
  passedCount: number;
  nextReviewAt: Date;
  reviewPaused?: boolean;
};

export function selfTestScore(total: number, correct: number) {
  const eligible = total >= SELF_TEST_GROUP && total % SELF_TEST_GROUP === 0 && correct * 100 >= total * 95;
  return { total, correct, wrong: total - correct, percent: total ? Math.round(correct / total * 10000) / 100 : 0, eligible, groups: total / SELF_TEST_GROUP };
}

// 先尽量覆盖仍需加强的词，再按遗忘、加强次数、连续通过次数和复习到期情况加权补足。
export function sampleSelfTestWords(words: LearnedWord[], count: number, now = new Date(), random = Math.random) {
  if (!Number.isInteger(count) || count < SELF_TEST_GROUP || count % SELF_TEST_GROUP || count > words.length) throw new Error("自测数量须为 20 的倍数，且不能超过已学单词数");
  const ranked = words.map(word => {
    const weak = word.needsPractice || word.extraReviews > 0 || (word.forgottenCount > 0 && word.passedCount < 3);
    const weight = 1 + (word.needsPractice ? 12 : 0) + word.extraReviews * 5 + word.forgottenCount * 3 / Math.max(1, word.passedCount) + 5 / Math.max(1, word.passedCount) + (!word.reviewPaused && word.nextReviewAt <= now ? 3 : 0);
    return { ...word, weak, rank: -Math.log(Math.max(Number.EPSILON, random())) / weight };
  }).sort((a, b) => Number(b.weak) - Number(a.weak) || a.rank - b.rank);
  return ranked.slice(0, count).map(word => ({ id: word.wordId, order: random() })).sort((a, b) => a.order - b.order).map(word => word.id);
}
