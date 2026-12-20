"use client";
import { BookOpen, Target, Clock3, Flag } from "lucide-react";
import { formatDuration } from "@/lib/time";
import { useLearning } from "./learning-context";

export function LearningTotals() {
  const { data } = useLearning(), totals = data.learningTotals;
  if (!totals) return null;
  return <section className="learning-totals" aria-label="累计学习统计">
    <div className="learning-total-cards">
      <div><BookOpen size={20} /><span>已学习总单词量<strong>{totals.learnedWords.toLocaleString("zh-CN")} <small>词</small></strong></span></div>
      <div><Flag size={20} /><span>距目标剩余单词量<strong>{totals.remainingWords.toLocaleString("zh-CN")} <small>词</small></strong></span></div>
      <div><Target size={20} /><span>目标单词量<strong>{totals.targetWords.toLocaleString("zh-CN")} <small>词</small></strong></span></div>
      <div><Clock3 size={20} /><span>累计使用编程时间<strong>{formatDuration(totals.codingSeconds)}</strong></span></div>
    </div>
    <p>当前词库共 {totals.libraryWords} 词，待学习 {totals.libraryRemainingWords} 词。累计已学按不同单词去重，复习不重复计数；编程用时统计已确认且未撤销的实际使用时长。</p>
  </section>;
}
