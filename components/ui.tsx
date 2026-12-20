"use client";
import { useEffect, useRef, useState } from "react";
import { X, LoaderCircle, Inbox, Volume2 } from "lucide-react";
import { browserSpeechPlan, wordPronunciation, type PronunciationChoice, type PronunciationContext } from "@/lib/word-pronunciation";
import { playPronunciation, stopPronunciation, warmSpeechVoices, type PlaybackState } from "@/lib/speech-playback";
let openModalCount = 0;
let previousBodyOverflow = "";
export function Modal({ title, children, onClose, wide = false, dismissible = true, footer }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean; dismissible?: boolean; footer?: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current!; dialog.showModal(); if (openModalCount++ === 0) previousBodyOverflow = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { if (--openModalCount === 0) document.body.style.overflow = previousBodyOverflow; dialog.close(); }; }, []);
  return <dialog className={`modal ${wide ? "wide" : ""} ${footer ? "with-footer" : ""}`} ref={ref} onCancel={e => { e.preventDefault(); e.stopPropagation(); if (dismissible) onClose(); }} onClick={e => { if (dismissible && e.target === ref.current) onClose(); }}><div className="modal-inner"><header><h2>{title}</h2>{dismissible && <button type="button" className="icon-button" onClick={onClose} aria-label="关闭"><X size={22} /></button>}</header>{footer ? <><div className="modal-body">{children}</div><footer className="modal-footer">{footer}</footer></> : children}</div></dialog>;
}
export function Form({ children, onSubmit, label = "保存", danger = false }: { children: React.ReactNode; onSubmit: (f: FormData) => Promise<unknown>; label?: string; danger?: boolean }) {
  const [busy, setBusy] = useState(false);
  return <form className="stack-form" onSubmit={async e => { e.preventDefault(); if (busy) return; setBusy(true); const f = new FormData(e.currentTarget); try { await onSubmit(f); } catch {} finally { setBusy(false); } }}>{children}<button disabled={busy} className={`button ${danger ? "danger" : "primary"}`}>{busy && <LoaderCircle size={18} className="spin" />}{busy ? "正在保存…" : label}</button></form>;
}
export function Empty({ title = "这里还没有记录", text, children }: { title?: string; text?: string; children?: React.ReactNode }) { return <div className="empty"><span className="empty-icon"><Inbox size={26} /></span><h3>{title}</h3>{text && <p>{text}</p>}{children}</div>; }
export function Badge({ status, children }: { status?: string; children?: React.ReactNode }) {
  const map: Record<string, string> = { available: "待领取", claimed: "学习中", pending: "待审核", completed: "已完成", approved: "已通过", rejected: "已退回", voided: "已作废", active: "已启用", archived: "已归档", new: "新词学习", review: "历史复习" };
  return <span className={`badge ${status || ""}`}>{children || map[status || ""] || status}</span>;
}
export function Speak({ term, word, accent = "UK", onError, concealTerm = false, label, sentence = false }: { term: string; word?: PronunciationContext; accent?: "UK" | "US"; onError?: (s: string) => void; concealTerm?: boolean; label?: string; sentence?: boolean }) {
  const readings = wordPronunciation(term, accent, word);
  const [selected, setSelected] = useState<string>(), [expanded, setExpanded] = useState(false), [error, setError] = useState("");
  const request = useRef<number | undefined>(undefined);
  const [state, setState] = useState<PlaybackState>("idle");
  const [slowStart,setSlowStart]=useState(false);
  const startHintTimer=useRef<number|undefined>(undefined);
  const reportState=(next:PlaybackState)=>{window.clearTimeout(startHintTimer.current);startHintTimer.current=undefined;setSlowStart(false);setState(next);if(next==="loading")startHintTimer.current=window.setTimeout(()=>setSlowStart(true),500);};
  const selectionKey = JSON.stringify([term, accent, sentence, word?.meaning, word?.grammar, word?.phoneticUK, word?.phoneticUS]);
  useEffect(() => { setSelected(undefined); setExpanded(false); setError(""); setState("idle"); warmSpeechVoices(); return () => { if (request.current !== undefined) stopPronunciation(request.current); window.clearTimeout(startHintTimer.current); }; }, [selectionKey]);
  const choice = readings.choices.find(c => c.id === selected) ?? readings.preferred;
  const name = label || `${concealTerm ? "" : `${term} `}${accent === "UK" ? "英式" : "美式"}发音`;
  function speak(reading = choice) {
    if (readings.choices.length && !reading) { setExpanded(true); return; }
    setError(""); setExpanded(false);setSlowStart(false);
    request.current = playPronunciation(browserSpeechPlan(readings.text), accent, message => { setError(message); onError?.(message); }, { sentence, onState: reportState });
  }
  function choose(reading: PronunciationChoice) { setSelected(reading.id); speak(reading); }
  return <span className="speech-control">
    <button type="button" className="speech-button" aria-label={name} aria-busy={state === "loading"} aria-pressed={state === "playing"} title={`Chrome语音合成 · ${accent === "UK" ? "英式" : "美式"}英语${sentence ? "优先" : ""}${!concealTerm&&choice ? ` · 参考音标 ${choice.ipa}` : ""}`} onClick={() => speak()}>{state === "loading"&&slowStart ? <LoaderCircle size={16} className="spin" /> : <Volume2 size={16} />}<span>{state === "loading"&&slowStart ? "准备朗读…" : state === "playing" ? "播放中" : label || (accent === "UK" ? "英" : "美")}</span></button>
    {readings.choices.length > 1 && <button type="button" className="speech-variants-toggle" aria-label={`选择${accent === "UK" ? "英式" : "美式"}读音`} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>词性</button>}
    {expanded && <span className="speech-variants" role="group" aria-label="按词性选择读音">{readings.choices.map(reading => <button type="button" key={reading.id} onClick={() => choose(reading)}>{reading.label} {reading.ipa}</button>)}</span>}
    {error && <small className="speech-error" role="alert">{error}</small>}
  </span>;
}
export const fieldString = (f: FormData, key: string) => String(f.get(key) ?? "");
export function newRequestKey() { return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,"0")).join(""); }
