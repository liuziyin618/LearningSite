"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BookOpen, Camera, ChartNoAxesCombined, CheckCircle2, ChevronRight, FolderOpen, LayoutGrid, List, ListFilter, Pencil, Plus, Printer, RefreshCw, ScanSearch, Search, Sparkles } from "lucide-react";
import { difficulties, kinds, maxPaperSize, similarity, stages, type MathQuestion } from "@/lib/math-mistake-content";
import { mathCategory } from "@/lib/math-mistake-categories";
import { mathImageUrl, mistakeGroupResult, wrongCount, type MathMistakeData, type MathMistakeRecord, type MathPaperRecord, type PaperSelection } from "@/lib/math-mistake-types";
import { useLearning } from "./learning-context";
import { errorText, mathEntryTime, prepareMathPhoto, requestMathMistake, shortMathDate, type MathRequest } from "./math-mistake-client";
import { MathMistakeDetails, MathMistakeStats, MistakeChips } from "./math-mistake-details";
import { MathMistakeEditor, PhotoPicker } from "./math-mistake-editor";
import { BuildMathPaper, PaperLinks, PaperList, RecordMathResults } from "./math-mistake-papers";
import { MathVariants, type VariantDraft } from "./math-mistake-variants";
import { MathQuestionBody } from "./math-question-text";
import { Empty, Modal } from "./ui";
import "./math-mistakes.css";

type Panel = "library" | "papers" | "stats";
const groupViews = [
  ["category", "一级标签"], ["tag", "二级标签"], ["topic", "知识点"], ["kind", "题型"], ["all", "全部展开"]
] as const;
type GroupView = typeof groupViews[number][0];
type GroupSort = "count" | "max" | "average" | "total" | "accuracy";
type GroupMetrics = { total: number; max: number; correct: number; tested: number };

function GroupMetricsLine({ group, count }: { group: GroupMetrics; count: number }) {
  const rate = group.tested ? Math.round(group.correct / group.tested * 1000) / 10 : null;
  return <small className="mm-group-metrics">
    <span title="最大错误次数">Max {group.max}</span>
    <span title="平均错误次数">Avg {(group.total / count).toFixed(1)}</span>
    <span title="累计错误次数">Sum {group.total}</span>
    <span title={rate === null ? "暂无测试记录" : `测试正确率 · ${group.correct}/${group.tested}`}>Acc {rate === null ? "—" : `${rate}%`}</span>
  </small>;
}
type Dialogue = { type: "edit"; record?: MathMistakeRecord } | { type: "detail" | "variants"; id: string } |
  { type: "results"; paper: MathPaperRecord } | { type: "build" | "search" } | { type: "print"; paperId: string } |
  { type: "mastery-batch"; ids: string[]; group: string };
type MasteryChange = { action: "mastery"; id: string; mastered: boolean } | { action: "mastery.batch"; ids: string[] };
const emptyEntryRange = { from: "", fromTime: "", to: "", toTime: "" };

export function MathMistakes({ visible }: { visible: boolean }) {
  const { data } = useLearning();
  if (!data.child) return <Empty title="请先选择学习者" />;
  return <MathMistakeWorkspace key={data.child.id} childId={data.child.id} canManage={data.actor.role !== "child"}
    canMoveMastery={data.actor.role === "parent"} visible={visible} />;
}

function MathMistakeWorkspace({ childId, canManage, canMoveMastery, visible }: { childId: string; canManage: boolean; canMoveMastery: boolean; visible: boolean }) {
  const { notify } = useLearning();
  const [data, setData] = useState<MathMistakeData | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [panel, setPanel] = useState<Panel>("library");
  const [dialogue, setDialogue] = useState<Dialogue | null>(null);
  const [status, setStatus] = useState("active");
  const [keywords, setKeywords] = useState("");
  const [similarTo, setSimilarTo] = useState("");
  const [stage, setStage] = useState("");
  const [grade, setGrade] = useState("");
  const [topic, setTopic] = useState("");
  const [kind, setKind] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [tag, setTag] = useState("");
  const [category, setCategory] = useState("");
  const [entryRange, setEntryRange] = useState(emptyEntryRange);
  const [groupBy, setGroupBy] = useState<GroupView>("category");
  const [groupSort, setGroupSort] = useState<GroupSort>("count");
  const [selectedGroup, setSelectedGroup] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sort, setSort] = useState("newest");
  const [view, setView] = useState<"card" | "list">("card");
  const [selection, setSelection] = useState<PaperSelection[]>([]);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [movingMastery, setMovingMastery] = useState(false);
  const [masteryError, setMasteryError] = useState("");
  const [shown, setShown] = useState(30);
  const loadController = useRef<AbortController | null>(null);

  const request: MathRequest = useCallback(<T,>(path?: string, body?: unknown, signal?: AbortSignal) =>
    requestMathMistake<T>(childId, path, body, signal), [childId]);

  const load = useCallback(async () => {
    loadController.current?.abort();
    const abort = new AbortController();
    loadController.current = abort;
    setError("");
    setRefreshing(true);
    try {
      const result = await request<MathMistakeData>("", undefined, abort.signal);
      if (!abort.signal.aborted) {
        setData(result);
        const eligible = new Set(result.mistakes.filter(record => record.childConfirmedAt).map(record => record.id));
        setSelection(items => items.filter(item => eligible.has(item.mistakeId)));
      }
    } catch (error) {
      if (!abort.signal.aborted) setError(errorText(error));
    } finally {
      if (!abort.signal.aborted) setRefreshing(false);
    }
  }, [request]);
  useEffect(() => {
    try { if (localStorage.getItem("math-mistake-view") === "list") setView("list"); } catch {}
    return () => loadController.current?.abort();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const recheck = () => { if (document.visibilityState === "visible") void load(); };
    recheck();
    document.addEventListener("visibilitychange", recheck);
    return () => document.removeEventListener("visibilitychange", recheck);
  }, [visible, load]);

  const hasEntryFilter = Boolean(entryRange.from || entryRange.to);
  const entryFrom = entryRange.from ? Date.parse(`${entryRange.from}T${entryRange.fromTime || "00:00"}:00+08:00`) : -Infinity;
  const entryUntil = entryRange.to ? Date.parse(`${entryRange.to}T${entryRange.toTime || "23:59"}:00+08:00`) + 60_000 : Infinity;
  const invalidEntryRange = !(entryFrom < entryUntil);

  const library = useMemo(() => {
    if (invalidEntryRange) return [];
    const term = keywords.trim().toLocaleLowerCase();
    const ranked = (data?.mistakes ?? [])
      .filter(record => {
        const q = record.question;
        if (status === "active" && record.masteredAt || status === "mastered" && !record.masteredAt) return false;
        if (status === "ready" && !record.childConfirmedAt) return false;
        if (hasEntryFilter) {
          const entered = Date.parse(record.createdAt);
          if (entered < entryFrom || entered >= entryUntil) return false;
        }
        const primary = mathCategory(q);
        if (stage && q.stage !== stage || grade && q.grade !== grade || topic && (q.topic || "未分类") !== topic || category && primary !== category ||
          kind && q.kind !== kind || difficulty && q.difficulty !== difficulty || tag && !q.tags.includes(tag)) return false;
        const haystack = [q.title, q.statement, q.stage, q.grade, q.topic, q.kind, q.difficulty, q.source, q.errorNote, primary, ...q.tags].join(" ").toLocaleLowerCase();
        return !term || term.split(/\s+/).every(word => haystack.includes(word));
      }).map(record => ({ record, score: similarTo ? similarity(similarTo, record.question) : null }))
      .filter(entry => entry.score === null || entry.score >= .18);
    return ranked.sort((a, b) => {
      if (a.score !== null && b.score !== null) return b.score - a.score || b.record.createdAt.localeCompare(a.record.createdAt);
      if (sort === "wrong") return wrongCount(b.record) - wrongCount(a.record) || b.record.createdAt.localeCompare(a.record.createdAt);
      if (sort === "checked") return (b.record.events[0]?.occurredAt || "").localeCompare(a.record.events[0]?.occurredAt || "") || b.record.createdAt.localeCompare(a.record.createdAt);
      if (sort === "topic") return (a.record.question.topic || "未分类").localeCompare(b.record.question.topic || "未分类", "zh");
      return sort === "oldest" ? a.record.createdAt.localeCompare(b.record.createdAt) : b.record.createdAt.localeCompare(a.record.createdAt);
    });
  }, [data, keywords, similarTo, status, stage, grade, topic, kind, difficulty, tag, category, sort, hasEntryFilter, entryFrom, entryUntil, invalidEntryRange]);

  const grouped = groupBy !== "all" && !keywords.trim() && !similarTo;
  const groups = useMemo(() => {
    const index = new Map<string, GroupMetrics & { entries: typeof library }>();
    if (grouped) for (const entry of library) {
      const q = entry.record.question;
      const labels = groupBy === "tag" ? q.tags.length ? q.tags : ["未标二级标签"]
        : [groupBy === "category" ? mathCategory(q) : groupBy === "kind" ? q.kind : q.topic || "未分类"];
      const { errors, correct, tested } = mistakeGroupResult(entry.record);
      for (const label of labels) {
        const group = index.get(label);
        if (group) {
          group.entries.push(entry);
          group.total += errors;
          group.max = Math.max(group.max, errors);
          group.correct += correct;
          group.tested += tested;
        } else index.set(label, { entries: [entry], total: errors, max: errors, correct, tested });
      }
    }
    return index;
  }, [groupBy, grouped, library]);
  const groupDetail = grouped ? groups.get(selectedGroup) : undefined;
  const openGroup = groupDetail ? selectedGroup : "";
  const groupOverview = grouped && !openGroup && groups.size > 0;
  const questions = groupDetail?.entries ?? library;
  const shownQuestions = groupBy === "all" ? questions : questions.slice(0, shown);
  const close = () => setDialogue(null);
  function updated(message: string, dismiss = true) { if (dismiss) close(); notify(message); void load(); }
  const filtered = Boolean(stage || grade || topic || kind || difficulty || tag || category || hasEntryFilter);
  const batchCandidates = canMoveMastery && (filtered || keywords.trim() || similarTo || openGroup || status === "ready")
    ? questions.filter(({ record }) => !record.masteredAt) : [];
  const active = data?.mistakes.filter(record => !record.masteredAt).length ?? 0;
  const mastered = (data?.mistakes.length ?? 0) - active;
  const ready = data?.mistakes.filter(record => record.childConfirmedAt).length ?? 0;
  const grades = [...new Set(data?.mistakes.map(record => record.question.grade).filter(Boolean))].sort();
  const topics = [...new Set(data?.mistakes.map(record => record.question.topic || "未分类"))].sort((a, b) => a.localeCompare(b, "zh"));
  const categories = [...new Set(data?.mistakes.map(record => mathCategory(record.question)))].sort((a, b) => a.localeCompare(b, "zh"));
  const tags = [...new Set(data?.mistakes.filter(record => !category || mathCategory(record.question) === category)
    .flatMap(record => record.question.tags))].sort((a, b) => a.localeCompare(b, "zh"));
  const currentRecord = dialogue?.type === "detail" || dialogue?.type === "variants"
    ? data?.mistakes.find(record => record.id === dialogue.id) : undefined;

  function paperSelection(record: MathMistakeRecord, candidate?: VariantDraft): PaperSelection {
    return {
      key: candidate?.id ?? record.id, mistakeId: record.id,
      variantId: candidate?.updatedAt ? candidate.id : undefined,
      variant: candidate && !candidate.updatedAt ? candidate.question : undefined,
      title: candidate?.question.title || (candidate ? "相似题" : record.question.title || record.question.topic || "原题")
    };
  }
  function pickPaper(record: MathMistakeRecord, candidate?: VariantDraft) {
    if (!canManage || !record.childConfirmedAt) return;
    const entry = paperSelection(record, candidate);
    const exists = selection.some(item => item.key === entry.key);
    if (selection.length >= maxPaperSize && !exists) { notify(`每张试卷最多 ${maxPaperSize} 题`, true); return; }
    setSelection(current => exists ? current.filter(item => item.key !== entry.key) : [...current, entry]);
  }
  async function confirmMastery(record: MathMistakeRecord) {
    setConfirming(record.id);
    try {
      await request("", { action: "child.confirm", id: record.id, updatedAt: record.updatedAt, confirmed: !record.childConfirmedAt });
      notify(record.childConfirmedAt ? "已撤回确认" : "已确认掌握，家长可以抽查");
      await load();
    } catch (error) {
      notify(errorText(error), true);
      await load();
    } finally { setConfirming(null); }
  }
  async function moveMastery(change: MasteryChange) {
    if (!canMoveMastery || movingMastery) return;
    setMovingMastery(true);
    setMasteryError("");
    try {
      if (change.action === "mastery.batch") {
        const { count } = await request<{ count: number }>("", change);
        close();
        notify(count ? `已将 ${count} 道题移入已掌握` : "当前没有需要移动的错题");
      } else {
        await request("", change);
        notify(change.mastered ? "已移入已掌握" : "已移回待掌握");
      }
      await load();
    } catch (error) {
      if (change.action === "mastery.batch") setMasteryError(errorText(error));
      else { notify(errorText(error), true); void load(); }
    } finally {
      setMovingMastery(false);
    }
  }
  function selectView(mode: typeof view) {
    setView(mode);
    try { localStorage.setItem("math-mistake-view", mode); } catch {}
  }
  function clearFilters() {
    setKeywords(""); setSimilarTo(""); setStage(""); setGrade(""); setTopic(""); setKind(""); setDifficulty(""); setTag(""); setCategory(""); setEntryRange(emptyEntryRange); setSelectedGroup(""); setShown(30);
  }

  const questionActions = (record: MathMistakeRecord) => <div className="mm-question-actions">
    <button type="button" className="icon-button" title="编辑题目" aria-label="编辑题目" onClick={() => setDialogue({ type: "edit", record })}><Pencil size={17} /></button>
    <button type="button" className="icon-button" title="相似题" aria-label="相似题" onClick={() => setDialogue({ type: "variants", id: record.id })}><Sparkles size={17} /></button>
    {canMoveMastery && <button type="button" className="icon-button" disabled={movingMastery}
      title={record.masteredAt ? "移回待掌握" : "移入已掌握"} aria-label={record.masteredAt ? "移回待掌握" : "移入已掌握"}
      onClick={() => void moveMastery({ action: "mastery", id: record.id, mastered: !record.masteredAt })}>
      {record.masteredAt ? <FolderOpen size={17} /> : <CheckCircle2 size={17} />}
    </button>}
  </div>;
  const childConfirmation = (record: MathMistakeRecord) => <button type="button" className="text-button" disabled={!!confirming}
    onClick={() => void confirmMastery(record)}>{record.childConfirmedAt ? "撤回确认" : "我已掌握，可以抽查"}</button>;

  return <section className="mm-workspace" aria-label="数学错题">
    <div className="mm-workspace-bar">
      <div className="mm-section-tabs" role="group" aria-label="错题管理视图">
        {([{ value: "library", label: "错题库", icon: BookOpen }, { value: "papers", label: "试卷与结果", icon: Printer }, { value: "stats", label: "统计分析", icon: ChartNoAxesCombined }] as const).map(tab =>
          <button type="button" key={tab.value} aria-pressed={panel === tab.value} onClick={() => { setPanel(tab.value); if (tab.value === "papers") void load(); }}><tab.icon size={18} />{tab.label}</button>)}
      </div>
      <div className="mm-actions mm-workspace-actions">
        {data && panel !== "stats" && <button type="button" className="text-button mm-points-link" onClick={() => setPanel("stats")}>错题积分 <strong>{data.points.total}</strong></button>}
        <button type="button" className="icon-button" aria-label="刷新错题库" title="刷新错题库" disabled={refreshing} onClick={() => void load()}><RefreshCw size={17} /></button>
        {canManage && <>
        <button type="button" className="button primary" onClick={() => setDialogue({ type: "edit" })}><Camera size={18} />录入错题</button>
        <button type="button" className="button secondary" onClick={() => { setDialogue({ type: "build" }); void load(); }}><Printer size={18} />组卷与抽查{selection.length ? `（${selection.length}）` : ""}</button>
        </>}
      </div>
    </div>
    {error && <div className="mm-error" role="alert">{error} <button type="button" className="text-button" onClick={() => void load()}>重试</button></div>}
    {!data && refreshing && <p role="status" className="mm-muted">正在加载数学错题…</p>}
    {data && panel === "library" && <>
      <section className="mm-filter-panel" aria-label="搜索与筛选" data-expanded={filtersOpen}>
        <div className="mm-search-line">
          <label className="mm-search-field"><Search size={19} /><input aria-label="搜索关键词" type="search" value={keywords} onChange={e => { setKeywords(e.target.value); setShown(30); }} placeholder="搜题目或标签" /></label>
          <button type="button" className="button secondary" onClick={() => setDialogue({ type: "search" })}><ScanSearch size={18} />以题搜题</button>
          <button type="button" className="button secondary mm-mobile-filter" aria-label={filtered ? "筛选错题（已筛选）" : "筛选错题"}
            aria-expanded={filtersOpen} aria-controls="math-mistake-filters" title="筛选错题" data-filtered={filtered}
            onClick={() => setFiltersOpen(open => !open)}><ListFilter size={19} /></button>
        </div>
        {similarTo && <p className="mm-note">已按题面相似程度排序 <button type="button" className="text-button" onClick={() => setSimilarTo("")}>清除题面搜索</button></p>}
        <div className="mm-filters" id="math-mistake-filters" onChange={() => { setShown(30); setSelectedGroup(""); }}>
          <label>学段<select value={stage} onChange={e => setStage(e.target.value)}><option value="">全部</option>{stages.map(value => <option key={value}>{value}</option>)}</select></label>
          <label>年级<select value={grade} onChange={e => setGrade(e.target.value)}><option value="">全部</option>{grades.map(value => <option key={value}>{value}</option>)}</select></label>
          <label>知识点<select value={topic} onChange={e => setTopic(e.target.value)}><option value="">全部</option>{topics.map(value => <option key={value}>{value}</option>)}</select></label>
          <label>题型<select value={kind} onChange={e => setKind(e.target.value)}><option value="">全部</option>{kinds.map(value => <option key={value}>{value}</option>)}</select></label>
          <label>难度<select value={difficulty} onChange={e => setDifficulty(e.target.value)}><option value="">全部</option>{difficulties.map(value => <option key={value}>{value}</option>)}</select></label>
          <label>一级标签<select value={category} onChange={e => { setCategory(e.target.value); setTag(""); }}><option value="">全部</option>{categories.map(value => <option key={value}>{value}</option>)}</select></label>
          <label>二级标签<select value={tag} onChange={e => { setTag(e.target.value); if (e.target.value) setGroupBy("tag"); }}><option value="">全部</option>{tags.map(value => <option key={value}>{value}</option>)}</select></label>
          <button type="button" className="text-button" onClick={clearFilters}>清空筛选</button>
          <fieldset className="mm-entry-range">
            <legend>录入时间（北京时间）</legend>
            <div>
              <label>起始日期<input aria-label="录入起始日期" type="date" value={entryRange.from} onChange={e => {
                const from = e.target.value;
                setEntryRange(current => ({ ...current, from, fromTime: from ? current.fromTime : "" }));
              }} /></label>
              <label>起始时分<input type="time" aria-label="录入起始时分" disabled={!entryRange.from} value={entryRange.fromTime}
                onChange={e => setEntryRange({ ...entryRange, fromTime: e.target.value })} /></label>
            </div>
            <div>
              <label>截止日期<input aria-label="录入截止日期" type="date" value={entryRange.to} onChange={e => {
                const to = e.target.value;
                setEntryRange(current => ({ ...current, to, toTime: to ? current.toTime : "" }));
              }} /></label>
              <label>截止时分<input type="time" aria-label="录入截止时分" disabled={!entryRange.to} value={entryRange.toTime}
                onChange={e => setEntryRange({ ...entryRange, toTime: e.target.value })} /></label>
            </div>
            {invalidEntryRange && <small className="mm-error" role="alert">截止时间须晚于或等于起始时间</small>}
          </fieldset>
        </div>
      </section>
      <div className="mm-library-controls">
        <div className="mm-toggle" role="group" aria-label="掌握状态">
          {([["active", `待掌握 ${active}`], ["mastered", `已掌握 ${mastered}`], ["ready", `可抽查 ${ready}`], ["all", `全部 ${data.mistakes.length}`]] as const).map(([value, label]) =>
            <button type="button" key={value} aria-pressed={status === value} onClick={() => { setStatus(value); setSelectedGroup(""); setShown(30); }}>{label}</button>)}
        </div>
        <div className="mm-toggle" role="group" aria-label="题库浏览方式">
          {groupViews.map(([mode, label]) => <button type="button" key={mode} aria-pressed={groupBy === mode}
            onClick={() => { setGroupBy(mode); setSelectedGroup(""); setShown(30); }}>{label}</button>)}
        </div>
        {groupOverview && <select aria-label="分组排序" value={groupSort} onChange={e => setGroupSort(e.target.value as GroupSort)}>
          <option value="count">按错题数量</option><option value="max">按最大错题次数</option>
          <option value="average">按平均错题次数</option><option value="total">按累计错题次数</option>
          <option value="accuracy">按测试正确率</option>
        </select>}
        {!groupOverview && <div className="mm-actions">
          <label><select aria-label="排序" value={sort} disabled={Boolean(similarTo)} onChange={e => setSort(e.target.value)}>
            <option value="newest">最近录入</option><option value="oldest">最早录入</option><option value="wrong">原题错误次数</option><option value="checked">最近复查</option><option value="topic">知识点</option>
          </select></label>
          <div className="mm-toggle" role="group" aria-label="题库显示方式">
            <button type="button" aria-label="卡片视图" aria-pressed={view === "card"} onClick={() => selectView("card")}><LayoutGrid size={18} /></button>
            <button type="button" aria-label="表格视图" aria-pressed={view === "list"} onClick={() => selectView("list")}><List size={19} /></button>
          </div>
        </div>}
        {batchCandidates.length > 0 && <button type="button" className="button secondary" disabled={movingMastery || refreshing} onClick={() => {
          setMasteryError("");
          setDialogue({ type: "mastery-batch", ids: batchCandidates.map(({ record }) => record.id), group: openGroup });
        }}><CheckCircle2 size={17} />批量移入已掌握（{batchCandidates.length}）</button>}
      </div>
      {groupDetail && <div className="mm-group-heading">
        <button type="button" className="text-button" onClick={() => { setSelectedGroup(""); setShown(30); }}><ArrowLeft size={17} />返回分组</button>
        <h3>{openGroup}</h3><span className="mm-muted">{questions.length} 题</span>
        {groupBy === "category" && <button type="button" className="text-button" onClick={() => {
          setCategory(openGroup); setGroupBy("tag"); setSelectedGroup(""); setShown(30);
        }}>查看组内二级标签<ChevronRight size={16} /></button>}
        <GroupMetricsLine group={groupDetail} count={questions.length} />
      </div>}
      {groupOverview ? <div className="mm-group-grid" aria-label={groupViews.find(([mode]) => mode === groupBy)?.[1] + "分组"}>
        {[...groups.entries()].map(([label, group]) => {
          const count = group.entries.length;
          const average = group.total / count;
          const value = groupSort === "max" ? group.max : groupSort === "average" ? average : groupSort === "total" ? group.total
            : groupSort === "accuracy" ? group.tested ? group.correct / group.tested : -1 : count;
          return { label, count, value, group };
        }).sort((a, b) => b.value - a.value || b.count - a.count || a.label.localeCompare(b.label, "zh")).map(({ label, count, group }) =>
          <button key={label} type="button" onClick={() => { setSelectedGroup(label); setShown(30); }}>
            <strong>{label}</strong><span>{count} 题</span><ChevronRight size={17} />
            <GroupMetricsLine group={group} count={count} />
          </button>)}
      </div> : !questions.length ? <Empty title={data.mistakes.length ? "没有符合条件的错题" : "还没有数学错题"} text={data.mistakes.length ? "可以更改筛选条件。" : "拍一道做错的题，就可以开始整理。"}>
        {!data.mistakes.length && canManage && <button type="button" className="button primary" onClick={() => setDialogue({ type: "edit" })}><Plus size={18} />录入第一道题</button>}
      </Empty> : view === "card" ? <div className="mm-question-grid">
        {shownQuestions.map(({ record }) => <article className="mm-card mm-question-card" key={record.id}>
          <div className="mm-section-heading"><button type="button" className="text-button mm-question-title" onClick={() => setDialogue({ type: "detail", id: record.id })}>{record.question.title || record.question.topic || "数学错题"}</button>
            <span className="mm-status" data-mastered={!!(record.childConfirmedAt || record.masteredAt)}>{record.masteredAt ? "已掌握" : record.childConfirmedAt ? "可抽查" : `错 ${wrongCount(record)} 次`}</span></div>
          <div className="mm-question-summary"><MathQuestionBody compact question={record.question} image={record.imageId && mathImageUrl(childId, record.imageId)} /></div>
          <MistakeChips record={record} onTag={value => { setTag(value); setGroupBy("tag"); setSelectedGroup(value); setShown(30); }} />
          <div className="mm-card-footer"><small>录入 <time className="mm-entry-time" dateTime={record.createdAt} title="北京时间">{mathEntryTime(record.createdAt)}</time>{record.events[0] && ` · 复查 ${shortMathDate(record.events[0].occurredAt)}`}</small>
            {canManage ? <div className="mm-question-controls">
              {questionActions(record)}
              <label className="mm-check"><input type="checkbox" disabled={!record.childConfirmedAt} checked={selection.some(item => item.key === record.id)} onChange={() => pickPaper(record)} />{record.childConfirmedAt ? "加入试卷" : "待孩子确认"}</label>
            </div> : childConfirmation(record)}
          </div>
        </article>)}
      </div> : <div className="mm-table-scroll"><table className="mm-table mm-bank-table"><thead><tr><th>题目</th><th>知识点</th><th>状态</th><th>错误次数</th><th>录入时间</th><th>最近复查</th>{canManage && <th>操作</th>}<th>{canManage ? "选入试卷" : "抽查确认"}</th></tr></thead><tbody>
        {shownQuestions.map(({ record }) => <tr key={record.id}>
          <th><button type="button" className="text-button mm-question-title" onClick={() => setDialogue({ type: "detail", id: record.id })}>{record.question.title || record.question.statement.replace(/\n/g, " ").slice(0, 32)}</button></th>
          <td>{record.question.topic || "未分类"}</td><td>{record.masteredAt ? "已掌握" : "待掌握"}</td><td>{wrongCount(record)}</td>
          <td><time className="mm-entry-time" dateTime={record.createdAt} title="北京时间">{mathEntryTime(record.createdAt)}</time></td><td>{record.events[0] ? shortMathDate(record.events[0].occurredAt) : "—"}</td>
          {canManage && <td>{questionActions(record)}</td>}
          <td>{canManage ? record.childConfirmedAt ? <input type="checkbox" aria-label={`选择 ${record.question.title || "数学错题"}`} checked={selection.some(item => item.key === record.id)} onChange={() => pickPaper(record)} /> : "待孩子确认" : childConfirmation(record)}</td>
        </tr>)}
      </tbody></table></div>}
      {!groupOverview && questions.length > shownQuestions.length && <button type="button" className="button secondary mm-more" onClick={() => setShown(value => value + 30)}>显示更多（{shownQuestions.length}/{questions.length}）</button>}
    </>}
    {data && panel === "papers" && <PaperList papers={data.papers} childId={childId} canManage={canManage} onResults={paper => setDialogue({ type: "results", paper })} />}
    {data && panel === "stats" && <MathMistakeStats data={data} onTopic={value => { clearFilters(); setTopic(value); setStatus("all"); setPanel("library"); }} />}
    {canManage && dialogue?.type === "edit" && <MathMistakeEditor record={dialogue.record} childId={childId} request={request} closed={close} onSaved={() => { setPanel("library"); if (!dialogue.record) { clearFilters(); setStatus("active"); } updated(dialogue.record ? "题目已更新" : "错题已入库"); }} />}
    {dialogue?.type === "detail" && currentRecord && <MathMistakeDetails record={currentRecord} childId={childId} request={request}
      canManage={canManage} canMoveMastery={canMoveMastery} onClose={close}
      onEdit={() => setDialogue({ type: "edit", record: currentRecord })} onVariant={() => setDialogue({ type: "variants", id: currentRecord.id })} onPick={() => { if (!selection.some(item => item.key === currentRecord.id)) pickPaper(currentRecord); else notify("原题已在待组卷列表"); }}
      onChange={() => updated("记录已更新", false)} onDelete={() => { setSelection(items => items.filter(item => item.mistakeId !== currentRecord.id)); updated("错题已删除"); }} />}
    {canMoveMastery && dialogue?.type === "mastery-batch" && <Modal title="批量移入已掌握" onClose={close} dismissible={!movingMastery}>
      <div className="mm-dialog-content">
        <p>{dialogue.group ? `「${dialogue.group}」内符合当前筛选条件的` : "符合当前筛选条件的"} {dialogue.ids.length} 道待掌握题将移入已掌握，包含尚未展开的题目。</p>
        {masteryError && <p className="mm-error" role="alert">{masteryError}</p>}
        <div className="mm-actions">
          <button type="button" className="button secondary" disabled={movingMastery} onClick={close}>取消</button>
          <button type="button" className="button primary" disabled={movingMastery}
            onClick={() => void moveMastery({ action: "mastery.batch", ids: dialogue.ids })}>{movingMastery ? "正在移动…" : "确认移入"}</button>
        </div>
      </div>
    </Modal>}
    {canManage && dialogue?.type === "variants" && currentRecord && <MathVariants record={currentRecord} request={request} onClose={close} onPick={variant => pickPaper(currentRecord, variant)}
      onUpdate={variant => setSelection(current => current.map(item => item.key === variant.id ? paperSelection(currentRecord, variant) : item))}
      onRemove={id => setSelection(current => current.filter(item => item.key !== id))} picked={new Set(selection.map(item => item.key))} />}
    {canManage && dialogue?.type === "build" && <BuildMathPaper selected={selection} setSelected={setSelection} pool={questions.map(entry => entry.record)} request={request} onClose={close} onSaved={paperId => { setSelection([]); setPanel("papers"); setDialogue({ type: "print", paperId }); void load(); }} />}
    {canManage && dialogue?.type === "results" && <RecordMathResults paper={dialogue.paper} childId={childId} request={request} onClose={close} onSaved={() => updated("测试结果已保存")} />}
    {dialogue?.type === "print" && <Modal title="纸质试卷已保存" onClose={close}><div className="mm-dialog-content">
      <p>打开 A4 预览后，在浏览器打印窗口选择本地网络打印机。</p>
      <div className="mm-actions"><PaperLinks paperId={dialogue.paperId} childId={childId} canManage={canManage} /></div>
    </div></Modal>}
    {dialogue?.type === "search" && <QuestionSearch canManage={canManage} request={request} initialValue={similarTo} onClose={close} onSearch={value => {
      clearFilters(); setSimilarTo(value); setStatus("all"); setPanel("library"); close();
    }} />}
  </section>;
}

function QuestionSearch({ canManage, request, initialValue, onClose, onSearch }: {
  canManage: boolean; request: MathRequest; initialValue: string; onClose: () => void; onSearch: (query: string) => void;
}) {
  const [value, setValue] = useState(initialValue);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hint, setHint] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function extract(file: File) {
    setBusy(true); setError(""); setHint("");
    const abort = new AbortController();
    controller.current = abort;
    try {
      const photo = await prepareMathPhoto(file);
      if (abort.signal.aborted) return;
      const result = await request<{ query: string; message?: string }>("/assistant", { mode: "search", photo }, abort.signal);
      setValue(result.query);
      setHint(result.message || "已提取题目，请核对后搜索。");
    } catch (error) {
      if (!abort.signal.aborted) setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return <Modal title="以题搜题" onClose={onClose}>
    <form className="mm-dialog-content" onSubmit={e => { e.preventDefault(); if (value.trim()) onSearch(value.trim()); }}>
      {canManage && <PhotoPicker disabled={busy} onPick={file => void extract(file)} />}
      {busy && <p className="mm-muted" role="status">正在识别题目…</p>}
      {hint && <p className="mm-note">{hint}</p>}{error && <p className="mm-error" role="alert">{error}</p>}
      <label>题目原文 <textarea rows={5} maxLength={12000} value={value} disabled={busy} placeholder="填写或拍照识别题干，按题面匹配库内错题" onChange={e => setValue(e.target.value)} /></label>
      <button className="button primary" disabled={busy || !value.trim()}><Search size={18} />搜索相似题面</button>
    </form>
  </Modal>;
}
