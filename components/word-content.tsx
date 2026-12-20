"use client";
import { useEffect, useRef, useState } from "react";
import { Modal, Speak } from "./ui";
import { describeWordStructure } from "@/lib/word-roots";
import { acceptedWordSpellings } from "@/lib/word-spelling";
import { parseStudyCard, type StudyCardBlock } from "@/lib/study-card";

function CardText({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => part.startsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part)}</>;
}

function CardExample({ english, chinese, visibleInitially = true, gaokao = false }: { english: string; chinese: string; visibleInitially?: boolean; gaokao?: boolean }) {
  const [visible, setVisible] = useState(visibleInitially);
  return <div className={`example-row${gaokao ? " gaokao-example" : ""}`}>
    <p className="word-example-english" lang="en"><CardText text={english} /></p>
    <div className="example-actions"><Speak term={english.replaceAll("**", "")} accent="UK" sentence label="朗读例句" /><button type="button" className="example-translate" aria-expanded={visible} onClick={() => setVisible(!visible)}>{visible ? "收起中文" : "查看中文"}</button></div>
    {visible && <p className="example-chinese" lang="zh-CN">{chinese || "暂无中文翻译，可由家长补充。"}</p>}
  </div>;
}

function CardBlocks({ blocks }: { blocks: StudyCardBlock[] }) {
  return <>{blocks.map((block, i) => {
    if (block.kind === "example") return <CardExample key={`${i}-${block.english}-${block.chinese}`} english={block.english} chinese={block.chinese} gaokao />;
    if (block.kind === "source") return <p className="word-card-source" key={i}><a href={block.url} target="_blank" rel="noreferrer">{block.text}</a></p>;
    if (block.kind === "sense") return <section className="word-sense" key={i}><h3 className="gaokao-sense"><CardText text={block.text} /></h3><CardBlocks blocks={block.blocks} /></section>;
    if (block.kind === "collocation") return <div className="word-collocation" key={i}><p className="gaokao-collocation"><CardText text={block.text} /></p><CardBlocks blocks={block.blocks} /></div>;
    if (block.kind === "derivative") return <section className="word-derivative" key={i}><h4>{block.text}</h4><CardBlocks blocks={block.blocks} /></section>;
    return <p className={block.kind === "phonetics" ? "word-card-phonetics" : undefined} key={i}><CardText text={block.text} /></p>;
  })}</>;
}

// A deliberately small text format: no HTML, scripts, images or arbitrary links.
export function StudyCard({ value }: { value: string }) {
  return <section className="word-card-content gaokao-study-card" aria-label="高考生词卡">{parseStudyCard(value).map((section, i) => section.title === "依据与说明"
    ? <details className="word-card-sources" key={i}><summary>{section.title}</summary><CardBlocks blocks={section.blocks} /></details>
    : <div className="word-card-section" key={i}>{section.title && <h3 className="word-card-section-title">{section.title}</h3>}<CardBlocks blocks={section.blocks} /></div>)}</section>;
}

export function WordCardBody({ word, context = "study" }: { word: ExtraWord & { studyCard?: string; example?: string; phrases?: string }; context?: "study" | "prepare" }) {
  if (word.studyCard?.trim()) return <StudyCard value={word.studyCard} />;
  return <div className="word-card-content"><h3 className="word-primary-meaning">{word.meaning}</h3><WordPhrases value={word.phrases} /><WordExamples key={word.term} value={word.example} />{context === "prepare" ? null : <WordExtras word={word} context={context} />}</div>;
}

export function WordPhrases({ value = "" }: { value?: string }) {
  const rows = value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!rows.length) return null;
  return <section className="word-phrases" aria-label="常用短语">
    <h3>常用短语</h3>
    <dl>{rows.map((line, index) => {
      const [phrase, ...meaning] = line.split("｜");
      return <div key={`${line}-${index}`}><dt><span>{phrase.trim()}</span><Speak term={phrase.trim()} accent="UK" sentence label="朗读短语" /></dt><dd>{meaning.join("｜").trim()}</dd></div>;
    })}</dl>
  </section>;
}

export function WordExamples({ value = "" }: { value?: string }) {
  const rows = value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!rows.length) return null;
  return <section className="word-examples" aria-label="例句"><h3>例句</h3>{rows.map((line, index) => {
    const [english, ...translation] = line.split("｜");
    return <CardExample key={`${line}-${index}`} english={english.trim()} chinese={translation.join("｜").trim()} visibleInitially={false} />;
  })}</section>;
}

type ExtraWord = { term: string; meaning?: string; grammar?: string; roots?: string; usageNotes?: string; synonyms?: string; antonyms?: string; collocations?: string; etymology?: string; sourceNotes?: string };

function WordExtraFields({word}: {word: ExtraWord}) {
  const spellings = acceptedWordSpellings(word);
  const fields = [["可接受拼写", spellings.length > 1 ? `${spellings.join(" / ")}（英美拼写均可）` : undefined], ["语法与词性", word.grammar], ["词根词缀／构词提示", word.roots?.trim() || (describeWordStructure(word.term).startsWith("暂无可靠") ? undefined : describeWordStructure(word.term))], ["用法提示", word.usageNotes], ["同义词", word.synonyms], ["反义词", word.antonyms], ["常见搭配", word.collocations], ["词源", word.etymology]].filter((entry): entry is [string, string] => Boolean(entry[1]?.trim()));
  if (!fields.length) return null;
  return <><dl className="word-extras">{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{word.sourceNotes && <details className="word-source-notes"><summary>资料来源与例句署名</summary><p>{word.sourceNotes}</p></details>}</>;
}

export function WordExtras({word, context = "study"}: {word: ExtraWord; context?: "study" | "prepare"}) {
  return <><WordExtraFields word={word} /><WordFamilyExplorer term={word.term} existingRoots={word.roots} context={context} /></>;
}

type FamilyCard = import("@/lib/word-families").FamilyCard;
function FamilyLinks({card, onOpen, disabled}: {card:FamilyCard;onOpen:(term:string)=>void;disabled:boolean}) {
  const [expanded,setExpanded]=useState(false);
  useEffect(()=>setExpanded(false),[card.word.term]);
  const links=expanded?card.related:card.related.slice(0,12);
  return <>{card.related.length ? <><div className="family-links">{links.map(link=><button type="button" className="family-link" key={link.term} disabled={disabled} onClick={()=>onOpen(link.term)}><strong>{link.term}</strong><span>{link.meaning}</span><small>{link.relation} · 查看卡片 →</small></button>)}</div>{card.related.length>12&&<button type="button" className="text-button" onClick={()=>setExpanded(!expanded)}>{expanded?"收起词族":`查看全部 ${card.related.length} 个词族成员`}</button>}</> : <p className="fine muted">暂未收录可靠的衍生词；这个词可以结合释义和例句整体记忆。</p>}</>;
}
export function WordFamilyExplorer({term,existingRoots,context="study"}: {term:string;existingRoots?:string;context?:"study"|"prepare"}) {
  const [root,setRoot]=useState<FamilyCard|null>(null),[loading,setLoading]=useState(false),[rootError,setRootError]=useState("");
  const [opened,setOpened]=useState(false),[stack,setStack]=useState<FamilyCard[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const [retry,setRetry]=useState(0);
  const request=useRef(0),controller=useRef<AbortController|null>(null),section=useRef<HTMLDivElement>(null);
  const close=()=>{request.current++;controller.current?.abort();setOpened(false);setStack([]);setBusy(false);setError("");};
  useEffect(()=>{
    const abort=new AbortController();setRoot(null);setLoading(true);setRootError("");close();
    const timer=setTimeout(async()=>{
      try {
        const response=await fetch(`/api/word-family?${new URLSearchParams({term,context})}`,{signal:abort.signal,cache:"no-store"});
        const data=await response.json();if(!response.ok)throw new Error(data.error??"词族资料暂时无法加载");
        if(!abort.signal.aborted)setRoot(data);
      }catch(e){if(!abort.signal.aborted)setRootError(e instanceof Error?e.message:"词族资料暂时无法加载");}
      finally{if(!abort.signal.aborted)setLoading(false);}
    },180);
    return()=>{clearTimeout(timer);abort.abort();controller.current?.abort();request.current++;};
  },[term,context,retry]);
  useEffect(()=>{if(opened&&stack.length){section.current?.closest(".modal-body")?.scrollTo({top:0});section.current?.focus({preventScroll:true});}},[stack,opened]);
  async function open(target:string) {
    const current=++request.current;controller.current?.abort();const abort=new AbortController();controller.current=abort;
    setOpened(true);setBusy(true);setError("");
    try{
      const response=await fetch(`/api/word-family?${new URLSearchParams({term:target,context})}`,{signal:abort.signal,cache:"no-store"});
      const card=await response.json();if(!response.ok)throw new Error(card.error??"暂时无法打开这个词");
      if(current===request.current&&!abort.signal.aborted)setStack(previous=>[...previous,card]);
    }catch(e){if(current===request.current&&!abort.signal.aborted)setError(e instanceof Error?e.message:"暂时无法打开这个词");}
    finally{if(current===request.current)setBusy(false);}
  }
  function back(){request.current++;controller.current?.abort();setBusy(false);setError("");if(stack.length<=1)close();else setStack(previous=>previous.slice(0,-1));}
  const card=stack.at(-1);
  return <section className="word-family" aria-label="衍生词与词族"><h3>衍生词与词族</h3><p className="fine muted">点击查看单词卡片，再返回继续。查看不会录入新词或改变学习进度。</p>
    {loading&&<p className="fine muted" role="status">正在核对词族资料…</p>}
    {rootError&&<p className="fine muted">{rootError} <button type="button" className="text-button" onClick={()=>setRetry(n=>n+1)}>重试</button></p>}
    {root&&<>{root.structure&&!existingRoots?.includes(root.structure)&&<p className="family-structure">{root.structure}</p>}<FamilyLinks card={root} onOpen={open} disabled={busy}/></>}
    {opened&&<Modal title={card?`词族卡片 · ${card.word.term}`:"正在打开词族卡片"} wide onClose={close} footer={<div className="family-navigation"><button type="button" className="button secondary" onClick={back}>{stack.length>1?"返回上一个词":`返回原词 ${term}`}</button>{stack.length>1&&<button type="button" className="button primary" onClick={close}>返回原词 {term}</button>}</div>}>
      {busy&&<p role="status">正在加载单词卡片…</p>}{error&&<p className="notice" role="alert">{error}</p>}
      {card&&<div className="word-detail family-card" ref={section} tabIndex={-1} data-testid="family-card"><p className="fine muted">{term} → {stack.map(s=>s.word.term).join(" → ")} · {card.source}</p><h2>{card.word.term}</h2><div className="phonetics"><span>英 {card.word.phoneticUK||"音标待核验"}<Speak term={card.word.term} word={card.word} accent="UK"/></span><span>美 {card.word.phoneticUS||"音标待核验"}<Speak term={card.word.term} word={card.word} accent="US"/></span></div>{card.word.studyCard ? <StudyCard value={card.word.studyCard} /> : <><h3>{card.word.meaning}</h3><WordPhrases value={card.word.phrases}/><WordExamples key={card.word.term} value={card.word.example}/><WordExtraFields word={{...card.word,sourceNotes:card.sourceNotes}}/></>}{card.structure&&!card.word.roots.includes(card.structure)&&<p className="family-structure">{card.structure}</p>}<h3>继续查看词族</h3><FamilyLinks card={card} onOpen={open} disabled={busy}/><details className="family-evidence"><summary>词族依据与来源</summary><p>衍生词、同根词和构词相关词按关系分别标注；同根不代表含义相同。</p>{card.sources.map(source=><p key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.title}</a> · {source.license}</p>)}</details></div>}
    </Modal>}
  </section>;
}
