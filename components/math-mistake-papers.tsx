"use client";

import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, ClipboardCheck, LoaderCircle, Plus, Printer, Shuffle, X } from "lucide-react";
import { maxPaperSize, testOutcomes, type Outcome } from "@/lib/math-mistake-content";
import { mathImageUrl, type MathMistakeRecord, type MathPaperRecord, type PaperSelection } from "@/lib/math-mistake-types";
import { beijingInputDate, errorText, fullMathDate, parseBeijingInput, shortMathDate, type MathRequest } from "./math-mistake-client";
import { MathQuestionBody } from "./math-question-text";
import { Empty, Modal } from "./ui";

export function PaperLinks({ paperId, childId, canManage }: { paperId: string; childId: string; canManage: boolean }) {
  const url = `/math/print/${encodeURIComponent(paperId)}?childId=${encodeURIComponent(childId)}`;
  return <><a className="button secondary" href={url} target="_blank" rel="noopener"><Printer size={17} />打印试卷</a>
    {canManage && <>
      <a className="button secondary" href={`${url}&answers=1`} target="_blank" rel="noopener">打印参考答案</a>
      <a className="button secondary" href={`${url}#paper-grading`} target="_blank" rel="noopener"><ClipboardCheck size={17} />逐题判卷</a>
    </>}</>;
}

export function PaperList({ papers, childId, canManage, onResults }: {
  papers: MathPaperRecord[]; childId: string; canManage: boolean; onResults: (paper: MathPaperRecord) => void;
}) {
  if (!papers.length) return <Empty title="还没有纸质试卷" text={canManage ? "在错题库选择原题或相似题，再点击组卷。" : "家长创建试卷后会在这里显示。"} />;
  return <div className="mm-paper-list">{papers.map(paper => {
    const wrong = paper.items.filter(i => i.outcome === "wrong").length;
    const total = paper.items.filter(i => i.outcome !== null).length;
    return <article className="mm-card" key={paper.id}>
      <div className="mm-section-heading"><h3>{paper.title}</h3><span className="mm-status" data-mastered={!!paper.testedAt}>{paper.testedAt ? "已测试" : "待测试"}</span></div>
      <p className="mm-muted">{paper.items.length} 题 · 创建于 {shortMathDate(paper.createdAt)}{paper.testedAt && ` · 测试于 ${fullMathDate(paper.testedAt)}`}</p>
      {total > 0 && <p>已登记 {total}/{paper.items.length} · 答对 {paper.items.filter(i => i.outcome === "correct").length} · 答错 {wrong} · 未作答 {paper.items.filter(i => i.outcome === "skipped").length}</p>}
      {paper.note && <p className="mm-note">{paper.note}</p>}
      <div className="mm-actions"><PaperLinks paperId={paper.id} childId={childId} canManage={canManage} />
        {canManage && <button type="button" className="button primary" onClick={() => onResults(paper)}>{paper.testedAt ? "修改测试结果" : "登记测试结果"}</button>}
      </div>
    </article>;
  })}</div>;
}

export function BuildMathPaper({ selected, setSelected, pool, request, onClose, onSaved }: {
  selected: PaperSelection[]; setSelected: (items: PaperSelection[]) => void; pool: MathMistakeRecord[];
  request: MathRequest; onClose: () => void; onSaved: (id: string) => void;
}) {
  const [title, setTitle] = useState(`数学抽查 · ${shortMathDate(new Date().toISOString())}`);
  const [quantity, setQuantity] = useState(5);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const requestId = useRef("");
  const available = pool.filter(item => item.childConfirmedAt && !selected.some(s => s.key === item.id));

  function fillRandomly() {
    const count = Math.min(Math.max(0, Math.floor(quantity || 0)), maxPaperSize - selected.length, available.length);
    const choices = [...available];
    for (let i = choices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [choices[i], choices[j]] = [choices[j], choices[i]];
    }
    setSelected([...selected, ...choices.slice(0, count).map(item => ({
      key: item.id, mistakeId: item.id, title: item.question.title || item.question.topic || "原题"
    }))]);
  }

  function move(index: number, delta: number) {
    const ordered = [...selected];
    const target = index + delta;
    if (target < 0 || target >= ordered.length) return;
    [ordered[target], ordered[index]] = [ordered[index], ordered[target]];
    setSelected(ordered);
  }

  async function savePaper() {
    if (!title.trim() || !selected.length) { setError("请填写试卷名称，至少选择一道题"); return; }
    setBusy(true);
    setError("");
    try {
      if (!requestId.current) requestId.current = crypto.randomUUID();
      const { id } = await request<{ id: string }>("", { action: "paper", id: requestId.current, title, items: selected });
      onSaved(id);
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return <Modal title="组卷与抽查" wide onClose={onClose} dismissible={!busy} footer={<>
    {error && <p className="mm-error" role="alert">{error}</p>}
    <div className="mm-footer-actions"><button type="button" className="button primary" disabled={busy || !selected.length} onClick={() => void savePaper()}>
      {busy ? <LoaderCircle size={17} className="spin" /> : <Printer size={17} />}保存并预览试卷
    </button></div>
  </>}>
    <div className="mm-dialog-content">
      <label>试卷名称 <input value={title} disabled={busy} maxLength={100} onChange={e => setTitle(e.target.value)} /></label>
      <div className="mm-random">
        <label>抽查题数 <input type="number" min={1} max={maxPaperSize} value={quantity} disabled={busy} onChange={e => setQuantity(Number(e.target.value))} /></label>
        <button type="button" className="button secondary" onClick={fillRandomly} disabled={busy || !available.length || selected.length >= maxPaperSize || quantity < 1}>
          <Shuffle size={17} />从当前筛选随机选题
        </button><small className="mm-muted">可抽 {available.length} 题</small>
      </div>
      <h3>已选 {selected.length}/{maxPaperSize} 题</h3>
      {!selected.length && <p className="mm-muted">孩子确认掌握后，才可从当前筛选随机抽题，或勾选原题、相似题。</p>}
      <ol className="mm-selected-list">{selected.map((item, index) => <li key={item.key}>
        <span><b>{index + 1}.</b> {item.title} <small>{item.variant || item.variantId ? "相似题" : "原题"}</small></span>
        <div className="mm-actions">
          <button type="button" className="icon-button" title="上移" aria-label={`上移第 ${index + 1} 题`} disabled={index === 0 || busy} onClick={() => move(index, -1)}><ArrowUp size={18} /></button>
          <button type="button" className="icon-button" title="下移" aria-label={`下移第 ${index + 1} 题`} disabled={index === selected.length - 1 || busy} onClick={() => move(index, 1)}><ArrowDown size={18} /></button>
          <button type="button" className="icon-button" title="移除" aria-label={`移除第 ${index + 1} 题`} disabled={busy} onClick={() => setSelected(selected.filter(entry => entry.key !== item.key))}><X size={18} /></button>
        </div>
      </li>)}</ol>
    </div>
  </Modal>;
}

export function RecordMathResults({ paper, childId, request, onClose, onSaved }: {
  paper: MathPaperRecord; childId: string; request: MathRequest; onClose: () => void; onSaved: () => void;
}) {
  const [testedAt, setTestedAt] = useState(beijingInputDate(paper.testedAt ?? undefined));
  const [note, setNote] = useState(paper.note);
  const [items, setItems] = useState(paper.items.map(item => ({ id: item.id, outcome: item.outcome, note: item.note })));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const change = (index: number, patch: Partial<typeof items[number]>) =>
    setItems(values => values.map((item, i) => i === index ? { ...item, ...patch } : item));

  async function save() {
    setBusy(true);
    setError("");
    try {
      await request("", { action: "results", id: paper.id, updatedAt: paper.updatedAt,
        testedAt: testedAt ? parseBeijingInput(testedAt) : null, note, items });
      onSaved();
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return <Modal title="登记纸质试卷结果" wide dismissible={!busy} onClose={onClose} footer={<>
    {error && <p className="mm-error" role="alert">{error}</p>}
    <div className="mm-footer-actions"><button type="button" className="button primary" disabled={busy} onClick={() => void save()}>{busy ? "正在保存…" : "保存测试结果"}</button></div>
  </>}>
    <div className="mm-dialog-content">
      <h3>{paper.title}</h3>
      <label>测试时间（北京时间）<input type="datetime-local" aria-label="测试时间（北京时间）" value={testedAt} onChange={e => setTestedAt(e.target.value)} /></label>
      <div className="mm-actions"><button type="button" className="button secondary" disabled={busy} onClick={() => setItems(values => values.map(item => ({ ...item, outcome: "correct" })))}>全部标为通过</button></div>
      {paper.items.map((item, index) => <article key={item.id} className="mm-card">
        <div className="mm-section-heading"><h3>{index + 1}. {item.question.title || item.question.topic || "数学题"}</h3><span className="mm-muted">{item.variant ? "相似题" : "原题"}</span></div>
        <details><summary>查看题面</summary><MathQuestionBody question={item.question} image={item.imageId && mathImageUrl(childId, item.imageId)} /></details>
        <div className="mm-result-inputs">
          <label>第 {index + 1} 题结果<select value={items[index].outcome ?? ""} onChange={e => change(index, { outcome: (e.target.value || null) as Outcome | null })}><option value="">待批改</option>{Object.entries(testOutcomes).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
          <label>本题备注 <input maxLength={2000} value={items[index].note} onChange={e => change(index, { note: e.target.value })} /></label>
        </div>
      </article>)}
      <label>整卷备注 <textarea rows={2} maxLength={2000} value={note} onChange={e => setNote(e.target.value)} /></label>
    </div>
  </Modal>;
}
