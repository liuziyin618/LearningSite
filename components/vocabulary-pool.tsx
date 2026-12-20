"use client";
import { useEffect, useState } from "react";
import { BookOpen, Check, Download, Plus, RotateCcw, Search, Trash2, X } from "lucide-react";
import { useLearning } from "./learning-context";
import { Empty, Modal, Speak } from "./ui";
import { WordCardBody, WordExamples, WordExtras, WordPhrases, WordFamilyExplorer } from "./word-content";
import type { PoolContent, PoolEntry, listPool } from "@/lib/vocabulary-pool";
type Result = Awaited<ReturnType<typeof listPool>>;
const empty: PoolContent = { term: "", meaning: "", phoneticUK: "", phoneticUS: "", example: "", phrases: "", grammar: "", roots: "", usageNotes: "", synonyms: "", antonyms: "", collocations: "", etymology: "", tags: "家长补充", studyCard: "" };
const contentKeys = Object.keys(empty) as (keyof PoolContent)[];
const contentOf = (word: PoolEntry): PoolContent => Object.fromEntries(contentKeys.map(k => [k, word[k] ?? ""])) as PoolContent;
export function VocabularyPool() {
  const { data, api } = useLearning();
  const [query, setQuery] = useState(""), [status, setStatus] = useState("pending"), [tier, setTier] = useState(""), [sort, setSort] = useState("priority"), [coverage, setCoverage] = useState(""), [page, setPage] = useState(0);
  const [result, setResult] = useState<Result | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(""), [revision, setRevision] = useState(0);
  const viewKey = JSON.stringify([query, status, tier, sort, coverage, page, revision, data.child?.id]);
  const [loadedView, setLoadedView] = useState("");
  const ready = !loading && loadedView === viewKey;
  const [editing, setEditing] = useState<{ word: PoolEntry | null; content: PoolContent } | null>(null);
  useEffect(() => { setPage(0); setEditing(null); setResult(null); }, [data.child?.id]);
  useEffect(() => {
    const abort = new AbortController(); setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ book: "pending8000", q: query, status, tier, sort, coverage, page: String(page) });
        const response = await fetch(`/api/wordbooks?${params}`, { signal: abort.signal, cache: "no-store" });
        if (!response.ok) throw new Error(response.status === 401 ? "登录已过期，请重新登录" : "待录词库暂时无法加载，请重试");
        const next: Result = await response.json(); setResult(next); setLoadedView(JSON.stringify([query, status, tier, sort, coverage, next.page, revision, data.child?.id])); setPage(next.page); setError("");
      } catch (e) { if (!abort.signal.aborted) setError(e instanceof Error ? e.message : "加载失败"); }
      finally { if (!abort.signal.aborted) setLoading(false); }
    }, 180);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [query, status, tier, sort, coverage, page, revision, data.child?.id]);
  const manage = data.actor.role !== "child" && result?.canManage;
  const refresh = () => setRevision(n => n + 1);
  return <div className="vocabulary-pool">
    <section className="panel pool-intro"><div><span className="eyebrow blue">词汇备课台</span><h2>高考待录词库</h2><p>查找需要的词，调整释义、搭配和例句，确认后导入{result?.targetTitle ?? "生词库"}。修改和移除只影响当前家庭。</p></div>{manage && <button className="button primary" onClick={() => setEditing({ word: null, content: { ...empty } })}><Plus size={18} />新增待录词</button>}
      <div className="pool-counts"><span><strong>{result?.counts.pending ?? "…"}</strong>待录词</span><span><strong>{result?.counts.imported ?? "…"}</strong>已导入</span><span><strong>{result?.counts.known ?? "…"}</strong>已会跳过</span><span><strong>{result?.counts.unverified ?? "…"}</strong>待核验</span></div>
      <p className="fine muted">已补回课标常用词候选。默认显示有真题用法依据的卡片；其余词可在“待核验”中查找。课标只证明词头范围，未核实的释义、搭配、频率和书写要求均省略。</p>
    </section>
    <section className="panel"><div className="pool-filters"><div className="search-input"><Search size={18} /><input aria-label="搜索高考待录词库" placeholder="输入英文、中文、短语或考点" value={query} onChange={e => { setQuery(e.target.value); setPage(0); }} /></div>
      <label>词条状态<select aria-label="待录词条状态" value={status} onChange={e => { setStatus(e.target.value); setPage(0); }}>{[["pending", "待录入"], ["unverified", "待核验"], ["imported", "已导入"], ["known", "已会跳过"], ["existing", "词库已包含"], ["deleted", "回收站"], ["retired", "历史备选"]].map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
      <label>学习层次<select aria-label="待录学习层次" value={tier} onChange={e => { setTier(e.target.value); setPage(0); }}><option value="">全部</option>{["高考用法卡", "课标候选", "依据待核验", "家长补充"].map(v => <option key={v}>{v}</option>)}</select></label>
      <label>内容补充<select aria-label="待录内容补充" value={coverage} onChange={e => { setCoverage(e.target.value); setPage(0); }}><option value="">全部内容</option><option value="refined">已整理卡片</option><option value="complete">已有例句和短语</option><option value="missingExamples">例句待补充</option><option value="missingPhrases">短语待补充</option></select></label>
      <label>排序<select aria-label="待录排序" value={sort} onChange={e => { setSort(e.target.value); setPage(0); }}><option value="priority">学习优先级</option><option value="alphabet">字母顺序</option></select></label>
    </div>
    {error && <div className="notice" role="alert">{error} <button className="text-button" onClick={refresh}>重新加载</button></div>}
    {ready && result && <p className="fine muted" data-testid="pool-coverage">当前状态、层次及搜索范围内共 {result.coverage.total} 词：{result.coverage.withExamples} 词有例句，{result.coverage.withPhrases} 词有短语，{result.coverage.complete} 词两项齐备。内容仍可修改，字段齐备不代表已经家长审核。</p>}
    <p className="fine muted" aria-live="polite">{loading ? "正在加载…" : `找到 ${result?.total ?? 0} 个词`} · 点击词条{manage ? "编辑、预览或导入" : "查看详情"}</p>
    {result?.words.length ? <div className="public-word-grid pool-grid" aria-busy={loading}>{result.words.map(word => <button className="public-word" key={word.id} disabled={!ready} onClick={() => setEditing({ word, content: contentOf(word) })}><span className="pool-word-top"><strong>{word.term}</strong><small>{word.tier}</small></span><span>{word.meaning}</span><small>{word.example ? `${word.example.split("\n").length}条例句` : "例句待补充"} · {word.phrases ? `${word.phrases.split("\n").length}条短语` : "短语可补充"}{word.edited ? " · 已编辑" : ""}</small></button>)}</div> : !loading && !error ? <Empty title="没有符合条件的词" text="可以调整筛选条件，或新增一个待录词条。" /> : null}
    {result && result.total > 40 && <div className="book-pagination"><button className="button secondary" disabled={loading || result.page === 0} onClick={() => { setPage(result.page - 1); }}>上一页</button><span>第{result.page + 1} / {Math.ceil(result.total / 40)}页</span><button className="button secondary" disabled={loading || (result.page + 1) * 40 >= result.total} onClick={() => { setPage(result.page + 1); }}>下一页</button></div>}
    </section>
    {result && <details className="pool-sources"><summary>选词方法、数据来源与使用说明</summary><p>{result.metadata.description}</p><p>已录入的正式词条保持原有学习进度和家长编辑。导入只新增确认的词，不覆盖同名词，不额外记分。待录内容不会自动进入学习任务。</p><ul>{result.metadata.credits.map(c => <li key={c.url}><a href={c.url} target="_blank" rel="noreferrer">{c.title}</a> · {c.license}</li>)}</ul></details>}
    {editing && <PoolEditor key={editing.word?.id ?? "new"} initial={editing.content} word={editing.word} readOnly={!manage || status === "imported" || status === "existing"} targetTitle={result?.targetTitle ?? "生词库"} onClose={() => setEditing(null)} onUpdated={refresh} onAction={api} />}
  </div>;
}
function BilingualRows({ label, value, onChange, sentence = false, disabled }: { label: string; value: string; onChange: (s: string) => void; sentence?: boolean; disabled?: boolean }) {
  const rows = value ? value.split("\n").map(line => { const [en = "", ...zh] = line.split("｜"); return [en, zh.join("｜")]; }) : [];
  const change = (index: number, side: number, text: string) => onChange(rows.map((pair, i) => i === index ? pair.map((v, s) => s === side ? text : v).join("｜") : pair.join("｜")).join("\n"));
  return <section className="pool-bilingual"><div className="panel-title"><h3>{label}</h3>{!disabled && <button type="button" className="text-button" onClick={() => onChange([...rows.map(r => r.join("｜")), "｜"].join("\n"))}><Plus size={16} />添加{sentence ? "例句" : "短语"}</button>}</div>{!rows.length && <p className="fine muted">暂无内容，可按需要补充。</p>}{rows.map(([en, zh], index) => <div className="pool-bilingual-row" key={index}><span className="pool-row-number">{index + 1}</span><label>英文{sentence ? <textarea aria-label={`${label}${index + 1}英文`} rows={2} value={en} disabled={disabled} onChange={e => change(index, 0, e.target.value.replaceAll("\n", " "))} /> : <input aria-label={`${label}${index + 1}英文`} value={en} disabled={disabled} onChange={e => change(index, 0, e.target.value)} />}</label><label>中文{sentence ? <textarea aria-label={`${label}${index + 1}中文`} rows={2} value={zh} disabled={disabled} onChange={e => change(index, 1, e.target.value.replaceAll("\n", " "))} /> : <input aria-label={`${label}${index + 1}中文`} value={zh} disabled={disabled} onChange={e => change(index, 1, e.target.value)} />}</label><div className="pool-row-actions">{en.trim() && <Speak term={en} accent="UK" />}{!disabled && <button type="button" className="icon-button" aria-label={`删除${label}${index + 1}`} onClick={() => onChange(rows.filter((_, i) => i !== index).map(r => r.join("｜")).join("\n"))}><X size={17} /></button>}</div></div>)}</section>;
}
function PoolEditor({ initial, word, readOnly, targetTitle, onClose, onUpdated, onAction }: { initial: PoolContent; word: PoolEntry | null; readOnly: boolean; targetTitle: string; onClose: () => void; onUpdated: () => void; onAction: (action: string, data: unknown, refresh?: boolean) => Promise<any> }) {
  const [content, setContent] = useState(initial), [key, setKey] = useState(word?.id), [version, setVersion] = useState(word?.version ?? 0), [tab, setTab] = useState(initial.studyCard ? "preview" : "core"), [busy, setBusy] = useState(false), [error, setError] = useState(""), [saved, setSaved] = useState(JSON.stringify(initial)), [discard, setDiscard] = useState(false), [message, setMessage] = useState("");
  const inactive = word && ["known", "deleted"].includes(word.status), dirty = saved !== JSON.stringify(content);
  const close = () => dirty && !readOnly ? setDiscard(true) : onClose();
  const field = (name: keyof PoolContent, value: string) => { setContent(c => ({ ...c, [name]: value })); setError(""); setMessage(""); };
  async function act(action: string) {
    if (busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await onAction(action, { ...(key ? { key } : {}), version, ...(["pool.save", "pool.import"].includes(action) ? { content } : {}) }, action === "pool.import");
      if (action === "pool.save") { setKey(result.key); setVersion(result.version); setSaved(JSON.stringify(content)); setMessage("草稿已保存，可以继续编辑或导入。"); onUpdated(); }
      else { onUpdated(); onClose(); }
    } catch (e) { setError(e instanceof Error ? e.message : "操作失败，编辑内容已保留。"); }
    finally { setBusy(false); }
  }
  const footer = <div className="pool-editor-footer">{discard ? <div className="pool-discard" role="alert"><span>有未保存的修改，是否放弃？</span><button className="button secondary" onClick={() => setDiscard(false)}>继续编辑</button><button className="button danger" onClick={onClose}>放弃修改</button></div> : <>
    <div aria-live="polite">{error ? <p className="notice" role="alert">{error}</p> : message ? <p className="pool-saved"><Check size={16} />{message}</p> : <span className="fine muted">{readOnly ? "只读查看；正式词条请在生词库编辑。" : dirty ? "有未保存的修改" : "单词、释义必填，其余按需增补。"}</span>}</div>
    <div className="pool-editor-actions">{!readOnly && (inactive ? <button className="button primary" disabled={busy} onClick={() => act("pool.restore")}><RotateCcw size={17} />恢复到待录</button> : <><button className="button secondary" disabled={busy} onClick={() => act("pool.save")}>保存草稿</button><button className="button primary" disabled={busy || Boolean(word?.importBlockedReason) || !content.term.trim() || !content.meaning.trim() || content.meaning === "用法待核验" || word?.status === "unverified" && !content.studyCard?.trim()} onClick={() => act("pool.import")}><Download size={17} />保存并导入{targetTitle}</button>{key && <><button className="button secondary" disabled={busy} onClick={() => act("pool.known")}>这个词已会</button><button className="text-button danger-text" disabled={busy} onClick={() => act("pool.delete")}><Trash2 size={16} />移入回收站</button></>}</>)}<button className="button secondary" disabled={busy} onClick={close}>关闭</button></div></>}</div>;
  return <Modal title={word ? `备课 · ${word.term}` : "新增待录词"} wide dismissible={!busy} onClose={close} footer={footer}>
    <div className="pool-editor" onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !readOnly && !inactive) { e.preventDefault(); void act("pool.save"); } }}>
    {word?.verificationNote && <p className="notice">{word.verificationNote}</p>}
    {word?.retiredReason && <p className="notice">历史备选：{word.retiredReason}{word.canonical ? word.edited ? " 已保留家长保存的拼写和内容，可继续编辑。" : ` 请优先编辑主词条 ${word.canonical}。` : " 如确有学习需要，仍可编辑并导入。"}</p>}
    <nav className="pool-editor-tabs" aria-label="词条编辑内容">{[["card", "高考卡片"], ["core", "释义与用法"], ["pairs", "短语与例句"], ["extra", "扩展信息"], ["preview", "卡片预览"]].map(([value, text]) => <button key={value} className={tab === value ? "selected" : ""} aria-pressed={tab === value} onClick={() => setTab(value)}>{text}</button>)}</nav>
    {tab === "preview" ? <div className="word-detail pool-preview"><h2>{content.term || "英文单词"}</h2><div className="phonetics"><span>英 {content.phoneticUK || "待补充"}<Speak term={content.term} word={content} /></span><span>美 {content.phoneticUS || "待补充"}<Speak term={content.term} word={content} accent="US" /></span></div><WordCardBody word={content} context="prepare" /></div> : <fieldset disabled={readOnly || Boolean(inactive) || busy} className="pool-editor-fields">
      {tab === "card" && <label>高考卡片正文<textarea aria-label="高考卡片正文" rows={22} maxLength={30000} value={content.studyCard ?? ""} onChange={e => field("studyCard", e.target.value)} /><span className="fine muted">每个释义后紧接双语例句与对应搭配；英文与中文用“｜”分隔，目标词用 ** 标记。此正文用于学习卡片；上方其他字段用于列表摘要和听写提示，请同时保持一致。</span></label>}
      {tab === "core" && <><div className="form-row"><label>英文单词 *<input aria-label="待录英文单词" required maxLength={100} autoCapitalize="none" value={content.term} onChange={e => field("term", e.target.value)} /></label><label>标签<input maxLength={200} value={content.tags} onChange={e => field("tags", e.target.value)} /></label></div><label>常用中文释义 *<textarea aria-label="待录中文释义" required rows={3} maxLength={500} value={content.meaning} onChange={e => field("meaning", e.target.value)} /></label><div className="form-row"><label>英式音标<input value={content.phoneticUK} maxLength={200} onChange={e => field("phoneticUK", e.target.value)} /></label><label>美式音标<input value={content.phoneticUS} maxLength={200} onChange={e => field("phoneticUS", e.target.value)} /></label></div><button className="button secondary small" onClick={async () => { try { const p = await onAction("word.phonetics", { term: content.term }, false); field("phoneticUK", p.uk); field("phoneticUS", p.us); } catch {} }}>自动填入英美音标</button><label>语法与词性<textarea rows={4} maxLength={3000} value={content.grammar} onChange={e => field("grammar", e.target.value)} placeholder="及物／不及物，可数／不可数，常用句型及词形变化" /></label><label>用法提示与易混辨析<textarea rows={4} maxLength={3000} value={content.usageNotes} onChange={e => field("usageNotes", e.target.value)} /></label></>}
      {tab === "pairs" && <><BilingualRows label="常用短语" value={content.phrases} onChange={s => field("phrases", s)} disabled={readOnly || Boolean(inactive)} /><BilingualRows label="双语例句" value={content.example} onChange={s => field("example", s)} sentence disabled={readOnly || Boolean(inactive)} /></>}
      {tab === "extra" && <>{([["roots", "词根词缀／构词提示"], ["collocations", "常见搭配"], ["synonyms", "同义词"], ["antonyms", "反义词"], ["etymology", "词源"]] as [keyof PoolContent, string][]).map(([name, title]) => <label key={name}>{title}<textarea rows={3} maxLength={name === "synonyms" || name === "antonyms" ? 2000 : 3000} value={content[name] ?? ""} onChange={e => field(name, e.target.value)} /></label>)}</>}
    </fieldset>}

    {word?.sources.length ? <details className="pool-entry-sources"><summary>查看此词的来源与例句署名</summary><ul>{word.sources.map(url => <li key={url}><a href={url} target="_blank" rel="noreferrer">{url}</a></li>)}</ul>{word.exampleCredits.map((credit, i) => <p className="fine muted" key={i}>{credit}</p>)}</details> : null}
    </div>
  </Modal>;
}
