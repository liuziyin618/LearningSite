"use client";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { useLearning } from "./learning-context";
import { Modal } from "./ui";

export function RemoveWordButton({ word, onRemoved, hideTerm = false }: { word: { id: string; term: string }; onRemoved?: () => void; hideTerm?: boolean }) {
  const { data, api, busy } = useLearning();
  const [confirm, setConfirm] = useState(false);
  if (!data.child) return null;
  return <><button type="button" className="text-button muted" disabled={busy} onClick={() => setConfirm(true)}><Trash2 size={15} />删除此词</button>
    {confirm && <Modal title="删除此词" onClose={() => setConfirm(false)}>
      <p>{hideTerm ? "当前单词" : <strong>{word.term}</strong>}将从{data.actor.role === "child" ? "你的" : `${data.child.name}的`}词库、待学任务及所有后续复习中移除，不再派发。</p>
      <p className="muted">历史完成记录和已发奖励保留。删除不算学会，不增加新词完成量或奖励。涉及此词的未完成测验会取消，可重新发起。</p>
      <div className="modal-actions"><button type="button" className="button secondary" disabled={busy} onClick={() => setConfirm(false)}>取消</button><button type="button" className="button primary" disabled={busy} onClick={async () => { try { await api("word.remove", { wordId: word.id }); setConfirm(false); onRemoved?.(); } catch {} }}>确认删除</button></div>
    </Modal>}
  </>;
}
