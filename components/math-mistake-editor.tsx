"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Camera, ImagePlus, LoaderCircle, Pencil, Plus, Send, X } from "lucide-react";
import { difficulties, emptyQuestion, hasImageStatement, kinds, saveChatCommand, stages, type MathQuestion } from "@/lib/math-mistake-content";
import { mathCategories, mathCategory } from "@/lib/math-mistake-categories";
import { mathImageUrl, type MathMistakeRecord, type MathMistakeSave } from "@/lib/math-mistake-types";
import { MathQuestionBody, MathQuestionText } from "./math-question-text";
import { errorText, MathDuplicateError, type MathRequest } from "./math-mistake-client";
import { Modal } from "./ui";
import { MathMistakeCrop } from "./math-mistake-crop";

export function PhotoPicker({ onPick, disabled, compact = false, composer = false }: {
  onPick: (file: File) => void; disabled?: boolean; compact?: boolean; composer?: boolean;
}) {
  function choose(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (file) onPick(file);
  }
  return <div className="mm-photo-pickers">
    {!compact && <label className={`button ${composer ? "secondary" : "primary"} mm-photo-button`}><Camera size={18} />拍照<input aria-label="用相机拍题" type="file" accept="image/*" capture="environment" disabled={disabled} onChange={e => choose(e.currentTarget)} /></label>}
    <label className="button secondary mm-photo-button"><ImagePlus size={18} />{compact ? "上传题图" : composer ? "相册" : "从相册选图"}<input aria-label={compact ? "上传题图" : "从相册选择题目照片"} type="file" accept="image/*" disabled={disabled} onChange={e => choose(e.currentTarget)} /></label>
  </div>;
}

type ChatLine = { sender: "parent" | "assistant"; text: string; photo?: string };

export function MathMistakeEditor({ record, childId, request, closed, onSaved }: {
  record?: MathMistakeRecord; childId: string; request: MathRequest; closed: () => void; onSaved: () => void;
}) {
  const [draft, setDraft] = useState(record?.question ?? emptyQuestion);
  const editedMetadata = useRef(new Set<MetadataKey>());
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [duplicate, setDuplicate] = useState<Extract<MathMistakeSave, { duplicates: unknown }> | null>(null);
  const [working, setWorking] = useState<"ai" | "save" | null>(null);
  const [photo, setPhoto] = useState("");
  const [diagram, setDiagram] = useState<string | null | undefined>(undefined);
  const [cropping, setCropping] = useState<{ file: File; diagram: boolean } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [editing, setEditing] = useState(Boolean(record));
  const requestId = useRef("");
  const chatEnd = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLElement>(null);
  const editorTop = useRef<HTMLDivElement>(null);
  const duplicateNotice = useRef<HTMLElement>(null);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    if (editing) editorTop.current?.scrollIntoView({ block: "start" });
    else if (!working && preview.current) preview.current.scrollIntoView({ block: "nearest" });
    else if (chat.length) chatEnd.current?.scrollIntoView({ block: "nearest" });
  }, [editing, chat.length, working]);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => { if (duplicate) duplicateNotice.current?.scrollIntoView({ block: "start" }); }, [duplicate]);

  const visibleImage = diagram === undefined && record?.imageId ? mathImageUrl(childId, record.imageId) : diagram;
  const field = <K extends keyof MathQuestion>(key: K, value: MathQuestion[K]) => {
    setDraft(current => ({ ...current, [key]: value }));
    setDirty(true);
    setDuplicate(null);
  };
  function changeMetadata<K extends MetadataKey>(key: K, value: MathQuestion[K]) {
    editedMetadata.current.add(key);
    field(key, value);
  }
  const close = () => { if ((!dirty && !message.trim()) || window.confirm("当前草稿还未保存，确定关闭吗？")) closed(); };

  async function save(duplicateConfirmation?: string) {
    if (!draft.statement.trim()) { setError("请先填写题目，再录入错题库"); return; }
    setError("");
    setWorking("save");
    try {
      if (!requestId.current) requestId.current = crypto.randomUUID();
      await request<{ id: string }>("", {
        action: record ? "edit" : "create", id: record?.id ?? requestId.current, updatedAt: record?.updatedAt,
        question: draft, photo: diagram, duplicateConfirmation
      });
      onSaved();
    } catch (error) {
      if (error instanceof MathDuplicateError) setDuplicate(error.match);
      else setError(errorText(error));
    } finally {
      setWorking(null);
    }
  }

  async function send(instruction: string, attachment?: string) {
    const text = instruction.trim();
    if ((!text && !attachment) || working) return;
    setError("");
    if (!attachment && saveChatCommand.test(text)) {
      await save();
      return;
    }
    setChat(lines => [...lines, { sender: "parent", text, photo: attachment }]);
    setMessage("");
    setWorking("ai");
    const abort = new AbortController();
    controller.current = abort;
    try {
      const result = await request<{ message: string; question: MathQuestion | null }>("/assistant", {
        mode: "draft", current: draft, mistakeId: record?.id,
        message: text || "请识别这张照片中的错题，保留题目条件和选项。", photo: attachment || photo || undefined
      }, abort.signal);
      setChat(lines => [...lines, { sender: "assistant", text: result.message }]);
      if (result.question) {
        const recognized = result.question;
        setDraft(current => {
          const updated = { ...recognized };
          for (const key of editedMetadata.current) Object.assign(updated, { [key]: current[key] });
          if (hasImageStatement(current)) {
            updated.statementFormat = "image";
            updated.statement = current.statement;
          }
          return updated;
        });
        setDirty(true);
        setDuplicate(null);
      }
    } catch (error) {
      setMessage(text || (attachment ? "请识别这张照片中的错题。" : ""));
      if (!abort.signal.aborted) setError(errorText(error));
    } finally {
      controller.current = null;
      setWorking(null);
    }
  }

  function acceptCrop(data: string) {
    setCropping(null);
    setDirty(true);
    if (cropping?.diagram) {
      setDiagram(data);
      setDuplicate(null);
    } else {
      setPhoto(data);
      void send(message, data);
    }
  }

  const hasDraft = Boolean(draft.statement.trim());
  const editorFooter = editing ? <div className="mm-footer-actions mm-editor-actions">
    <button type="button" className="button secondary" onClick={() => setEditing(false)} disabled={Boolean(working)}><ArrowLeft size={17} />{hasDraft ? "返回预览" : "返回对话"}</button>
    {record && hasDraft && <button type="button" className="button primary" disabled={Boolean(working)} onClick={() => void save()}>保存修改</button>}
  </div> : <form className="mm-chat-composer" onSubmit={event => { event.preventDefault(); void send(message); }}>
    <textarea rows={1} maxLength={2200} value={message} onChange={event => setMessage(event.target.value)}
      readOnly={Boolean(working)} aria-label="给 DeepSeek 的指令" placeholder="输入题目，或告诉我怎么改"
      onKeyDown={event => {
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229 &&
          window.matchMedia("(pointer: fine)").matches) {
          event.preventDefault();
          void send(message);
        }
      }} />
    <div className="mm-chat-tools">
      <PhotoPicker onPick={file => setCropping({ file, diagram: false })} disabled={Boolean(working)} composer />
      {working === "ai" ? <button type="button" className="text-button" onClick={() => controller.current?.abort()}>停止</button> :
        <button className="button primary" aria-label="发送" disabled={Boolean(working) || !message.trim()}><Send size={17} />发送</button>}
    </div>
  </form>;

  return <>
    <Modal title={record ? "编辑数学错题" : "录入数学错题"} wide onClose={close} dismissible={!working}
      footer={<>{error && <p className="mm-error" role="alert">{error}</p>}{editorFooter}</>}>
      {duplicate && <section className="mm-duplicate" ref={duplicateNotice} aria-label="重复题目核对">
        <h3>{duplicate.confirmation ? "发现相似题，请核对" : "同一道题已在错题库"}</h3>
        <p>{duplicate.confirmation ? "请对照题目条件、数值和配图。确认是不同题后可以继续保存。" : "请使用已有题目。也可以修改当前题面后重新检查。"}</p>
        <div className="mm-duplicate-grid">
          <article className="mm-card"><strong>当前草稿</strong><MathQuestionBody question={draft} image={visibleImage} />
          </article>
          {duplicate.duplicates.map(candidate => <article className="mm-card" key={candidate.id}>
            <strong>{candidate.title || "库中错题"}</strong><MathQuestionBody question={candidate} image={candidate.imageId && mathImageUrl(childId, candidate.imageId)} />
          </article>)}
        </div>
        {duplicate.confirmation && <button type="button" className="button primary" disabled={Boolean(working)}
          onClick={() => void save(duplicate.confirmation!)}>确认是不同题，继续保存</button>}
      </section>}
      {editing ? <div className="mm-manual" ref={editorTop}>
        <fieldset className="mm-fields-grid" disabled={Boolean(working)}>
          <label className="mm-span">标题<input maxLength={100} value={draft.title} onChange={e => field("title", e.target.value)} /></label>
          {!hasImageStatement(draft) && <label className="mm-span">题目内容<textarea rows={6} maxLength={12000} placeholder="公式用 $...$，独立公式用 $$...$$" value={draft.statement} onChange={e => field("statement", e.target.value)} /></label>}
          <div className="mm-span mm-attachment">
            <PhotoPicker compact onPick={file => setCropping({ file, diagram: true })} />
            {visibleImage && <><img className={hasImageStatement(draft) ? "mm-diagram mm-image-statement" : "mm-diagram"} src={visibleImage}
              alt={hasImageStatement(draft) ? "完整题面" : "题目配图"} />
              {hasImageStatement(draft) ? <button type="button" className="text-button" onClick={() => {
                setDraft(current => ({ ...current, statement: "", statementFormat: undefined }));
                setDiagram(null); setDirty(true); setDuplicate(null);
              }}>改用文字录入题面</button> : <button type="button" className="text-button"
                onClick={() => { setDirty(true); setDiagram(null); setDuplicate(null); }}>移除配图</button>}</>}
          </div>
          <details className="mm-span mm-chat-details">
            <summary>分类与标签</summary>
            <QuestionMetadata draft={draft} change={changeMetadata} />
          </details>
          <details className="mm-span mm-chat-details">
            <summary>答案与备注</summary>
            <div className="mm-fields-grid">
              <label>来源<input maxLength={150} value={draft.source} onChange={e => field("source", e.target.value)} /></label>
              <label className="mm-span">参考答案<textarea rows={2} maxLength={4000} value={draft.answer} onChange={e => field("answer", e.target.value)} /></label>
              <label className="mm-span">解题过程<textarea rows={4} maxLength={12000} value={draft.solution} onChange={e => field("solution", e.target.value)} /></label>
              <label className="mm-span">错因与备注<textarea rows={2} maxLength={2000} value={draft.errorNote} onChange={e => field("errorNote", e.target.value)} /></label>
            </div>
          </details>
        </fieldset>
      </div> : <div className="mm-chat-thread">
        {!chat.length && !hasDraft && !working && <div className="mm-chat-start">
          <p>拍下错题，或直接输入题目。</p>
          <button type="button" className="text-button" onClick={() => setEditing(true)}><Pencil size={16} />手动录入</button>
        </div>}
        <div className="mm-chat-messages" role="log" aria-label="错题对话">
          {chat.map((line, index) => <div key={index} className={line.sender}>
            {line.photo && <img src={line.photo} alt="已裁剪的题目照片" />}
            {line.text && <p>{line.text}</p>}
          </div>)}
          {working === "ai" && <div className="assistant mm-chat-progress"><LoaderCircle size={17} className="spin" />正在整理题目…</div>}
        </div>
        {!hasDraft && chat.length > 0 && !working && <button type="button" className="text-button mm-manual-fallback" onClick={() => setEditing(true)}><Pencil size={16} />手动录入</button>}
        <div ref={chatEnd} />
        {hasDraft && <section className="mm-preview mm-chat-draft" aria-label="题目预览" ref={preview}>
          <div className="mm-section-heading"><h3>{draft.title || "题目预览"}</h3>
            <button className="text-button" type="button" disabled={Boolean(working)} onClick={() => setEditing(true)}><Pencil size={16} />手动修改</button></div>
          <MathQuestionBody question={draft} image={visibleImage} />
          <details className="mm-chat-details">
            <summary>分类与标签{draft.tags.length ? ` · ${draft.tags.length} 个标签` : ""}</summary>
            <fieldset className="mm-fields-grid" disabled={Boolean(working)}><QuestionMetadata draft={draft} change={changeMetadata} /></fieldset>
          </details>
          {(draft.answer || draft.solution) && <details className="mm-chat-details"><summary>参考答案与解析</summary>
            {draft.answer && <MathQuestionText text={draft.answer} />}{draft.solution && <MathQuestionText text={draft.solution} />}
          </details>}
          <div className="mm-footer-actions"><button type="button" className="button primary" disabled={Boolean(working)} onClick={() => void save()}>
            {working === "save" && <LoaderCircle size={17} className="spin" />}{record ? "保存修改" : "录入错题库"}
          </button></div>
        </section>}
      </div>}
    </Modal>
    {cropping && <MathMistakeCrop file={cropping.file} purpose={cropping.diagram ? "diagram" : "question"} onClose={() => setCropping(null)} onCrop={acceptCrop} />}
  </>;
}

type MetadataKey = "stage" | "grade" | "topic" | "category" | "kind" | "difficulty" | "tags";

function QuestionMetadata({ draft, change }: {
  draft: MathQuestion; change: <K extends MetadataKey>(key: K, value: MathQuestion[K]) => void;
}) {
  const [tag, setTag] = useState("");
  const cleanTag = tag.trim();
  const canAdd = Boolean(cleanTag) && !draft.tags.includes(cleanTag) && draft.tags.length < 16;

  function add() {
    if (!canAdd) return;
    change("tags", [...draft.tags, cleanTag]);
    setTag("");
  }

  return <div className="mm-fields-grid mm-span mm-question-metadata">
    <label>学段<select value={draft.stage} onChange={e => change("stage", e.target.value as MathQuestion["stage"])}>{stages.map(value => <option key={value}>{value}</option>)}</select></label>
    <label>年级<input maxLength={20} value={draft.grade} placeholder="如八年级" onChange={e => change("grade", e.target.value)} /></label>
    <label>一级标签<select value={draft.category ?? ""} onChange={e => change("category", (e.target.value || undefined) as MathQuestion["category"])}>
      <option value="">自动 · {mathCategory({ ...draft, category: undefined })}</option>{mathCategories.map(value => <option key={value}>{value}</option>)}
    </select></label>
    <label>知识点<input maxLength={50} value={draft.topic} onChange={e => change("topic", e.target.value)} /></label>
    <label>题型<select value={draft.kind} onChange={e => change("kind", e.target.value as MathQuestion["kind"])}>{kinds.map(value => <option key={value}>{value}</option>)}</select></label>
    <label>难度<select value={draft.difficulty} onChange={e => change("difficulty", e.target.value as MathQuestion["difficulty"])}>{difficulties.map(value => <option key={value}>{value}</option>)}</select></label>
    <div className="mm-span mm-question-tags">
      <div className="mm-actions"><input aria-label="新增二级标签" value={tag} maxLength={30} placeholder="新增二级标签"
        onChange={e => setTag(e.target.value)} onKeyDown={e => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); add(); }
        }} />
        <button type="button" className="button secondary" disabled={!canAdd} onClick={add}><Plus size={16} />添加</button>
      </div>
      <div className="mm-chips">{draft.tags.map(value => <button type="button" key={value} aria-label={`删除标签 ${value}`}
        onClick={() => change("tags", draft.tags.filter(item => item !== value))}>{value}<X size={13} /></button>)}</div>
    </div>
  </div>;
}
