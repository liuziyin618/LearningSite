"use client";
import { RemoveWordButton } from "./remove-word-button";
import { useEffect, useRef, useState } from "react";
import type { Snapshot } from "@/lib/service";
import { isWeeklyReview } from "@/lib/weekly-review-policy";
import { taskPhaseDictation, type DictationPhase } from "@/lib/task-dictation";
import { isSupplementalReview } from "@/lib/history-review-policy";
import { dateKey } from "@/lib/time";
import { useLearning } from "./learning-context";
import { DictationPrompt } from "./dictation-prompt";
import { Modal, Speak } from "./ui";
import { WordCardBody } from "./word-content";

type DictationOperation = "checking" | "strengthening" | "continuing";

export function TaskDictation({ task, phase }: { task: Snapshot["tasks"][number]; phase: DictationPhase }) {
  const { data, api, refresh, notify, holdBackgroundRefresh } = useLearning();
  const dailyEbbinghaus = data.dailyReviews?.mode === "ebbinghaus";
  const [answer, setAnswer] = useState("");
  const [card, setCard] = useState<{ turn: string; kind: "preview" | "confirmed"; nextReviewDate?: string | null; extraReviews?: number } | null>(null);
  const [continueError, setContinueError] = useState<string | null>(null);
  const [operation, setOperation] = useState<DictationOperation | null>(null);
  const inFlight = useRef(false);
  const releaseRefreshHold = useRef<(() => void) | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
  const state = taskPhaseDictation(task.dictation, task.words, phase);
  const wordIds = [...new Set(state.queue)];
  const item = task.words.find(w => w.wordId === state.queue[state.index]);
  const word = item?.word;
  const turn = `${task.id}:${phase}:${state.index}:${word?.id ?? ""}`;
  const showCard = card?.turn === turn;
  const confirmed = showCard && card.kind === "confirmed";
  const progress = data.words.find(w => w.id === item?.wordId)?.progress;
  const history = task.words.filter(w => w.kind !== "new"), supplemental = history.filter(w => isSupplementalReview(w.kind));
  const historySources = [
    [dailyEbbinghaus ? "到期及逾期复习" : "昨日及到期复习", history.length - supplemental.length],
    ["薄弱词", supplemental.filter(w => w.kind === "supplement_weak").length],
    ["久未练习", supplemental.filter(w => w.kind === "supplement_old").length],
    ["未来 3 天到期", supplemental.filter(w => w.kind === "supplement_soon").length]
  ].filter(([, count]) => Number(count) > 0).map(([label, count]) => `${label} ${count} 个`).join(" · ");
  useEffect(() => {
    setAnswer("");
    setContinueError(null);
    input.current?.focus();
    return () => releaseRefreshHold.current?.();
  }, [turn]);
  useEffect(() => { if (!showCard) input.current?.focus(); }, [showCard]);
  if (!word) return null;

  function reasonForTurn() {
    if (state.lastCorrect === false) return "本轮重写";
    if (state.queue.indexOf(state.queue[state.index]) < state.index) return "错词追加";
    if (phase === "new") return "新词听写";
    if (isWeeklyReview(task)) return "独立周复习";
    if (isSupplementalReview(item?.kind ?? "")) return "补充巩固";
    if (progress?.mistakenYesterday) return "昨日遗忘";
    const addedNow = task.dictation?.reviewStrengthened?.[state.queue[state.index]] ?? 0;
    if (progress && progress.extraReviews > addedNow) return progress.forgottenCount ? "加强复习" : "主动加强";
    if (progress?.reviewIntervalDays) return "固定间隔";
    return "正常到期";
  }

  const startOperation = (next: DictationOperation) => {
    if (inFlight.current) return false;
    inFlight.current = true;
    setOperation(next);
    return true;
  };
  const finishOperation = () => {
    inFlight.current = false;
    setOperation(null);
  };
  const closeCard = () => {
    setCard(null);
    input.current?.focus();
  };
  const resetTurn = () => {
    releaseRefreshHold.current?.();
    releaseRefreshHold.current = undefined;
    setAnswer("");
    closeCard();
  };

  const strengthen = async (openCard: boolean) => {
    if (confirmed || !startOperation("strengthening")) return;
    try {
      await api("task.dictation-strengthen", { taskId: task.id, wordId: word.id, phase, revision: state.revision });
      if (openCard) setCard({ turn, kind: "preview" });
    } catch {}
    finally { finishOperation(); }
  };
  const continueDictation = async () => {
    if (!startOperation("continuing")) return;
    setContinueError(null);
    try {
      await refresh();
      resetTurn();
    } catch { setContinueError("暂时无法加载下一个词，请点击继续重试；正确答案已保存。"); }
    finally { finishOperation(); }
  };
  const checkSpelling = async () => {
    if (confirmed || !answer || !startOperation("checking")) return;
    const release = holdBackgroundRefresh?.();
    releaseRefreshHold.current = release;
    let waitForConfirmation = false;
    try {
      const result = await api("task.dictation", { taskId: task.id, answer, revision: state.revision, phase }, false).catch(() => null);
      if (!result) {
        // A lost response can still correspond to a saved answer; recover the current turn.
        await refresh().catch(() => {});
        return;
      }
      if (result.correct) {
        waitForConfirmation = true;
        setCard({ turn, kind: "confirmed", nextReviewDate: result.nextReviewDate, extraReviews: result.extraReviews });
      } else {
        setAnswer("");
        await refresh().catch(() => notify("暂时无法更新听写进度，请重试", true));
      }
    } finally {
      if (!waitForConfirmation) {
        release?.();
        releaseRefreshHold.current = undefined;
      }
      finishOperation();
    }
  };
  return <div className="task-dictation">
    <div className="task-dictation-title"><span className="eyebrow blue">{phase === "review" ? isWeeklyReview(task) ? "每周复习 · 听写" : item?.kind === "previous" ? "昨日词回顾 · 听写" : isSupplementalReview(item?.kind ?? "") ? "历史词补充巩固 · 听写" : "艾宾浩斯复习 · 听写" : "新词学习完成 · 听写巩固"}</span><h2>{state.index >= wordIds.length ? "追加听写练习" : `${phase === "review" ? "历史单词" : "本组单词"}听写 · 第 ${state.index + 1} 个`}</h2><p>{phase === "review" ? isWeeklyReview(task) ? dailyEbbinghaus ? "本周＋1任务需单独完成听写，日常复习不抵扣。忘记时可以查看学习卡片。" : "本周最多复习30个不同历史词，已通过的历史听写计入完成量。忘记时可以查看学习卡片。" : "先完成历史词听写，再学习新词。忘记时可以查看学习卡片。" : "本组新词按原顺序听写，全部通过后提交任务。"}拼错先重写，并在队尾追加一次。</p><p className="fine muted dictation-counts" aria-label="听写词数与追加轮次">本阶段 {wordIds.length} 个不同单词 · 需通过 {state.queue.length} 轮听写 · 错词追加 {state.queue.length - wordIds.length} 轮。</p>{phase === "review" && history.length > 0 && <p className="fine muted history-review-breakdown">本组历史词 {history.length} 个：{historySources}。</p>}</div>
    <DictationPrompt word={word} />
    <div className="dictation-actions">
      <RemoveWordButton word={word} hideTerm onRemoved={resetTurn} />
      <button type="button" className="button secondary" disabled={Boolean(operation)} onClick={() => setCard({ turn, kind: "preview" })}>查看单词学习卡片</button>
      <button type="button" className="button secondary" disabled={Boolean(operation)} onClick={() => strengthen(false)}>单词不熟加强复习</button>
      <button type="button" className="button secondary" disabled={Boolean(operation)} onClick={() => strengthen(true)}>单词遗忘展示卡片</button>
    </div>
    {progress && <p className="fine muted" role="status" aria-label="当前词后续加强安排">
      {reasonForTurn()} · 待加强 {progress.extraReviews} 次
      {progress.reviewPaused ? " · 自动复习已暂停" : dateKey(new Date(progress.nextReviewAt)) > (data.learningToday ?? data.today)
        ? ` · 下次排期 ${dateKey(new Date(progress.nextReviewCalendarAt ?? progress.nextReviewAt))}` : null}
      {progress.extraReviews > 0 && " · 加强次数计入后续复习"}
    </p>}
    {showCard && <Modal title={confirmed ? "拼写正确 · 再看一遍单词" : "单词学习卡片"} wide dismissible={!confirmed} onClose={closeCard}><div className="study-card dictation-study-card">{confirmed && <p className="notice subtle" role="status">拼写正确 · 待加强 {card.extraReviews} 次 · {card.nextReviewDate ? `下次复习 ${card.nextReviewDate}` : "自动复习已暂停"}</p>}<h2>{word.term}</h2><RemoveWordButton word={word} onRemoved={resetTurn} /><div className="phonetics"><span>英 {word.phoneticUK || "音标待补充"}<Speak term={word.term} word={word} accent="UK" onError={s => notify(s, true)} /></span><span>美 {word.phoneticUS || "音标待补充"}<Speak term={word.term} word={word} accent="US" onError={s => notify(s, true)} /></span></div><div className="word-answer"><WordCardBody word={word} /></div>{continueError && <p className="notice" role="alert">{continueError}</p>}<button type="button" className="button primary full" disabled={operation === "continuing"} onClick={confirmed ? continueDictation : closeCard}>{confirmed ? operation === "continuing" ? "正在加载下一个词…" : "继续下一个词" : "关闭卡片，继续听写"}</button></div></Modal>}
    <form className="task-dictation-form" onSubmit={e => { e.preventDefault(); void checkSpelling(); }}>
      {!confirmed && state.lastCorrect === false && <p className="dictation-error" role="alert">拼写不正确，请再听一遍并重新填写。队尾已追加一次这个词的听写。</p>}
      <label>输入英文原词<input ref={input} aria-label="英文原词" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} maxLength={100} value={answer} onChange={e => setAnswer(e.target.value)} /></label>
      <button className="button primary full" disabled={Boolean(operation) || confirmed || !answer} type="submit">{operation === "checking" ? "检查中…" : "检查拼写"}</button>
    </form>
    <p className="task-dictation-status">已通过 {state.index} / {state.queue.length} 次 · 追加 {state.queue.length - wordIds.length} 次巩固听写</p>
    <p className="fine muted">支持已收录的英美拼写变体；大小写、空格及其余拼写须准确。听写巩固不额外奖励或扣减编程时长。</p>
  </div>;
}
