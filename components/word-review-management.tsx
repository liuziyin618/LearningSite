"use client";
import { useState } from "react";
import { BookOpen, CheckCheck, CircleAlert, PauseCircle, RotateCcw, ShieldCheck } from "lucide-react";
import { type LearningWord, type WordStatistic } from "@/lib/word-statistics";
import { MAX_REVIEW_INTERVAL_DAYS, REVIEW_INTERVALS, shortDate } from "@/lib/time";
import { useLearning } from "./learning-context";
import { Badge, Form, Modal } from "./ui";

export function WordReviewSummary({ stats, onFilter }: { stats: Map<string, WordStatistic>; onFilter: (filter: string) => void }) {
  const { data } = useLearning();
  const active = data.words.filter(w => w.status === "active"), learned = active.filter(w => w.progress);
  const cards = [
    { title: "启用词数", count: active.length, filter: "all", icon: BookOpen, color: "blue" },
    { title: "已学单词", count: learned.length, filter: "learned", icon: CheckCheck, color: "green" },
    { title: "到期复习", count: learned.filter(w => stats.get(w.id)?.due).length, filter: "due", icon: RotateCcw, color: "purple" },
    { title: "需要加强", count: learned.filter(w => stats.get(w.id)?.weak).length, filter: "weak", icon: CircleAlert, color: "orange" },
    { title: "掌握稳定", count: learned.filter(w => stats.get(w.id)?.stable).length, filter: "stable", icon: ShieldCheck, color: "green" },
    { title: "已暂停循环", count: learned.filter(w => w.progress?.reviewPaused).length, filter: "paused", icon: PauseCircle, color: "blue" }
  ];
  return <div className="vocabulary-statistics">{cards.map(card => <button key={card.title} className="mini-stat" onClick={() => onFilter(card.filter)}><span className={`stat-icon ${card.color}`}><card.icon size={20} /></span><span>{card.title}</span><strong>{card.count}<small> 个</small></strong></button>)}</div>;
}

export function WordLearningMetrics({ word, stats }: { word: LearningWord; stats: WordStatistic }) {
  const p = word.progress;
  if (!p) return <Badge>尚未学习</Badge>;
  return <div className="word-metrics">
    <Badge status={stats.weak ? "rejected" : "approved"}>{stats.weak ? "建议加强" : stats.pauseCandidate ? "可考虑暂停" : stats.stable ? "可降低强度" : "正在巩固"}</Badge>
    <span>复习 {p.reviewCount} 次 · 连续通过 {p.passedCount} 次</span>
    <span>遗忘 {p.forgottenCount} 次 · 待加强 {p.extraReviews} 次</span>
    <span>听写 {p.dictationCorrect}/{p.dictationAttempts} · {stats.dictationAccuracy === null ? "暂无正确率" : `${stats.dictationAccuracy.toFixed(1)}%`}</span>
    <span>测验 {stats.quiz.correct}/{stats.quiz.attempts} · {stats.quizAccuracy === null ? "暂无正确率" : `${stats.quizAccuracy.toFixed(1)}%`}</span>
  </div>;
}

export function WordReviewSchedule({ word, stats }: { word: LearningWord; stats: WordStatistic }) {
  const { data } = useLearning();
  const paused = data.learningClock?.paused;
  const p = word.progress;
  return <div className="word-schedule">
    <small>录入：{shortDate(word.createdAt)}</small>
    {p && <>
      <Badge status={p.reviewPaused ? "archived" : stats.due ? "rejected" : "approved"}>{p.reviewPaused ? "自动复习已暂停" : stats.overdue ? `已逾期 ${-stats.days!} 天` : stats.due ? "今天到期" : `${stats.days} 天后复习`}</Badge>
      <span>{p.reviewIntervalDays ? `指定间隔 ${p.reviewIntervalDays} 天` : `艾宾浩斯阶梯 · ${stats.interval} 天`}{p.extraReviews > 0 && " · 加强优先"}</span>
      {!p.reviewPaused && <small>{paused ? "恢复后继续当前复习安排" : `下次：${shortDate(p.nextReviewCalendarAt ?? p.nextReviewAt)}`}</small>}
      <small>首次：{shortDate(p.firstLearnedAt)}</small>
      <small>最近：{p.lastReviewedAt ? shortDate(p.lastReviewedAt) : "—"}</small>
      <small>最近听写：{p.lastDictationAt ? shortDate(p.lastDictationAt) : "—"}</small>
    </>}
  </div>;
}

export function ReviewSettings({ wordIds, lower = false, onClose }: { wordIds: string[]; lower?: boolean; onClose: () => void }) {
  const { data, api } = useLearning();
  const words = data.words.filter(w => wordIds.includes(w.id));
  const [mode, setMode] = useState(lower ? "fixed" : "keep");
  const current = words.length === 1 ? words[0]?.progress : null;
  return <Modal title={lower ? "降低复习强度" : "调整复习安排"} onClose={onClose}><Form label="保存复习设置" onSubmit={async f => {
    const paused = String(f.get("paused")), extra = String(f.get("extra") ?? "");
    await api("word.review-settings", {
      wordIds, paused: paused === "keep" ? undefined : paused === "paused",
      intervalDays: mode === "keep" ? undefined : mode === "auto" ? null : Number(f.get("interval")),
      extraReviews: extra === "" ? undefined : Number(extra)
    }); onClose();
  }}><p>{words.length === 1 ? `调整 ${words[0].term} 的复习安排` : `调整所选 ${words.length} 个单词的复习安排`}，只影响 <strong>{data.child?.name}</strong>，学习历史保留。</p>
    {lower && <p className="notice subtle">默认改为每 60 天复习，并清除待加强次数。可按掌握情况修改，确认保存后生效。</p>}
    <label>自动复习状态<select name="paused" defaultValue="keep"><option value="keep">保持原状态{current ? current.reviewPaused ? "（已暂停）" : "（已开启）" : ""}</option><option value="active">开启自动复习</option><option value="paused">暂停自动复习</option></select></label>
    <label>复习间隔<select value={mode} onChange={e => setMode(e.target.value)}><option value="keep">保持原间隔</option><option value="auto">使用艾宾浩斯阶梯</option><option value="fixed">指定每次复习间隔</option></select></label>
    {mode === "auto" && <p className="fine muted">每次间隔 {REVIEW_INTERVALS.join("、")} 天，此后每 {MAX_REVIEW_INTERVAL_DAYS} 天循环；间隔从上次有效学习或复习通过的学习日算起。</p>}
    {mode === "fixed" && <label>间隔天数<input name="interval" type="number" min={1} max={MAX_REVIEW_INTERVAL_DAYS} required defaultValue={lower ? 60 : current?.reviewIntervalDays ?? 30} /></label>}
    <label>待加强次数<input name="extra" type="number" min={0} max={1000} defaultValue={lower ? 0 : ""} placeholder={current ? `当前 ${current.extraReviews} 次；留空保持` : "留空保持各词原次数"} /></label>
    <p className="fine muted">调整间隔从今天起重新安排。有待加强次数时优先安排次日复习；恢复循环而未调整间隔的词今天进入复习。暂停只停止自动派发，仍可查看或手动抽查。</p>
  </Form></Modal>;
}

export function WordReviewHistory({ wordId }: { wordId: string }) {
  const { data } = useLearning();
  const logs = data.reviewLogs.filter(log => log.wordId === wordId).slice(0, 10);
  const labels: Record<string, string> = { remembered: "学习 / 复习通过", forgotten: "学习 / 复习遗忘", previous_dictation: "昨日听写通过", review_dictation: "回顾听写通过", assessment_forgotten: "家长抽查答错", self_test_forgotten: "模拟自测答错", dictation_forgotten: "听写答错，加强复习" };
  return <section className="word-review-history"><h3>最近学习记录</h3>{logs.length ? logs.map(log => <div key={log.id}><span>{labels[log.outcome] ?? log.outcome}</span><small>{shortDate(log.createdAt)}</small></div>) : <p className="muted">暂无近期记录</p>}</section>;
}
