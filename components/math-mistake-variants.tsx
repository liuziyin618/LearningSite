"use client";

import { useEffect, useRef, useState } from "react";
import { Bookmark, LoaderCircle, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import type { MathQuestion } from "@/lib/math-mistake-content";
import type { MathMistakeRecord, MathSavedVariant } from "@/lib/math-mistake-types";
import { errorText, type MathRequest } from "./math-mistake-client";
import { MathQuestionText } from "./math-question-text";
import { Modal } from "./ui";

export type VariantDraft = { id: string; question: MathQuestion; updatedAt?: string };

export function MathVariants({ record, request, onClose, onPick, onUpdate, onRemove, picked }: {
  record: MathMistakeRecord; request: MathRequest; onClose: () => void;
  onPick: (candidate: VariantDraft) => void; onUpdate: (candidate: VariantDraft) => void;
  onRemove: (id: string) => void; picked: Set<string>;
}) {
  const [items, setItems] = useState<VariantDraft[]>([]);
  const [editing, setEditing] = useState<VariantDraft | null>(null);
  const [advice, setAdvice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"load" | "generate" | "save" | null>("load");
  const [loadFailed, setLoadFailed] = useState(false);
  const active = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void request<MathSavedVariant[]>(`/variants/${encodeURIComponent(record.id)}`, undefined, controller.signal)
      .then(setItems)
      .catch(err => {
        if (!controller.signal.aborted) { setError(errorText(err)); setLoadFailed(true); }
      })
      .finally(() => { if (!controller.signal.aborted) setBusy(null); });
    return () => { controller.abort(); active.current?.abort(); };
  }, [record.id, request]);

  async function generate() {
    setError("");
    setBusy("generate");
    const controller = new AbortController();
    active.current = controller;
    try {
      const result = await request<{ variants: MathQuestion[] }>("/assistant", {
        mode: "variants", mistakeId: record.id, message: advice, current: record.question
      }, controller.signal);
      if (!controller.signal.aborted) {
        setItems(current => [...result.variants.map(question => ({ id: crypto.randomUUID(), question })), ...current]);
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(errorText(err));
    } finally {
      active.current = null;
      setBusy(null);
    }
  }

  async function save(candidate: VariantDraft, keep: boolean) {
    if (!candidate.question.statement.trim()) { setError("请填写题面"); return; }
    setError("");
    setBusy("save");
    try {
      const value = keep || candidate.updatedAt ? await request<MathSavedVariant>("", {
        action: "variant.save", mistakeId: record.id, ...candidate
      }) : candidate;
      setItems(current => current.map(item => item.id === value.id ? value : item));
      setEditing(null);
      onUpdate(value);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function remove(candidate: VariantDraft) {
    if (candidate.updatedAt && !window.confirm("删除这道相似题？已生成的试卷会保留原题面。")) return;
    setError("");
    setBusy("save");
    try {
      if (candidate.updatedAt) await request("", {
        action: "variant.delete", mistakeId: record.id, id: candidate.id, updatedAt: candidate.updatedAt
      });
      setItems(current => current.filter(item => item.id !== candidate.id));
      onRemove(candidate.id);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  const changeText = (field: "title" | "statement" | "answer" | "solution", value: string) => {
    setEditing(current => current && { ...current, question: { ...current.question, [field]: value } });
  };

  return <Modal title="相似题" wide onClose={onClose} dismissible={busy !== "save"} footer={
    <div className="mm-footer-actions">
      {error && <p role="alert" className="mm-error">{error}</p>}
      {editing ? <>
        <button type="button" className="button secondary" disabled={Boolean(busy)} onClick={() => { setEditing(null); setError(""); }}>返回</button>
        <button type="button" className="button primary" disabled={Boolean(busy)} onClick={() => void save(editing, false)}>保存修改</button>
        {!editing.updatedAt && <button type="button" disabled={Boolean(busy)} className="button secondary" onClick={() => void save(editing, true)}>保存并保留</button>}
      </> : <button type="button" className="button secondary" disabled={busy === "save"} onClick={onClose}>完成</button>}
    </div>
  }>
    <div className="mm-dialog-content">
      {editing ? <>
        <label>标题<input value={editing.question.title} maxLength={100} onChange={e => changeText("title", e.target.value)} /></label>
        <label>题面<textarea value={editing.question.statement} maxLength={12000} rows={5} onChange={e => changeText("statement", e.target.value)} /></label>
        <label>参考答案<textarea value={editing.question.answer} maxLength={4000} rows={2} onChange={e => changeText("answer", e.target.value)} /></label>
        <label>解析<textarea value={editing.question.solution} maxLength={12000} rows={4} onChange={e => changeText("solution", e.target.value)} /></label>
      </> : <>
        <form className="mm-variant-generate" onSubmit={e => { e.preventDefault(); void generate(); }}>
          <input aria-label="出题建议" value={advice} onChange={e => setAdvice(e.target.value)} maxLength={2200} placeholder="出题建议（选填）" />
          <button type="submit" className="button primary" disabled={Boolean(busy) || loadFailed}>
            {busy === "generate" ? <LoaderCircle size={17} className="spin" /> : <Sparkles size={17} />}
            {items.length ? "再生成一批" : "生成一批"}
          </button>
        </form>
        {busy === "load" && <p role="status" className="mm-muted">正在加载已保留的相似题…</p>}
        {busy === "generate" && <p role="status" className="mm-muted">正在生成相似题…</p>}
        {!items.length && !busy && !loadFailed && <p className="mm-muted">暂无相似题。</p>}
        {items.map(item => <article className="mm-card mm-variant-card" key={item.id}>
          <div className="mm-section-heading"><h3>{item.question.title || "相似题"}</h3>
            <span className="mm-status" data-mastered={Boolean(item.updatedAt)}>{item.updatedAt ? "已保留" : "候选"}</span>
          </div>
          <MathQuestionText text={item.question.statement} />
          {(item.question.answer || item.question.solution) && <details><summary>参考答案与解析</summary>
            <MathQuestionText text={item.question.answer} /><MathQuestionText text={item.question.solution} />
          </details>}
          <div className="mm-actions">
            {!item.updatedAt && <button type="button" className="button secondary" disabled={Boolean(busy)} onClick={() => void save(item, true)}><Bookmark size={16} />保留</button>}
            <button type="button" className="icon-button" aria-label="编辑相似题" title="编辑相似题" disabled={Boolean(busy)} onClick={() => { setEditing(item); setError(""); }}><Pencil size={17} /></button>
            <button type="button" className="icon-button" aria-label={item.updatedAt ? "删除相似题" : "移除候选题"} title={item.updatedAt ? "删除相似题" : "移除候选题"} disabled={Boolean(busy)} onClick={() => void remove(item)}><Trash2 size={17} /></button>
            <button type="button" className="button secondary" aria-pressed={picked.has(item.id)} disabled={Boolean(busy) || !record.childConfirmedAt} onClick={() => onPick(item)}>
              <Plus size={16} />{!record.childConfirmedAt ? "待孩子确认掌握" : picked.has(item.id) ? "已选入试卷" : "加入试卷"}
            </button>
          </div>
        </article>)}
      </>}
    </div>
  </Modal>;
}
