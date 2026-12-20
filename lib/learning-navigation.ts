import type { Role } from "@prisma/client";

export const learningTitles = {
  home: "学习总览",
  tasks: "单词学习",
  math: "数学学习",
  homework: "完成作业",
  oi: "OI 学习",
  submit: "记录任务",
  words: "生词库",
  wordbooks: "公共词本",
  essays: "英语范文",
  approvals: "任务审核",
  ledger: "时光账本",
  weekly: "每周结算",
  admin: "家庭管理"
} as const;
export type LearningView = keyof typeof learningTitles;

export function isLearningView(value: string): value is LearningView {
  return Object.hasOwn(learningTitles, value);
}

export function canOpenLearningView(view: LearningView, role: Role) {
  if (view === "admin") return role === "admin";
  if (view === "approvals") return role !== "child";
  return true;
}
