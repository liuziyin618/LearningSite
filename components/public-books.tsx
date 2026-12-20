"use client";
import { grammarTitle } from "@site/labels";
import { useEffect, useState } from "react";
import { BookOpen, Search } from "lucide-react";
import { VocabularyPool } from "./vocabulary-pool";
import { Badge, Empty, Modal, Speak } from "./ui";
import { WordCardBody, WordExamples, WordExtras, WordPhrases } from "./word-content";

type Entry = { studyCard?: string; id: string; term: string; meaning: string; phoneticUK: string; phoneticUS: string; example: string; phrases: string; tags: string; grammar: string; roots: string; usageNotes: string; synonyms: string; antonyms: string; collocations: string; etymology: string; sourceNotes?: string };
type Result = { bookCode: string; page: number; total: number; words: Entry[] };

export function PublicBooksView() {
  const [book, setBook] = useState("pending8000"), [query, setQuery] = useState(""), [page, setPage] = useState(0), [result, setResult] = useState<Result | null>(null), [detail, setDetail] = useState<Entry | null>(null), [error, setError] = useState("");
  useEffect(() => {
    if (book === "pending8000") return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/wordbooks?book=${book}&q=${encodeURIComponent(query)}&page=${page}`, { signal: abort.signal, cache: "no-store" }).then(async response => {
        if (!response.ok) throw new Error("词本暂时无法加载");
        setResult(await response.json()); setError("");
      }).catch(reason => { if (reason.name !== "AbortError") setError(reason.message); });
    }, 150);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [book, query, page]);
  return <><div className="book-tabs"><button className={book === "pending8000" ? "selected" : ""} onClick={() => { setBook("pending8000"); setDetail(null); setResult(null); }}><BookOpen size={18} />高考待录词库</button><button className={book === "grammar" ? "selected" : ""} onClick={() => { setBook("grammar"); setPage(0); setResult(null); }}><BookOpen size={18} />{grammarTitle}</button><button className={book === "ielts" ? "selected" : ""} onClick={() => { setBook("ielts"); setPage(0); setResult(null); }}><BookOpen size={18} />雅思词汇</button></div>{book === "pending8000" ? <VocabularyPool /> : <><section className="panel"><div className="panel-title"><h2>{book === "ielts" ? "公共雅思词本" : grammarTitle}</h2><span className="muted">{result?.total ?? "…"} 个词</span></div><div className="search-input"><Search size={18} /><input aria-label="搜索公共词本" value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} placeholder="搜索单词或中文释义" /></div>{error && <p className="notice">{error}</p>}{result?.words.length ? <div className="public-word-grid">{result.words.map(word => <button className="public-word" key={word.id} onClick={() => setDetail(word)}><strong>{word.term}</strong><span>{word.meaning}</span><small>{word.tags}</small></button>)}</div> : <Empty title={result ? "没有找到对应的词" : "正在加载词本"} text={result ? "试试其他关键词。" : "请稍候。"} />}{result && result.total > 40 && <div className="book-pagination"><button className="button secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>上一页</button><span>第 {page + 1} / {Math.ceil(result.total / 40)} 页</span><button className="button secondary" disabled={(page + 1) * 40 >= result.total} onClick={() => setPage(page + 1)}>下一页</button></div>}</section>{book === "ielts" && <p className="fine muted book-credit">词表数据来自 <a href="https://github.com/hefengxian/ielts-vocabulary" target="_blank" rel="noreferrer">hefengxian/ielts-vocabulary</a>（MIT License）。管理员可在孩子账号中选择雅思词本作为学习来源。</p>}{detail && <Modal title={detail.term} onClose={() => setDetail(null)}><div className="word-detail"><div className="phonetics"><span>英 {detail.phoneticUK || "—"}<Speak term={detail.term} word={detail} accent="UK" /></span><span>美 {detail.phoneticUS || "—"}<Speak term={detail.term} word={detail} accent="US" /></span></div><WordCardBody word={detail} /><Badge>{detail.tags}</Badge></div></Modal>}</>}</>;
}
