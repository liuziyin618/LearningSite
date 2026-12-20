"use client";
import { useState } from "react";
import type { Snapshot } from "@/lib/service";
import { SELF_TEST_KIND, SELF_TEST_RULE, selfTestScore } from "@/lib/self-test";
import { formatDuration, shortDate } from "@/lib/time";
import { useLearning } from "./learning-context";
import { Badge, Form, Modal } from "./ui";
import { DictationPrompt } from "./dictation-prompt";

type Assessment = Snapshot["assessments"][number];

export function SelfTestPanel({ onStart, onResult }: { onStart: (id: string) => void; onResult: (id: string) => void }) {
  const { data, api, busy } = useLearning();
  const [setup, setSetup] = useState(false), [count, setCount] = useState(20), [historyLimit, setHistoryLimit] = useState(5);
  const learned = data.words.filter(w => w.status === "active" && w.progress).length;
  const pending = data.assessments.find(a => a.kind === SELF_TEST_KIND && a.status === "pending");
  const history = data.assessments.filter(a => a.kind === SELF_TEST_KIND && a.status === "completed");
  const reward = data.rules.find(r => r.code === SELF_TEST_RULE);
  return <section className="panel self-test-panel">
    <div className="self-test-header"><div><h2>模拟自测</h2><p>优先检测薄弱词；听发音填写原词，错词加强复习，不扣时长。</p><small>已学 {learned} 个词 · 正确率达到 95% 可申请奖励</small></div><button className="button secondary" disabled={busy || (!pending && learned < 20)} onClick={() => pending ? onStart(pending.id) : setSetup(true)}>{pending ? `继续自测 · ${pending.itemIds.length} 词` : "模拟自测"}</button></div>
    {learned < 20 && !pending && <p className="fine muted">再学习 {20 - learned} 个单词，即可开启 20 词自测。</p>}
    {history.length > 0 && <details className="self-test-history"><summary>历史自测 · {history.length} 次</summary>{history.slice(0, historyLimit).map(a => {
      const score = selfTestScore(a.itemIds.length, a.answers?.filter(answer => answer.correct).length ?? 0);
      const application = data.submissions.find(s => s.ruleCode === SELF_TEST_RULE && s.payload.assessmentId === a.id);
      return <div className="self-test-history-row" key={a.id}><div><strong>{score.total} 词 · {score.percent}% 正确</strong><small>{shortDate(a.createdAt)} · {application ? application.status === "pending" ? "奖励待审核" : application.status === "approved" ? "奖励已入账" : application.status === "rejected" ? "申请已退回" : "奖励已作废" : score.eligible ? "可申请奖励" : "未达奖励标准"}</small></div><button className="button secondary small" onClick={() => onResult(a.id)}>查看自测结果</button></div>;
    })}{history.length > historyLimit && <button className="text-button" onClick={() => setHistoryLimit(n => n + 10)}>查看更多自测</button>}</details>}
    {setup && <Modal title="开始模拟自测" onClose={() => setSetup(false)}><Form label={`开始 ${count} 词自测`} onSubmit={async () => { const result = await api("assessment.self-start", { count }); setSetup(false); onStart(result.id); }}>
      <p className="muted">从已学单词中优先抽取需要加强、近期遗忘的词，再按掌握情况加权补足。同一次自测不会重复抽取相同单词。</p>
      <label>自测数量<select value={count} onChange={e => setCount(Number(e.target.value))}>{Array.from({ length: Math.floor(Math.min(learned, 5000) / 20) }, (_, i) => (i + 1) * 20).map(n => <option key={n} value={n}>{n} 个单词</option>)}</select></label>
      <p className="notice">至少答对 {count - Math.floor(count * .05)} / {count} 个（95%），可申请 {formatDuration(count / 20 * (reward?.rewardSeconds ?? 300))} 奖励。审核通过后入账；未达标不扣时长，错误单词会加强复习。</p>
      {!reward?.active && <p className="fine muted">奖励规则当前已停用，可以正常自测，暂不能申请奖励。</p>}
    </Form></Modal>}
  </section>;
}

export function AssessmentSetup({ onClose }: { onClose: () => void }) {
  const { data, api, notify } = useLearning();
  const learned = data.words.filter(w => w.status === "active" && w.progress);
  const [mode, setMode] = useState<"selected" | "random">("selected");
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [count, setCount] = useState(Math.min(10, learned.length));
  const matches = learned.filter(w => `${w.term} ${w.meaning}`.toLowerCase().includes(query.trim().toLowerCase()));
  const visible = matches.slice(0, 100);
  return <Modal title="发起已学单词抽查" onClose={onClose} wide>
    <Form label={`发给学生 · ${mode === "selected" ? selected.length : count} 个词`} onSubmit={async () => {
      if (mode === "selected" && !selected.length) { notify("请先点选至少一个已学单词", true); return; }
      if (mode === "random" && (!Number.isInteger(count) || count < 1 || count > learned.length)) { notify("随机数量不能超过已学单词数", true); return; }
      await api("assessment.start", mode === "selected" ? { wordIds: selected } : { count });
      onClose();
    }}>
      <p className="muted">只从当前孩子已学过的单词中选取。学生根据音标、单词发音和例句发音听写英文原词；答题时不显示中文释义或例句文字。支持已收录的英美拼写变体，大小写和空格仍须准确。</p>
      <div className="tabs" role="tablist"><button type="button" role="tab" aria-selected={mode === "selected"} className={mode === "selected" ? "selected" : ""} onClick={() => setMode("selected")}>点选单词</button><button type="button" role="tab" aria-selected={mode === "random"} className={mode === "random" ? "selected" : ""} onClick={() => setMode("random")}>随机指定数量</button></div>
      {mode === "random" ? <label>抽查数量（已学 {learned.length} 个）<input type="number" min={1} max={learned.length} required value={count} onChange={e => setCount(Number(e.target.value))} /></label> : <>
        <label>查找已学单词<input value={query} onChange={e => setQuery(e.target.value)} placeholder="输入英文或中文释义" /></label>
        <p className="fine muted">已选 {selected.length} 个 · 匹配 {matches.length} 个{matches.length > 100 ? "，显示前 100 个，请继续搜索" : ""}</p>
        <div className="assessment-picker">{visible.map(w => <label key={w.id} className="assessment-pick"><input type="checkbox" checked={selected.includes(w.id)} onChange={e => setSelected(e.target.checked ? [...selected, w.id] : selected.filter(id => id !== w.id))} /><span><strong>{w.term}</strong><small>{w.meaning}</small></span></label>)}{!visible.length && <p className="muted">没有符合条件的已学单词。</p>}</div>
      </>}
    </Form>
  </Modal>;
}

export function SpellingQuiz({ assessment, onClose, onSubmitted }: { assessment: Assessment; onClose: () => void; onSubmitted?: () => void }) {
  const { data, api, notify, busy } = useLearning();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [index, setIndex] = useState(0);
  const ids = assessment.itemIds;
  const word = data.words.find(w => w.id === ids[index]);
  const filled = ids.filter(id => Boolean(answers[id])).length;
  if (!word) return <Modal title="单词抽查" onClose={onClose}><p>抽查词暂不可用，请联系家长重新发起。</p></Modal>;
  return <Modal title={`${assessment.kind === SELF_TEST_KIND ? "模拟自测" : "单词抽查"} · ${index + 1} / ${ids.length}`} onClose={onClose} wide>
    <div className="spelling-quiz">
      <p className="fine muted">已填写 {filled} / {ids.length}。提交前可返回修改；支持已收录的英美拼写变体，大小写和空格仍须准确。</p>
      <DictationPrompt word={word} />
      <label>输入英文原词<input aria-label="英文原词" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} maxLength={100} value={answers[word.id] ?? ""} onChange={e => setAnswers({ ...answers, [word.id]: e.target.value })} /></label>
      <div className="spelling-controls"><button type="button" className="button secondary" disabled={index === 0} onClick={() => setIndex(index - 1)}>上一个</button><button type="button" className="button secondary" disabled={index === ids.length - 1} onClick={() => setIndex(index + 1)}>下一个</button></div>
      <button type="button" className="button primary full" disabled={busy || filled !== ids.length} onClick={async () => { try { await api("assessment.submit", { id: assessment.id, answers: ids.map(wordId => ({ wordId, answer: answers[wordId] ?? "" })) }); onClose(); onSubmitted?.(); } catch {} }}>提交全部答案</button>
    </div>
  </Modal>;
}

export function SpellingResult({ assessment, onClose }: { assessment: Assessment; onClose: () => void }) {
  const { data, api, busy } = useLearning();
  const answers = assessment.answers ?? [];
  const correct = answers.filter(a => a.correct).length;
  const selfTest = assessment.kind === SELF_TEST_KIND, score = selfTestScore(assessment.itemIds.length, correct);
  const application = data.submissions.find(s => s.ruleCode === SELF_TEST_RULE && s.payload.assessmentId === assessment.id);
  const reward = data.rules.find(r => r.code === SELF_TEST_RULE);
  return <Modal title={`${selfTest ? "自测结果" : "抽查结果"} · ${correct} / ${assessment.itemIds.length} 正确`} onClose={onClose} wide>
    {selfTest && <div className="self-test-result"><strong>{score.percent}<small>% 正确率</small></strong><p>答对 {correct} 个，答错 {score.wrong} 个。本次自测不扣时长{score.wrong ? "，错词已加入加强复习" : ""}。</p>
      {application ? <><p>{application.status === "pending" ? "奖励申请已提交，等待家长或管理员审核。" : application.status === "approved" ? "奖励已审批入账。" : application.status === "rejected" ? `奖励申请已退回：${application.rejectionReason}` : "这笔奖励已作废。"}</p>{application.status === "rejected" && data.actor.role === "child" && <button className="button secondary" disabled={busy} onClick={() => api("submission.resubmit", { id: application.id, payload: { assessmentId: assessment.id }, note: application.note }).catch(() => {})}>重新提交奖励申请</button>}</> : score.eligible ? <><p>已达到 95% 标准，可申请 {formatDuration(score.groups * (reward?.rewardSeconds ?? 300))} 奖励。</p>{data.actor.role === "child" && <button className="button primary" disabled={busy || !reward?.active} onClick={() => api("assessment.self-reward", { id: assessment.id }).catch(() => {})}>{reward?.active ? "申请自测奖励" : "奖励规则已停用"}</button>}</> : <p>正确率未达到 95%，没有奖励。复习错词后再试一次。</p>}
    </div>}
    <div className="assessment-results">{answers.map(item => {
    const word = data.words.find(w => w.id === item.wordId);
    return <div key={item.wordId}><Badge status={item.correct ? "approved" : "rejected"}>{item.correct ? "正确" : "错误"}</Badge><div><strong>{word?.meaning ?? "历史单词"}</strong><small>学生填写：{item.answer || "（空）"}</small>{!item.correct && <small>原词：{word?.term ?? "请查看词库"}</small>}</div></div>;
  })}</div></Modal>;
}
