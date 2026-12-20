"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ClipboardCheck, LoaderCircle } from "lucide-react";
import { outcomes, testOutcomes, type MathGrading, type Outcome } from "@/lib/math-mistake-content";
import type { MathPaperItem } from "@/lib/math-mistake-types";
import { beijingInputDate, errorText, fullMathDate, parseBeijingInput, requestMathMistake } from "./math-mistake-client";
import { MathMistakeCrop } from "./math-mistake-crop";
import { PhotoPicker } from "./math-mistake-editor";
import { MathQuestionText } from "./math-question-text";
import { Modal } from "./ui";

type GradeContext = {
  childId: string;
  paperId: string;
  testedAt: string | null;
  updatedAt: string;
  itemId: string;
  index: number;
  outcome: Outcome | null;
  review: MathPaperItem["review"];
};

export function MathPaperGradeButton(context: GradeContext) {
  const [open, setOpen] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);
  const router = useRouter();
  return <div className="mp-grade mp-screen-only mm-workspace">
    <div className="mp-grade-controls">
      <button type="button" className="button secondary mp-grade-button" title="判卷"
        aria-label={`第 ${context.index} 题${context.review ? "判卷分析" : "判卷"}`}
        disabled={refreshing} onClick={() => { setSaved(false); setOpen(true); }}>
        <ClipboardCheck size={17} />{context.review ? "判卷分析" : "判卷"}
      </button>
      {context.outcome && <span className="mm-status" data-mastered={context.outcome === "correct"}>{outcomes[context.outcome]}</span>}
      {saved && <span className="mm-muted" role="status">结果已保存</span>}
    </div>
    {open && <GradeQuestion context={context} onClose={() => setOpen(false)} onSaved={() => {
      setOpen(false);
      setSaved(true);
      startTransition(() => router.refresh());
    }} />}
  </div>;
}

function GradeQuestion({ context, onClose, onSaved }: {
  context: GradeContext; onClose: () => void; onSaved: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [photo, setPhoto] = useState("");
  const [analysis, setAnalysis] = useState<MathGrading | null>(context.review?.analysis ?? null);
  const [outcome, setOutcome] = useState<Outcome | "">(context.outcome ?? "");
  const [testedAt, setTestedAt] = useState(beijingInputDate(context.testedAt ?? undefined));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"analysis" | "save" | null>(null);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  async function analyze(cropped: string) {
    setFile(null);
    setPhoto(cropped);
    setError("");
    setBusy("analysis");
    setAnalysis(null);
    setOutcome("");
    const abort = new AbortController();
    controller.current = abort;
    try {
      const result = await requestMathMistake<{ analysis: MathGrading }>(context.childId, "/assistant", {
        mode: "grade", paperId: context.paperId, itemId: context.itemId, photo: cropped
      }, abort.signal);
      setAnalysis(result.analysis);
      setOutcome(result.analysis.suggested === "uncertain" ? "" : result.analysis.suggested);
    } catch (error) {
      if (!abort.signal.aborted) setError(errorText(error));
    } finally {
      controller.current = null;
      setBusy(null);
    }
  }

  async function save() {
    if (!outcome) return;
    setBusy("save");
    setError("");
    try {
      await requestMathMistake(context.childId, "", {
        action: "grade", id: context.paperId, itemId: context.itemId, updatedAt: context.updatedAt,
        testedAt: context.testedAt ?? parseBeijingInput(testedAt), outcome, ...(photo && analysis ? { analysis } : {})
      });
      onSaved();
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(null);
    }
  }

  return <>
    <Modal title={`第 ${context.index} 题判卷`} wide onClose={onClose} dismissible={busy !== "save"} footer={<>
      {error && <p className="mm-error" role="alert">{error}</p>}
      <div className="mm-footer-actions">
        {photo && !analysis && !busy && <button type="button" className="button secondary" onClick={() => void analyze(photo)}>重试分析</button>}
        <button type="button" className="button primary" disabled={Boolean(busy) || !outcome} onClick={() => void save()}>
          {busy === "save" && <LoaderCircle size={17} className="spin" />}
          确认并保存结果
        </button>
      </div>
    </>}>
      <div className="mm-dialog-content mp-grade-dialog">
        <PhotoPicker disabled={Boolean(busy)} onPick={setFile} />
        {!photo && !analysis && <p className="mm-muted">可直接判卷，或拍摄本题解答请 DeepSeek 分析。</p>}
        {photo && <img className="mm-diagram mp-grade-photo" src={photo} alt="已裁剪的手写解答" />}
        {busy === "analysis" && <p className="mm-chat-progress mm-muted" role="status"><LoaderCircle size={17} className="spin" />正在核对手写步骤和答案…</p>}
        {analysis && <>
          <div className="mm-section-heading">
            <strong>DeepSeek 建议 · {analysis.suggested === "uncertain" ? "待人工判断" : outcomes[analysis.suggested]}</strong>
            {!photo && context.review && <span>上次判卷 {fullMathDate(context.review.reviewedAt)}</span>}
          </div>
          <MathQuestionText text={analysis.summary} />
          {analysis.work && <details><summary>识别到的解答</summary><MathQuestionText text={analysis.work} /></details>}
          {analysis.firstError && <div><strong>错误位置</strong><MathQuestionText text={analysis.firstError} /></div>}
          {analysis.nextStep && <div><strong>订正提示</strong><MathQuestionText text={analysis.nextStep} /></div>}
        </>}
        <div className="mm-result-inputs">
          <label>确认结果<select value={outcome} disabled={Boolean(busy)} onChange={e => setOutcome(e.target.value as Outcome | "")}>
            <option value="">请选择</option>{Object.entries(testOutcomes).map(([value, name]) => <option value={value} key={value}>{name}</option>)}
          </select></label>
          {!context.testedAt && <label>测试时间（北京时间）<input type="datetime-local" value={testedAt} disabled={Boolean(busy)} onChange={e => setTestedAt(e.target.value)} /></label>}
        </div>
      </div>
    </Modal>
    {file && <MathMistakeCrop file={file} purpose="grading" onClose={() => setFile(null)} onCrop={image => void analyze(image)} />}
  </>;
}
