import { FRACTION_RULES } from "./fraction-game";
import { CURRICULUM_RULES } from "./curriculum-rewards";
import { EQUATION_RULES } from "./equation-rewards";
import { FACTOR_STAGE_RULES, FACTOR_SPEED_RULES, FACTOR_REPEAT_RULES } from "./factor-game";
export const DEFAULT_RULES = [
  ...CURRICULUM_RULES.map(r => ({ ...r, category: "数学", onceOnly: false })),
  ...EQUATION_RULES.map(r => ({ ...r, category: "数学", onceOnly: false })),
  ...FACTOR_REPEAT_RULES.map(r => ({ ...r, category: "数学", onceOnly: false })),
  ...FRACTION_RULES.map(r => ({ ...r, category: "数学", onceOnly: false })),
  ...FACTOR_SPEED_RULES.map(r => ({ ...r, category: "数学", onceOnly: false })),
  ...FACTOR_STAGE_RULES.map(r => ({ ...r, category: "数学", onceOnly: false })),
  { code: "homework_complete", name: "完成作业", category: "作业", rewardSeconds: 120, description: "作业检查通过后按任务发布时的奖励入账；每项最多一次，金额由家长在作业设置中配置", onceOnly: false },
  { code: "homework_late", name: "作业逾期扣减", category: "作业", rewardSeconds: -120, description: "按任务发布时的扣减金额结算；家长可豁免，每项最多一次", onceOnly: false },
  { code: "math_preview", name: "数学提前学习", category: "数学", rewardSeconds: 60, description: "每学习满 3 分钟，获得 1 分钟；余数自动结转", onceOnly: false },
  { code: "math_factor_98", name: "因式分解挑战达标（旧版）", category: "数学", rewardSeconds: 300, description: "旧版98%档，仅用于保留历史轮次和既有奖励申请", onceOnly: false, active: false },
  { code: "math_factor_95", name: "因式分解挑战95%达标", category: "数学", rewardSeconds: 300, description: "50题在5分钟内完成，首次正确率至少95%（至少48题），最高档奖励互斥", onceOnly: false, active: false },
  { code: "math_factor_97", name: "因式分解挑战97%优秀", category: "数学", rewardSeconds: 600, description: "50题在5分钟内完成，首次正确率至少97%（至少49题），最高档奖励互斥", onceOnly: false, active: false },
  { code: "math_factor_perfect", name: "因式分解挑战满分", category: "数学", rewardSeconds: 900, description: "50题在5分钟内全部首次答对，奖励15分钟，不与95%或97%档叠加", onceOnly: false, active: false },
  ...[
    ["zhongkao", 110, 3600, true], ["zhongkao", 115, 18000, true], ["zhongkao", 120, 36000, true],
    ["gaokao", 120, 72000, true], ["gaokao", 130, 72000, true], ["gaokao", 140, 72000, false], ["gaokao", 150, 360000, false]
  ].map(([kind, threshold, seconds, once]) => ({ code: `math_${kind}_streak_${threshold}`, name: `${kind === "zhongkao" ? "中考" : "高考"}连续两次 ${threshold}${threshold === 120 && kind === "zhongkao" || threshold === 150 ? " 分满分" : " 分以上"}`, category: "数学", rewardSeconds: Number(seconds), description: `连续两次达标${once ? "，最多兑现一次" : "，每个不重叠连续对可兑现一次"}`, onceOnly: Boolean(once) })),
  { code: "en_word_remembered", name: "记住新单词", category: "英语", rewardSeconds: 120, description: "每个新词 +2 分钟，同一单词只奖励一次", onceOnly: true },
  { code: "en_word_weekly_early", name: "每周新词提前达标奖", category: "英语", rewardSeconds: 600, description: "周一至周六完成并提交30个不同新词，额外奖励10分钟，达标自动入账，每个学习周一次；休假按学习日程顺延", onceOnly: false },
  { code: "en_word_weekly_review", name: "每周单词听写复习", category: "英语", rewardSeconds: 600, description: "独立完成6＋1中的周复习任务奖励10分钟；日常到期复习不抵扣、不按累计30词发奖。周一至周六完成并提交30个不同新词另奖10分钟", onceOnly: false },
  { code: "en_word_forgot", name: "单词忘记扣减", category: "英语", rewardSeconds: -60, description: "每个未完全记住的单词 −1 分钟，并加强复习", onceOnly: false },
  { code: "en_word_self_test", name: "模拟自测奖励", category: "英语", rewardSeconds: 300, description: "正确率达到 95%，每 20 个词奖励 5 分钟；须家长或管理员审批，每次自测只奖励一次", onceOnly: false },
  { code: "en_essay_recite", name: "背诵英语范文", category: "英语", rewardSeconds: 600, description: "每篇 +10 分钟，同一篇只奖励一次", onceOnly: true },
  { code: "en_essay_forgot", name: "范文忘记扣减", category: "英语", rewardSeconds: -300, description: "每次检查 −5 分钟，同一篇同一天只扣一次", onceOnly: false },
  { code: "toilet_saved", name: "如厕节省", category: "生活", rewardSeconds: 60, description: "每节省 1 分钟，获得 1 分钟", onceOnly: false },
  { code: "weekly_bonus", name: "每周固定奖励", category: "奖励", rewardSeconds: 14400, description: "每周五15:00自动领取，可在每周结算页关闭或开启，自然周仅一次", onceOnly: false },
  { code: "coding_spend", name: "编程时长消耗", category: "编程", rewardSeconds: -60, description: "登记实际分钟，经家长审核后扣减，允许负余额", onceOnly: false }
];
export type ExamLike = { id: string; score: number; examDate: string; createdAt: Date; kind: string };
export type AwardLike = { ruleCode: string; firstExamId: string; secondExamId: string };
export function examAwards(exams: ExamLike[], previous: AwardLike[], rules: {code: string; rewardSeconds: number; onceOnly: boolean; active: boolean; name: string}[]) {
  const awards: { ruleCode: string; name: string; seconds: number; firstExamId: string; secondExamId: string }[] = [];
  for (const rule of rules.filter(r => r.active && r.code.includes("_streak_"))) {
    if (rule.onceOnly && previous.some(a => a.ruleCode === rule.code)) continue;
    const kind = rule.code.includes("zhongkao") ? "zhongkao" : "gaokao";
    const threshold = Number(rule.code.split("_").at(-1));
    const used = new Set(previous.filter(a => a.ruleCode === rule.code).flatMap(a => [a.firstExamId, a.secondExamId]));
    const sorted = exams.filter(e => e.kind === kind).sort((a, b) => a.examDate.localeCompare(b.examDate) || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1], b = sorted[i];
      if (used.has(a.id) || used.has(b.id) || a.score < threshold || b.score < threshold) continue;
      awards.push({ ruleCode: rule.code, name: rule.name, seconds: rule.rewardSeconds, firstExamId: a.id, secondExamId: b.id });
      used.add(a.id); used.add(b.id);
      if (rule.onceOnly) break;
    }
  }
  return awards;
}
