import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Actor } from "./service";
import type { Tx } from "./db";
import { cleanPoolContent, poolContext, poolData, type PoolContent } from "./vocabulary-pool";
import { acceptedWordSpellings } from "./word-spelling";
import { UserError } from "./errors";
export type FamilyEvidence = { source: string; gloss: string; targetGloss?: string; sense?: string; targetSense?: string; formation?: boolean; sameRoot?: boolean };
export type FamilyLink = { term: string; meaning: string; relation: string; evidence: FamilyEvidence[] };
type FamilyRecord = { term: string; meaning: string; phoneticUK: string; phoneticUS: string; structure: string; grammar?: string; example?: string; exampleCredits?: string[]; related: FamilyLink[] };
type FamilyData = { metadata: { candidateCount: number; candidateWithRelations: number; candidateWithStructure: number; sources: { title: string; url: string; license: string }[] }; aliases: Record<string,string>; contextualSpellings?: string[]; entries: Record<string, FamilyRecord> };
let loaded: FamilyData | undefined;
export function wordFamilies(): FamilyData {
  if (loaded) return loaded;
  const file = join(process.cwd(), "data/word-families.json");
  return loaded = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {
    metadata: { candidateCount: 0, candidateWithRelations: 0, candidateWithStructure: 0, sources: [] },
    aliases: {}, entries: {}
  };
}
export function publicWordFamily(term: string) {
  const data = wordFamilies(), key = term.trim().toLowerCase();
  const canonical = Object.hasOwn(data.aliases, key) ? data.aliases[key] : key;
  return Object.hasOwn(data.entries, key) ? data.entries[key] : Object.hasOwn(data.entries, canonical) ? data.entries[canonical] : null;
}
export type FamilyCard = { word: PoolContent; source: string; structure: string; related: FamilyLink[]; sourceNotes: string; sources: FamilyData["metadata"]["sources"] };
export async function wordFamilyCard(tx: Tx, actor: Actor, rawTerm: string, context: "study" | "prepare" = "study"): Promise<FamilyCard> {
  const term = rawTerm.trim().toLowerCase();
  if (!/^[a-z]+(?:[-' ][a-z]+)*$/.test(term) || term.length > 100) throw new UserError("请填写有效的英文单词", 400);
  const data = wordFamilies(), family = publicWordFamily(term), canonical = Object.hasOwn(data.aliases, term) ? data.aliases[term] : term;
  const spellings = data.contextualSpellings?.includes(term) ? [term] : [...new Set([term, canonical, ...acceptedWordSpellings({term}), ...Object.keys(data.aliases).filter(t => data.aliases[t] === canonical)])];
  const own = await poolContext(tx, actor);
  const childWhere = {role:"child" as const, active:true, ...(actor.role === "parent" ? {parentId:actor.id} : actor.role === "child" ? {id:actor.id} : {})};
  const children = await tx.user.findMany({where:childWhere, orderBy:{createdAt:"asc"}, select:{id:true, parentId:true, wordSource:true, sourceParentId:true}});
  const learner = children.find(c => c.id === actor.selectedChildId) ?? children[0];
  const studyBooks = !learner ? [] : learner.wordSource === "ielts" ? ["ielts"] : learner.wordSource === "grammar" ? ["grammar"] : learner.wordSource === "parent" ? [learner.sourceParentId ? `parent:${learner.sourceParentId}` : "grammar"] : ["grammar", ...(learner.parentId ? [`parent:${learner.parentId}`] : [])];
  const studyOrder = learner?.wordSource === "family" ? [own.targetBook, ...studyBooks] : studyBooks;
  const books = [...new Set([...(context === "prepare" ? [own.targetBook] : studyOrder), own.targetBook, "grammar", "ielts"])];
  const scope = actor.role === "child" ? {bookCode:{in:books},status:"active" as const} : actor.role === "parent" ? {OR:[{bookCode:own.targetBook},{bookCode:{in:books},status:"active" as const}]} : {bookCode:{in:books}};
  const [formal, drafts] = await Promise.all([
    tx.word.findMany({where:{term:{in:spellings},...scope},orderBy:{entryOrder:"asc"}}),
    tx.vocabularyDraft.findMany({where:{ownerId:own.ownerId,term:{in:spellings},status:{in:["pending","known"]}},orderBy:{updatedAt:"desc"}})
  ]);
  formal.sort((a,b)=>books.indexOf(a.bookCode)-books.indexOf(b.bookCode)||Number(b.term===term)-Number(a.term===term));
  const draft = drafts.find(d => d.term === term) ?? drafts[0];
  const seed = poolData().words.find(w => w.term === term) ?? poolData().words.find(w => spellings.includes(w.term));
  const preferredBooks = context === "prepare" ? [own.targetBook] : studyBooks;
  const preferredFormal = formal.filter(w => preferredBooks.includes(w.bookCode));
  // A sparse public fallback must not hide an enriched candidate card. Actual
  // study-source words and family edits still retain their exact saved fields.
  const selectedFormal = preferredFormal[0] ?? (!seed ? formal[0] : undefined);
  let content: PoolContent, source: string, notes = "";
  if (draft && (context === "prepare" || !preferredFormal.length)) {content=cleanPoolContent(draft.content as PoolContent);source="当前家庭保存的备课内容";}
  else if (selectedFormal) {content=cleanPoolContent(selectedFormal);source="当前可见的正式词库";notes=selectedFormal.sourceNotes;}
  else if (seed) {content=cleanPoolContent(seed);source="公共候选词本";notes=[...seed.sources,...(seed.exampleCredits??[])].join("\n");}
  else if (family) {content=cleanPoolContent({term:family.term,meaning:family.meaning,phoneticUK:family.phoneticUK,phoneticUS:family.phoneticUS,grammar:family.grammar??"",example:family.example??"",roots:family.structure,phrases:"",usageNotes:"",synonyms:"",antonyms:"",collocations:"",etymology:"",tags:"衍生词参考卡片"});source="词典参考卡片";notes=(family.exampleCredits??[]).join("\n");}
  else throw new UserError("暂无可靠的词条资料，可以由家长补充。",404);
  if (content.studyCard) return {word:content,source,structure:"",related:[],sourceNotes:notes,sources:[]};
  return {word:content,source,structure:family?.structure??"",related:family?.related??[],sourceNotes:notes,sources:data.metadata.sources};
}
