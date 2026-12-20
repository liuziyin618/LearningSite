import { grammarTitle } from "@site/labels";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import type { Actor } from "./service";
import type { Tx } from "./db";
import { UserError } from "./errors";
import { phonetics } from "./phonetics";
import { acceptedWordSpellings } from "./word-spelling";
import { pronunciationWriteFields } from "./pronunciation-write-guard";
import { assertDocumentPronunciationReady, canonicalDocumentTerm, documentPronunciationBlock } from "@site/review";

export const POOL_BOOK = "pending8000";
export const wordContentSchema = z.object({
  term: z.string().trim().min(1).max(100).regex(/^(?:[A-Za-z]+(?:[-' ][A-Za-z]+)*|[A-Za-z]+-)$/, "请填写英文单词、短语或带连字符的前缀").transform(s => s.toLowerCase()),
  meaning: z.string().trim().min(1, "请填写中文释义").max(500),
  phoneticUK: z.string().max(200).default(""), phoneticUS: z.string().max(200).default(""),
  example: z.string().max(5000).default(""), phrases: z.string().max(4000).default(""),
  grammar: z.string().max(3000).default(""), roots: z.string().max(3000).default(""),
  usageNotes: z.string().max(3000).default(""), synonyms: z.string().max(2000).default(""),
  antonyms: z.string().max(2000).default(""), collocations: z.string().max(3000).default(""),
  etymology: z.string().max(3000).default(""), tags: z.string().max(200).default(""),
  studyCard: z.string().max(30000).optional()
}).strict().transform(value => ({ ...value, term: canonicalDocumentTerm(value.term, value.meaning) })).superRefine((value, ctx) => {
  if (value.term.endsWith("-") && !/前缀|\bprefix\b/i.test(value.meaning)) ctx.addIssue({ code: "custom", path: ["term"], message: "末尾连字符仅用于前缀词条，请在释义中注明前缀" });
  for (const field of ["example", "phrases"] as const) for (const line of value[field].split(/\r?\n/).filter(s => s.trim())) {
    const parts = line.split("｜");
    if (parts.length !== 2 || parts.some(s => !s.trim())) ctx.addIssue({ code: "custom", path: [field], message: `${field === "example" ? "例句" : "短语"}请按每行“英文｜中文”填写` });
  }
});
export type PoolContent = z.infer<typeof wordContentSchema>;
export type PoolSeedEntry = PoolContent & { priority: number; tier: string; sources: string[]; exampleCredits?: string[]; retiredReason?: string; canonical?: string; verification?: "verified" | "unverified"; verificationNote?: string };
type PoolData = { metadata: { title: string; count: number; basicCount: number; excludedExistingCount: number; description: string; wordFamilies?: { withStructure: number; withRelations: number; referenceCards: number }; quality?: { retired: number; replacements: number; refined: number }; credits: { title: string; url: string; license: string }[] }; words: PoolSeedEntry[]; retiredWords?: PoolSeedEntry[] };
function readPool(filename: string): PoolData {
  const file = join(process.cwd(), "data", filename);
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  return {
    metadata: { title: "待录入词库", description: "", count: 0, basicCount: 0, excludedExistingCount: 0, credits: [] },
    words: []
  };
}
let loaded: PoolData | undefined;
export function poolData(): PoolData {
  if (!loaded) loaded = readPool("pending-8000-words.json");
  return loaded!;
}
let gaokaoLoaded: PoolData | undefined;
export function gaokaoPoolData(): PoolData {
  if (gaokaoLoaded) return gaokaoLoaded;
  const data: PoolData = readPool("pending-gaokao-words.json");
  const canonical = new Map<string, string>(), words: PoolSeedEntry[] = [], retired: PoolSeedEntry[] = [];
  for (const word of data.words) {
    const spellings = acceptedWordSpellings(word), duplicate = spellings.map(s => canonical.get(s)).find(Boolean);
    if (word.retiredReason || duplicate) retired.push({ ...word, ...(duplicate ? { canonical: duplicate, retiredReason: "拼写变体合并到主词条。" } : {}) });
    else { words.push(word); for (const spelling of spellings) canonical.set(spelling, word.term); }
  }
  return gaokaoLoaded = { ...data, words, retiredWords: retired };
}
const baseMap = () => new Map([...gaokaoPoolData().words, ...(gaokaoPoolData().retiredWords ?? [])].map(w => [w.term, w]));
// Keep source metadata out of the editable/importable content.
export function cleanPoolContent(entry: PoolSeedEntry | PoolContent): PoolContent {
  const { term, meaning, phoneticUK = "", phoneticUS = "", example = "", phrases = "", grammar = "", roots = "", usageNotes = "", synonyms = "", antonyms = "", collocations = "", etymology = "", tags = "" } = entry;
  return wordContentSchema.parse({ term, meaning, phoneticUK, phoneticUS, example, phrases, grammar, roots, usageNotes, synonyms, antonyms, collocations, etymology, tags, ...(entry.studyCard !== undefined ? { studyCard: entry.studyCard } : {}) });
}
export async function poolContext(tx: Tx, actor: Actor) {
  let ownerId = actor.id;
  if (actor.role !== "parent") {
    const selected = actor.role === "child" ? await tx.user.findUnique({ where: { id: actor.id } }) : actor.selectedChildId ? await tx.user.findUnique({ where: { id: actor.selectedChildId } }) : null;
    const grammarOwner = await tx.word.findFirst({ where: { bookCode: "grammar" }, orderBy: { entryOrder: "asc" }, select: { createdById: true } });
    ownerId = selected?.parentId ?? grammarOwner?.createdById ?? actor.id;
  }
  const ownsGrammar = await tx.word.findFirst({ where: { bookCode: "grammar", createdById: ownerId } });
  const targetBook = ownsGrammar ? "grammar" : `parent:${ownerId}`;
  return { ownerId, targetBook, targetTitle: ownsGrammar ? grammarTitle : "我的生词库", canManage: actor.role !== "child" };
}
export type PoolEntry = PoolContent & { id: string; version: number; status: string; priority: number; tier: string; sources: string[]; exampleCredits: string[]; importedWordId: string | null; edited: boolean; retiredReason?: string; canonical?: string; verificationNote?: string; importBlockedReason?: string };
export function matchesPoolCoverage(word: Pick<PoolContent, "example" | "phrases"> & { tags?: string }, filter = "") {
  const examples = Boolean(word.example.trim()), phrases = Boolean(word.phrases.trim());
  return filter === "refined" ? Boolean(word.tags?.includes("重点精编") || word.tags?.includes("真题用法依据")) : filter === "complete" ? examples && phrases : filter === "missingExamples" ? !examples : filter === "missingPhrases" ? !phrases : true;
}
export async function listPool(tx: Tx, actor: Actor, params: { q?: string; page?: number; status?: string; tier?: string; sort?: string; coverage?: string } = {}) {
  const context = await poolContext(tx, actor), data = gaokaoPoolData();
  const [drafts, existing] = await Promise.all([
    tx.vocabularyDraft.findMany({ where: { ownerId: context.ownerId } }),
    tx.word.findMany({ where: { bookCode: context.targetBook }, select: { term: true, meaning: true, grammar: true } })
  ]);
  const overlay = new Map(drafts.map(d => [d.sourceKey, d])), existingTerms = new Set(existing.flatMap(w => acceptedWordSpellings(w).map(s => s.toLowerCase())));
  const archived = new Map((data.retiredWords ?? []).map(w => [w.term, w]));
  const aliases = new Map(drafts.filter(d => {
    const canonical = archived.get(d.sourceKey)?.canonical;
    return canonical && !overlay.has(canonical) && acceptedWordSpellings(d.content as PoolContent).includes(canonical);
  }).map(d => [archived.get(d.sourceKey)!.canonical!, d]));
  const represented = new Set<string>();
  const entries: PoolEntry[] = [];
  for (const seed of [...data.words, ...(data.retiredWords ?? [])]) {
    if (represented.has(seed.term)) continue;
    const draft = overlay.get(seed.term) ?? aliases.get(seed.term), source = draft ? archived.get(draft.sourceKey) ?? seed : seed;
    const content = draft ? cleanPoolContent(draft.content as PoolContent) : cleanPoolContent(seed);
    const status = draft ? draft.status === "pending" && content.meaning === "用法待核验" ? "unverified" : draft.status : seed.retiredReason ? "retired" : seed.verification === "unverified" ? "unverified" : "pending";
    entries.push({ ...content, id: draft?.sourceKey ?? seed.term, version: draft?.version ?? 0, status, priority: seed.priority, tier: source.retiredReason ? "历史备选" : seed.tier, sources: source.sources, exampleCredits: source.exampleCredits ?? [], importedWordId: draft?.importedWordId ?? null, edited: Boolean(draft), retiredReason: source.retiredReason, canonical: source.canonical, verificationNote: draft ? "家庭保存的内容；来源只证明公共底稿，修改内容需另行核验。" : seed.verificationNote });
    if (draft) { represented.add(draft.sourceKey); overlay.delete(draft.sourceKey); }
  }
  for (const draft of overlay.values()) entries.push({ ...cleanPoolContent(draft.content as PoolContent), id: draft.sourceKey, version: draft.version, status: draft.status, priority: data.words.length + draft.createdAt.getTime() / 1e13, tier: "家长补充", sources: [], exampleCredits: [], importedWordId: draft.importedWordId, edited: true });
  if (context.targetBook === "grammar") for (const entry of entries) {
    const blocked = documentPronunciationBlock(entry.term);
    if (blocked && entry.edited && entry.status === "pending") {
      entry.status = "unverified";
      entry.verificationNote = blocked;
      entry.importBlockedReason = blocked;
    }
  }
  const alreadyExists = (w: PoolEntry) => ["pending", "unverified"].includes(w.status) && acceptedWordSpellings(w).some(s => existingTerms.has(s.toLowerCase()));
  const counts = { unverified: entries.filter(w => w.status === "unverified" && !alreadyExists(w)).length, pending: entries.filter(w => w.status === "pending" && !alreadyExists(w)).length, imported: entries.filter(w => w.status === "imported").length, known: entries.filter(w => w.status === "known").length, deleted: entries.filter(w => w.status === "deleted").length, existing: entries.filter(alreadyExists).length, retired: entries.filter(w => w.status === "retired").length };
  const status = ["pending", "imported", "known", "deleted", "existing", "retired", "unverified"].includes(params.status ?? "") ? params.status! : "pending";
  const query = (params.q ?? "").trim().toLowerCase().slice(0, 100);
  const scope = entries.filter(w => (status === "existing" ? alreadyExists(w) : w.status === status && !alreadyExists(w)) && (!params.tier || w.tier === params.tier) && (!query || [w.term, w.meaning, w.phrases, w.example, w.tags, w.grammar, w.collocations, w.canonical ?? ""].some(s => s.toLowerCase().includes(query))));
  const coverage = { total: scope.length, withExamples: scope.filter(w => w.example.trim()).length, withPhrases: scope.filter(w => w.phrases.trim()).length, complete: scope.filter(w => matchesPoolCoverage(w, "complete")).length };
  const matches = scope.filter(w => matchesPoolCoverage(w, params.coverage));
  matches.sort(params.sort === "alphabet" ? (a, b) => a.term.localeCompare(b.term) : (a, b) => Number(b.term === query || b.canonical === query) - Number(a.term === query || a.canonical === query) || a.priority - b.priority);
  const page = Math.min(Math.max(0, Math.floor(params.page ?? 0)), Math.max(0, Math.ceil(matches.length / 40) - 1));
  return { bookCode: POOL_BOOK, ...context, page, total: matches.length, counts, coverage, words: matches.slice(page * 40, (page + 1) * 40), metadata: data.metadata };
}
export async function poolAction(tx: Tx, actor: Actor, action: string, raw: unknown) {
  if (actor.role === "child") throw new UserError("需要家长或管理员权限", 403);
  const context = await poolContext(tx, actor);
  const p = z.object({ key: z.string().min(1).max(150).optional(), version: z.number().int().min(0), content: wordContentSchema.optional() }).strict().parse(raw);
  const key = p.key ?? `custom:${randomUUID()}`;
  if (!p.key && !["pool.save", "pool.import"].includes(action)) throw new UserError("请选择待录词条");
  // Serialize an entire family's edits/imports, including different source keys renamed to one term.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`vocabulary-pool:${context.ownerId}`}))`;
  const draft = await tx.vocabularyDraft.findUnique({ where: { ownerId_sourceKey: { ownerId: context.ownerId, sourceKey: key } } });
  const seed = baseMap().get(key);
  if (!draft && !seed && p.key) throw new UserError("待录词条不存在", 404);
  if (action === "pool.import" && draft?.status === "imported") return { message: "该词已导入，无需重复导入", wordId: draft.importedWordId, alreadyImported: true };
  if (p.version !== (draft?.version ?? 0)) throw new UserError("词条已在其他页面更新，请重新打开后继续；当前内容未被覆盖", 409);
  if (draft?.status === "imported") throw new UserError("此词已导入，请到正式生词库编辑", 409);
  const content = p.content ?? (draft ? cleanPoolContent(draft.content as PoolContent) : seed ? cleanPoolContent(seed) : null);
  if (!content) throw new UserError("请填写单词和释义");
  if (!["pool.save", "pool.import", "pool.known", "pool.delete", "pool.restore"].includes(action)) throw new UserError("未知待录操作");
  if (["pool.save", "pool.import"].includes(action) && draft && draft.status !== "pending") throw new UserError("请先恢复此词，再编辑或导入", 409);
  let importedWordId: string | null = null;
  if (["pool.save", "pool.import"].includes(action)) {
    const spellings = new Set(acceptedWordSpellings(content));
    const pendingDrafts = await tx.vocabularyDraft.findMany({ where: { ownerId: context.ownerId, sourceKey: { not: key }, status: "pending" }, select: { content: true } });
    const duplicateDraft = pendingDrafts.some(d => acceptedWordSpellings(d.content as PoolContent).some(s => spellings.has(s)));
    const legacyCanonical = draft && seed?.canonical && spellings.has(seed.canonical) ? seed.canonical : undefined;
    const duplicateSeed = gaokaoPoolData().words.find(w => w.term !== key && w.term !== legacyCanonical && acceptedWordSpellings(w).some(s => spellings.has(s)));
    if (duplicateDraft || duplicateSeed && !await tx.vocabularyDraft.findFirst({ where: { ownerId: context.ownerId, sourceKey: duplicateSeed.term, status: { in: ["known", "deleted", "imported"] } } })) throw new UserError("待录词库已有同名单词或拼写变体，请搜索并编辑已有词条", 409);
    const formalWords = await tx.word.findMany({ where: { bookCode: context.targetBook }, select: { term: true, meaning: true, grammar: true } });
    if (formalWords.some(w => acceptedWordSpellings(w).some(s => spellings.has(s)))) throw new UserError("正式词库已包含此词或拼写变体，请到生词库编辑；不会覆盖已有内容和进度", 409);
  }
  if (action === "pool.import") {
    const sound = phonetics(content.term, content);
    const prepared = { ...content, bookCode: context.targetBook, phoneticUK: content.phoneticUK || sound.uk, phoneticUS: content.phoneticUS || sound.us };
    assertDocumentPronunciationReady(content.term, context.targetBook, prepared);
    if (content.meaning === "用法待核验" || seed?.verification === "unverified" && !content.studyCard?.trim()) throw new UserError("请先补充有依据的高考卡片，再导入学习词库");
    const word = await tx.word.create({ data: { ...content, bookCode: context.targetBook, createdById: context.ownerId, approvedById: actor.id, status: "active", phonetic: content.phoneticUK || sound.uk || sound.us,
      sourceNotes: seed ? ["高考用法资料（内容可能已由家长调整）；例句为教学改写，非真题原句。来源只证明已核对用法，不证明频率或书写等级。", ...seed.sources, ...(seed.exampleCredits ?? [])].join("\n") : "家长自行整理录入。",
      phoneticUK: content.phoneticUK || sound.uk, phoneticUS: content.phoneticUS || sound.us, ...(context.targetBook === "grammar" ? pronunciationWriteFields({ ...content, bookCode: context.targetBook, phoneticUK: content.phoneticUK || sound.uk, phoneticUS: content.phoneticUS || sound.us }) : {}) } });
    importedWordId = word.id;
  }
  const status = action === "pool.import" ? "imported" : action === "pool.known" ? "known" : action === "pool.delete" ? "deleted" : "pending";
  const fields = { term: content.term, content: content as Prisma.InputJsonValue, status, importedWordId };
  const saved = draft ? await tx.vocabularyDraft.update({ where: { id: draft.id }, data: { ...fields, version: { increment: 1 } } }) : await tx.vocabularyDraft.create({ data: { ownerId: context.ownerId, sourceKey: key, ...fields } });
  return { message: action === "pool.import" ? `已导入${context.targetTitle}，并从待录列表移除` : action === "pool.delete" ? "已移入回收站，可随时恢复" : action === "pool.known" ? "已标记为已会，从待录列表移除" : action === "pool.restore" ? "已恢复到待录列表" : "草稿已保存", key, version: saved.version, wordId: importedWordId };
}
