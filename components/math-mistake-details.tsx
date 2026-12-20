"use client";

import { useRef, useState } from "react";
import { CheckCircle2, FolderOpen, Pencil, Plus, Printer, Sparkles, Trash2 } from "lucide-react";
import { outcomes, testOutcomes, type Outcome } from "@/lib/math-mistake-content";
import { mathCategory } from "@/lib/math-mistake-categories";
import { mathImageUrl, wrongCount, type MathMistakeData, type MathMistakeRecord } from "@/lib/math-mistake-types";
import { beijingInputDate, errorText, fullMathDate, mathEntryTime, parseBeijingInput, shortMathDate, type MathRequest } from "./math-mistake-client";
import { MathQuestionBody, MathQuestionText } from "./math-question-text";
import { Modal } from "./ui";

export function MistakeChips({ record, onTag }: { record: MathMistakeRecord; onTag?: (tag: string) => void }) {
  return <div className="mm-chips">
    <span className="mm-primary-tag" title="一级标签">{mathCategory(record.question)}</span>
    {record.question.stage !== "未分类" && <span>{record.question.stage}{record.question.grade && ` · ${record.question.grade}`}</span>}
    {record.question.topic && !record.question.tags.includes(record.question.topic) && <span>{record.question.topic}</span>}
    {record.question.kind !== "未分类" && <span>{record.question.kind}</span>}
    {record.question.difficulty !== "未标注" && <span>{record.question.difficulty}</span>}
    {record.question.tags.map(tag => onTag ? <button type="button" key={tag} onClick={() => onTag(tag)}>{tag}</button> : <span key={tag}>{tag}</span>)}
  </div>;
}

export function MathMistakeDetails({ record, childId, canManage, canMoveMastery, request, onClose, onEdit, onVariant, onPick, onChange, onDelete }: {
  record: MathMistakeRecord; childId: string; canManage: boolean; canMoveMastery: boolean; request: MathRequest;
  onClose: () => void; onEdit: () => void; onVariant: () => void; onPick: () => void; onChange: () => void; onDelete: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [wrongDraft, setWrongDraft] = useState<string | null>(null);
  const [wrongSnapshot, setWrongSnapshot] = useState<{ updatedAt: string; expectedCount: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome>("wrong");
  const [when, setWhen] = useState(beijingInputDate());
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const eventId = useRef("");

  async function change(body: unknown, completed: () => void = onChange) {
    setError("");
    setBusy(true);
    try {
      await request("", body);
      completed();
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }
  function saveAttempt() {
    try {
      if (!eventId.current) eventId.current = crypto.randomUUID();
      const occurredAt = parseBeijingInput(when);
      void change({ action: "event", id: record.id, eventId: eventId.current, outcome, note, occurredAt }, () => {
        setAdding(false); setNote(""); eventId.current = ""; onChange();
      });
    } catch (error) { setError(errorText(error)); }
  }

  return <Modal title={record.question.title || "数学错题"} wide onClose={onClose} dismissible={!busy}>
    <div className="mm-dialog-content">
      {error && <p className="mm-error" role="alert">{error}</p>}
      <div className="mm-section-heading"><MistakeChips record={record} />
        <div className="mm-actions">
          <span className="mm-status" data-mastered={!!record.masteredAt}>{record.masteredAt ? "已掌握" : "待掌握"}</span>
          <a className="icon-button" aria-label="打印本题" title="打印本题" target="_blank" rel="noopener"
            href={`/math/print/${encodeURIComponent(record.id)}?childId=${encodeURIComponent(childId)}&question=1`}><Printer size={18} /></a>
        </div>
      </div>
      <MathQuestionBody question={record.question} image={record.imageId && mathImageUrl(childId, record.imageId)} />
      {record.question.source && <p className="mm-muted">来源 · {record.question.source}</p>}
      {canManage && <>
        {(record.question.answer || record.question.solution || record.question.errorNote) && <details>
          <summary>答案、解析与错因</summary>
          {record.question.answer && <><h4>参考答案</h4><MathQuestionText text={record.question.answer} /></>}
          {record.question.solution && <><h4>解题过程</h4><MathQuestionText text={record.question.solution} /></>}
          {record.question.errorNote && <><h4>错因与备注</h4><MathQuestionText text={record.question.errorNote} /></>}
        </details>}
        <div className="mm-actions">
          <button type="button" className="button secondary" disabled={busy} onClick={onEdit}><Pencil size={17} />编辑题目</button>
          <button type="button" className="button secondary" disabled={busy || !record.childConfirmedAt} onClick={onPick}><Plus size={17} />原题加入试卷</button>
          <button type="button" className="button secondary" disabled={busy} onClick={onVariant}><Sparkles size={17} />相似题</button>
          {canMoveMastery && <button type="button" className="button secondary" disabled={busy} onClick={() => void change({ action: "mastery", id: record.id, mastered: !record.masteredAt })}>
            {record.masteredAt ? <FolderOpen size={17} /> : <CheckCircle2 size={17} />}{record.masteredAt ? "移回待掌握" : "移入已掌握"}
          </button>}
        </div>
      </>}
      <div className="mm-actions">
        <span className="mm-status" data-mastered={!!record.childConfirmedAt}>{record.childConfirmedAt ? "孩子已确认 · 可抽查" : "待孩子确认掌握"}</span>
        {!canManage && <button type="button" className={record.childConfirmedAt ? "button secondary" : "button primary"} disabled={busy}
          onClick={() => void change({ action: "child.confirm", id: record.id, updatedAt: record.updatedAt, confirmed: !record.childConfirmedAt })}>
          {record.childConfirmedAt ? "撤回掌握确认" : "我已掌握，可以抽查"}
        </button>}
      </div>
      <section className="mm-history" aria-label="错题记录">
        <div className="mm-section-heading"><h3>错题记录 <small>原题错误 {wrongCount(record)} 次</small></h3>
          {canManage && <div className="mm-actions">
            <button type="button" className="text-button" disabled={busy} onClick={() => {
              setWrongDraft(wrongDraft === null ? String(wrongCount(record)) : null);
              setWrongSnapshot({ updatedAt: record.updatedAt, expectedCount: wrongCount(record) });
            }}>{wrongDraft === null ? "修改错误次数" : "取消修改"}</button>
            <button type="button" className="button primary" disabled={busy || !record.childConfirmedAt} onClick={() => setAdding(value => !value)}>{adding ? "取消登记" : "登记一次复查"}</button>
          </div>}
        </div>
        {wrongDraft !== null && wrongSnapshot && <form className="mm-event-form" onSubmit={event => {
          event.preventDefault();
          if (!/^\d+$/.test(wrongDraft)) return;
          void change({ action: "wrong-count", id: record.id, ...wrongSnapshot, count: Number(wrongDraft) }, () => {
            setWrongDraft(null); onChange();
          });
        }}>
          <label>累计错误次数<input type="number" inputMode="numeric" min={0} max={100000} step={1} required value={wrongDraft} disabled={busy}
            onChange={event => setWrongDraft(event.target.value)} /></label>
          <small className="mm-muted">可补记纸上测试的累计次数。修正仅用于错题次数统计。</small>
          <button className="button primary" disabled={busy}>保存错误次数</button>
        </form>}
        {adding && record.childConfirmedAt && <div className="mm-event-form">
          <div className="mm-result-inputs">
            <label>复查结果 <select value={outcome} onChange={e => setOutcome(e.target.value as Outcome)}>{Object.entries(testOutcomes).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
            <label>复查时间（北京时间）<input type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} /></label>
          </div>
          <label>备注 <input value={note} maxLength={2000} onChange={e => setNote(e.target.value)} /></label>
          <button type="button" disabled={busy} className="button primary" onClick={saveAttempt}>保存复查记录</button>
        </div>}
        <ol className="mm-timeline">
          {record.events.map(event => <li key={event.id}><span>{fullMathDate(event.occurredAt)}</span><strong>{outcomes[event.outcome]}</strong><span>{event.paperTitle ? `纸质抽查 · ${event.paperTitle} · ${event.variant ? "相似题" : "原题"}` : "单题复查"}{event.note && ` · ${event.note}`}</span></li>)}
          <li><time dateTime={record.createdAt} title="北京时间">{mathEntryTime(record.createdAt)}</time><strong>错题录入</strong>{!record.wrongCountAdjustment && <span>记为首次错误</span>}</li>
        </ol>
        {record.masteredAt && <p className="mm-muted">掌握归档 · {fullMathDate(record.masteredAt)}</p>}
      </section>
      {canManage && <button type="button" className="button danger mm-delete" disabled={busy} onClick={() => {
        if (window.confirm("永久删除此错题和单题复查记录？已保存的试卷会保留出卷时的题面。")) {
          void change({ action: "delete", id: record.id, updatedAt: record.updatedAt }, onDelete);
        }
      }}><Trash2 size={16} />删除错题</button>}
    </div>
  </Modal>;
}

export function MathMistakeStats({ data, onTopic }: { data: MathMistakeData; onTopic: (topic: string) => void }) {
  const mastered = data.mistakes.filter(record => record.masteredAt).length;
  const tested = data.papers.filter(paper => paper.testedAt);
  const summarize = (variant: boolean) => {
    const all = tested.flatMap(paper => paper.items).filter(item => item.variant === variant && item.outcome);
    const correct = all.filter(item => item.outcome === "correct").length;
    return {
      correct, wrong: all.filter(item => item.outcome === "wrong").length, skipped: all.filter(item => item.outcome === "skipped").length,
      rate: all.length ? `${Math.round(correct / all.length * 100)}%` : "—"
    };
  };
  const topics = new Map<string, { total: number; mastered: number; wrong: number }>();
  const distributions = [new Map<string, number>(), new Map<string, number>(), new Map<string, number>()];
  const latest = tested.filter(paper => paper.testedAt).sort((a, b) => b.testedAt!.localeCompare(a.testedAt!)).slice(0, 5);
  for (const record of data.mistakes) {
    const topic = record.question.topic || "未分类";
    const stats = topics.get(topic) ?? { total: 0, mastered: 0, wrong: 0 };
    stats.total++;
    stats.mastered += Number(Boolean(record.masteredAt));
    stats.wrong += wrongCount(record);
    topics.set(topic, stats);
    const labels = [[record.question.stage], [record.question.kind], record.question.tags];
    for (const [index, list] of labels.entries()) {
      for (const label of list) distributions[index].set(label, (distributions[index].get(label) ?? 0) + 1);
    }
  }
  return <div className="mm-stats">
    <section className="mm-card mm-points">
      <div className="mm-section-heading"><h3>错题积分</h3><strong>{data.points.total} 分</strong></div>
      <details>
        <summary>计分规则与记录</summary>
        <p className="mm-muted">每次通过 +20 分。原题及其相似题合计，第 1、2 次答错各扣 40 分，第 3 次起每次扣 80 分。首次录入和未作答不计分。</p>
        {!data.points.recent.length ? <p className="mm-muted">暂无已确认的抽查结果。</p> : <ul className="mm-points-history">
          {data.points.recent.map(entry => <li key={entry.id}><span>{entry.title} <small>{shortMathDate(entry.occurredAt)} · {
            entry.kind === "variant" ? "相似题" : entry.kind === "practice" ? "单题复查" : "原题"
          } · {entry.wrongNumber ? `第 ${entry.wrongNumber} 次答错` : entry.outcome === "correct" ? "通过" : "未作答"}</small></span>
            <strong>{entry.points > 0 ? "+" : ""}{entry.points}</strong></li>)}
        </ul>}
      </details>
    </section>
    <div className="mm-metrics">{[
      ["在库错题", data.mistakes.length], ["待掌握", data.mistakes.length - mastered],
      ["已掌握", mastered], ["已测试试卷", tested.length]
    ].map(([label, number]) => <div className="mm-card" key={label}><span>{label}</span><strong>{number}</strong></div>)}</div>
    <section className="mm-card"><h3>知识点与掌握情况</h3>
      {topics.size ? <div className="mm-table-scroll"><table className="mm-table"><thead><tr><th>知识点</th><th>错题</th><th>已掌握</th><th>原题错误次数</th></tr></thead><tbody>
        {[...topics].sort((a, b) => b[1].total - a[1].total).map(([topic, stats]) => <tr key={topic}><th><button type="button" className="text-button" onClick={() => onTopic(topic)}>{topic}</button></th><td>{stats.total}</td><td>{stats.mastered}</td><td>{stats.wrong}</td></tr>)}
      </tbody></table></div> : <p className="mm-muted">录入错题后显示知识点分布。</p>}
    </section>
    <div className="mm-stats-grid">
      <section className="mm-card"><h3>分类分布</h3>{["学段", "题型", "标签"].map((label, index) => <div key={label} className="mm-distribution"><strong>{label}</strong>
        <div className="mm-chips">{distributions[index].size ? [...distributions[index]].sort((a, b) => b[1] - a[1]).map(([name, count]) => <span key={name}>{name} · {count}</span>) : <span>暂无</span>}</div></div>)}</section>
      <section className="mm-card"><h3>纸质抽查表现</h3><div className="mm-table-scroll"><table className="mm-table"><thead><tr><th>来源</th><th>正确</th><th>错误</th><th>未作答</th><th>正确率</th></tr></thead><tbody>
        {[false, true].map(variant => { const summary = summarize(variant); return <tr key={String(variant)}><th>{variant ? "相似题" : "原题"}</th><td>{summary.correct}</td><td>{summary.wrong}</td><td>{summary.skipped}</td><td>{summary.rate}</td></tr>; })}
      </tbody></table></div>
        {latest.length > 0 && <div className="mm-distribution"><strong>最近测试</strong>{latest.map(paper => <p key={paper.id}>{shortMathDate(paper.testedAt!)} · {paper.title}</p>)}</div>}
      </section>
    </div>
  </div>;
}
