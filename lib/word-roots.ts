// Only describe transparent, well-known formations. A spelling match alone is
// not evidence of a word's etymology, so unknown words receive an honest hint.
const exact: Record<string, string> = {
  barely: "bare（仅有的）+ -ly（副词后缀）→ barely：仅仅；勉强。",
  assembly: "assemble（集合；组装）去掉末尾 e + -y（名词后缀）→ assembly：集会；装配。",
  wardrobe: "ward（守护、存放）+ robe（衣袍）→ wardrobe：衣柜。",
  embarrassed: "embarrass（使尴尬）+ -ed（形容词后缀）→ embarrassed：感到尴尬的。",
  nervous: "nerve（神经）去掉末尾 e + -ous（形容词后缀）→ nervous：紧张的；神经的。",
  otherwise: "other（其他）+ -wise（以……方式）→ otherwise：否则；在其他方面。",
  punctuality: "punctual（准时的）+ -ity（名词后缀）→ punctuality：守时。",
  environment: "environ（围绕）+ -ment（名词后缀）→ environment：环境。"
};
const baseMeanings: Record<string, string> = {
  act: "行动", agree: "同意", appear: "出现", care: "关心", change: "改变", clear: "清楚", comfort: "安慰", connect: "连接", cover: "覆盖", create: "创造", decide: "决定", develop: "发展", differ: "不同", employ: "雇用", enjoy: "享受", fair: "公平", fit: "适合", friend: "朋友", happy: "快乐", help: "帮助", hope: "希望", kind: "友善", learn: "学习", like: "喜欢", love: "爱", move: "移动", nature: "自然", order: "顺序", pay: "支付", play: "玩", possible: "可能", prepare: "准备", read: "阅读", respect: "尊重", rewrite: "重写", safe: "安全", sleep: "睡眠", success: "成功", teach: "教学", think: "思考", trust: "信任", use: "使用", view: "看", work: "工作", write: "写"
};
const prefixes: [string, string][] = [["un", "否定；相反"], ["re", "再；重新"], ["dis", "否定；相反"], ["mis", "错误地"], ["pre", "在……之前"]];
const suffixes: [string, string][] = [["less", "缺少……"], ["ful", "充满……"], ["ness", "性质；状态"], ["ment", "行为；结果"], ["able", "能够……的"], ["ly", "以……方式"], ["er", "做某事的人"]];

export function describeWordStructure(term: string): string {
  const word = term.trim().toLowerCase();
  if (Object.hasOwn(exact, word)) return exact[word];
  for (const [prefix, meaning] of prefixes) {
    if (!word.startsWith(prefix)) continue;
    const base = word.slice(prefix.length);
    if (Object.hasOwn(baseMeanings, base)) return `${prefix}-（${meaning}）+ ${base}（${baseMeanings[base]}）→ ${word}。这是构词记忆提示，不等同于完整词源。`;
  }
  for (const [suffix, meaning] of suffixes) {
    if (!word.endsWith(suffix)) continue;
    const base = word.slice(0, -suffix.length);
    if (Object.hasOwn(baseMeanings, base)) return `${base}（${baseMeanings[base]}）+ -${suffix}（${meaning}）→ ${word}。这是构词记忆提示，不等同于完整词源。`;
  }
  return "暂无可靠的常见词根词缀拆解；建议结合释义、发音和例句整体记忆，家长也可补充。";
}
