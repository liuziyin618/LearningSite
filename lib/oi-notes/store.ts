import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma, type OiNote } from "@prisma/client";
import { db, transaction, type Tx } from "../db";
import { UserError } from "../errors";
import { safeNoteBody, notePlainText } from "./document";
import { emptyNoteBody, type Note, type NoteSnapshot, type NotePage } from "./types";
import type { JSONContent } from "@tiptap/core";

const id = z.string().min(1).max(100);
const revision = z.number().int().positive();
const notebookId = z.string().uuid().nullable();
const tags = z
  .array(z.string().trim().min(1).max(40))
  .max(30)
  .transform((a) => [...new Set(a)]);
const title = z
  .string()
  .trim()
  .max(500)
  .transform((s) => s || "无标题笔记");
const content = z.object({ title, body: z.unknown().transform(safeNoteBody), tags, notebookId });
const changeKey = z.object({ id, revision });
const conflict = () => new UserError("笔记已有其他修改，请查看最新版本", 409);
const withPoint = { point: { select: { content: true } } };
const asJson = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

function fromText(text: string): JSONContent {
  return {
    type: "doc",
    content: text
      .split(/\r?\n/)
      .map((line) => ({ type: "paragraph", content: line ? [{ type: "text", text: line }] : [] })),
  };
}
function asNote(row: OiNote & { point: { content: string } | null }): Note {
  const { id, pointId, title, notebookId, pinned, favorite, tags, body, version, createdAt, updatedAt, deletedAt } =
    row;
  return {
    id,
    pointId,
    pointTitle: row.point?.content ?? null,
    title,
    notebookId,
    pinned,
    favorite,
    tags,
    plainText: body,
    body: (row.richBody as JSONContent) ?? fromText(body),
    revision: version,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    deletedAt: deletedAt?.toISOString() ?? null,
  };
}
async function owned(tx: Tx, childId: string, noteId: string, allowTrash = false) {
  const row = await tx.oiNote.findFirst({
    where: { childId, id: noteId, deletedAt: allowTrash ? undefined : null },
    include: withPoint,
  });
  if (!row) throw new UserError("笔记不存在或无权访问", 404);
  return asNote(row);
}
async function archive(tx: Tx, note: Note, source: string) {
  await tx.oiNoteVersion.createMany({
    data: [
      { noteId: note.id, version: note.revision, source, snapshot: asJson(note), createdAt: new Date(note.updatedAt) },
    ],
    skipDuplicates: true,
  });
  if (note.revision > 100)
    await tx.oiNoteVersion.deleteMany({ where: { noteId: note.id, version: { lte: note.revision - 100 } } });
}
export async function notePage(childId: string, noteId: string): Promise<NotePage> {
  const note = await owned(db, childId, noteId, true);
  const [history, assets] = await Promise.all([
    db.oiNoteVersion.findMany({ where: { noteId, note: { childId } }, orderBy: { version: "desc" }, take: 100 }),
    db.oiAsset.findMany({
      where: { noteId, note: { childId } },
      select: { id: true, name: true, mime: true, size: true },
    }),
  ]);
  return {
    note,
    assets,
    versions: history.map((v) => ({
      revision: v.version,
      source: v.source,
      createdAt: v.createdAt.toISOString(),
      snapshot: v.snapshot as unknown as Note,
    })),
  };
}

export async function noteSnapshot(childId: string, p: URLSearchParams): Promise<NoteSnapshot> {
  const [books, meta] = await Promise.all([
    db.oiNotebook.findMany({ where: { childId }, orderBy: [{ position: "asc" }, { title: "asc" }, { id: "asc" }] }),
    db.oiNote.findMany({
      where: { childId },
      select: { deletedAt: true, notebookId: true, tags: true, pointId: true, favorite: true },
    }),
  ]);
  const active = meta.filter((n) => !n.deletedAt),
    linked = active.filter((n) => n.pointId).length;
  const counts = {
    all: active.length,
    trash: meta.length - active.length,
    linked,
    standalone: active.length - linked,
    favorite: active.filter((n) => n.favorite).length,
    unfiled: active.filter((n) => !n.notebookId).length,
  };
  const notebooks = books.map(({ childId: _, ...b }) => ({
    ...b,
    count: active.filter((n) => n.notebookId === b.id).length,
  }));
  const tagCounts = new Map<string, number>();
  for (const n of active) for (const t of n.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  const view = p.get("view"),
    book = p.get("notebook"),
    search = p.get("q")?.trim().slice(0, 200),
    tag = p.get("tag");
  const where: Prisma.OiNoteWhereInput = { childId, deletedAt: view === "trash" ? { not: null } : null };
  if (view === "favorite") where.favorite = true;
  if (view === "unfiled") where.notebookId = null;
  if (view === "linked") where.pointId = { not: null };
  if (view === "standalone") where.pointId = null;
  if (book) {
    const ids = new Set([book]);
    for (const parent of ids) for (const b of books) if (b.parentId === parent) ids.add(b.id);
    where.notebookId = { in: [...ids] };
  }
  if (tag) where.tags = { has: tag };
  if (search) {
    const match = { contains: search.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
    const tagMatches = [...tagCounts.keys()].filter((t) => t.toLowerCase().includes(search.toLowerCase()));
    where.OR = [
      { title: match },
      { body: match },
      { point: { content: match } },
      ...(tagMatches.length ? [{ tags: { hasSome: tagMatches } }] : []),
    ];
  }
  const sort = p.get("sort");
  const total = await db.oiNote.count({ where });
  const page = Math.max(0, Math.min(Math.ceil(total / 40) - 1, Math.floor(Number(p.get("page")) || 0)));
  const rows = await db.oiNote.findMany({
    where,
    orderBy: [
      { pinned: "desc" },
      sort === "title" ? { title: "asc" } : sort === "created" ? { createdAt: "desc" } : { updatedAt: "desc" },
      { id: "asc" },
    ],
    take: 40,
    skip: 40 * page,
    select: {
      id: true,
      title: true,
      notebookId: true,
      pointId: true,
      tags: true,
      pinned: true,
      favorite: true,
      version: true,
      createdAt: true,
      updatedAt: true,
      deletedAt: true,
      ...withPoint,
    },
  });
  const notes = rows.map(({ point, version, createdAt, updatedAt, deletedAt, ...n }) => ({
    ...n,
    pointTitle: point?.content ?? null,
    revision: version,
    preview: "",
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    deletedAt: deletedAt?.toISOString() ?? null,
  }));
  return {
    notebooks,
    notes,
    counts,
    page,
    total,
    tags: [...tagCounts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count),
  };
}

export async function noteAction(childId: string, updatedById: string, action: string, data: unknown) {
  return transaction(async (tx) => {
    async function checkBook(book: string | null) {
      if (book && !(await tx.oiNotebook.findFirst({ where: { id: book, childId } })))
        throw new UserError("笔记本不存在", 404);
    }
    async function create(
      value: z.infer<typeof content>,
      extra: { pinned?: boolean; favorite?: boolean; deletedAt?: Date | null } = {},
      source = "create",
    ) {
      const { body, ...fields } = value;
      const row = await tx.oiNote.create({
        data: {
          ...fields,
          childId,
          updatedById,
          id: randomUUID(),
          body: notePlainText(body),
          richBody: asJson(body),
          pinned: extra.pinned,
          favorite: extra.favorite,
          deletedAt: extra.deletedAt,
        },
        include: withPoint,
      });
      const note = asNote(row);
      await archive(tx, note, source);
      return note;
    }
    async function update(old: Note, version: number, changes: Prisma.OiNoteUncheckedUpdateManyInput, source: string) {
      if (old.revision !== version) throw conflict();
      const result = await tx.oiNote.updateMany({
        where: { id: old.id, childId, version },
        data: { ...changes, updatedById, version: { increment: 1 } },
      });
      if (!result.count) throw conflict();
      await archive(tx, old, "original");
      const next = await owned(tx, childId, old.id, true);
      await archive(tx, next, source);
      return next;
    }
    if (action === "create") {
      const value = content.parse({
        title: "无标题笔记",
        body: emptyNoteBody,
        tags: [],
        notebookId: null,
        ...(data as object),
      });
      await checkBook(value.notebookId);
      return create(value);
    }
    if (action === "save") {
      const p = changeKey.extend({ content, source: z.enum(["manual", "autosave"]).default("manual") }).parse(data);
      const old = await owned(tx, childId, p.id);
      const { body, ...fields } = p.content;
      await checkBook(fields.notebookId);
      return update(old, p.revision, { ...fields, body: notePlainText(body), richBody: asJson(body) }, p.source);
    }
    if (action === "restore-version") {
      const p = changeKey.extend({ version: revision }).parse(data);
      const old = await owned(tx, childId, p.id);
      const record = await tx.oiNoteVersion.findUnique({
        where: { noteId_version: { noteId: p.id, version: p.version } },
      });
      if (!record) throw new UserError("版本不存在", 404);
      const snapshot = record.snapshot as unknown as Note;
      return update(
        old,
        p.revision,
        { title: snapshot.title, body: snapshot.plainText, richBody: asJson(snapshot.body), tags: snapshot.tags },
        action,
      );
    }
    if (action === "duplicate") {
      const old = await owned(tx, childId, z.object({ id }).parse(data).id);
      const files = await tx.oiAsset.findMany({ where: { noteId: old.id } });
      let raw = JSON.stringify(old.body);
      const copies = files.map(({ noteId, id, ...asset }) => {
        const next = randomUUID();
        raw = raw.replaceAll("/api/oi-notes/assets/" + id, "/api/oi-notes/assets/" + next);
        return { ...asset, id: next };
      });
      const copy = await create(
        {
          tags: old.tags,
          notebookId: old.notebookId,
          title: old.title.slice(0, 495) + "（副本）",
          body: JSON.parse(raw),
        },
        {},
        "duplicate",
      );
      if (copies.length) await tx.oiAsset.createMany({ data: copies.map((a) => ({ ...a, noteId: copy.id })) });
      return copy;
    }
    if (action === "batch") {
      const p = z
        .object({
          items: z.array(changeKey).min(1).max(100),
          operation: z.enum(["move", "trash", "restore", "pin", "favorite"]),
          notebookId: notebookId.optional(),
          enabled: z.boolean().optional(),
        })
        .parse(data);
      const op = p.operation;
      if (op === "move") await checkBook(p.notebookId ?? null);
      for (const item of p.items.sort((a, b) => a.id.localeCompare(b.id))) {
        const old = await owned(tx, childId, item.id, true);
        if ((op === "restore") !== !!old.deletedAt) throw conflict();
        await update(
          old,
          item.revision,
          op === "move"
            ? { notebookId: p.notebookId ?? null }
            : op === "pin"
              ? { pinned: p.enabled ?? true }
              : op === "favorite"
                ? { favorite: p.enabled ?? true }
                : { deletedAt: op === "trash" ? new Date() : null },
          op,
        );
      }
      return { ok: true };
    }
    if (action === "purge") {
      const p = changeKey.extend({ confirmation: z.literal("永久删除") }).parse(data);
      if (
        !(await tx.oiNote.deleteMany({ where: { id: p.id, version: p.revision, childId, deletedAt: { not: null } } }))
          .count
      )
        throw conflict();
      return { ok: true };
    }
    if (action === "notebook.save") {
      const p = z
        .object({
          id: id.optional(),
          parentId: notebookId.default(null),
          title: z.string().trim().min(1).max(100),
          position: z.number().int().min(0).max(10000).default(0),
        })
        .parse(data);
      const books = await tx.oiNotebook.findMany({ where: { childId } });
      const parents = new Map(books.map((b) => [b.id, b.parentId]));
      for (let parent = p.parentId; parent; parent = parents.get(parent) ?? null) {
        if (!parents.has(parent)) throw new UserError("笔记本不存在", 404);
        if (parent === p.id) throw new UserError("不能移动到自身或子笔记本");
      }
      const { id: book, ...fields } = p;
      if (book) {
        await checkBook(book);
        await tx.oiNotebook.updateMany({ where: { id: book, childId }, data: fields });
        return { id: book };
      }
      return tx.oiNotebook.create({ data: { ...fields, childId, id: randomUUID() }, select: { id: true } });
    }
    if (action === "notebook.delete") {
      const book = z.object({ id }).parse(data).id;
      const result = await tx.oiNotebook.deleteMany({
        where: { id: book, childId, children: { none: {} }, notes: { none: {} } },
      });
      if (!result.count) throw new UserError("请先移走子笔记本和笔记（包括回收站中的笔记）");
      return { ok: true };
    }
    if (action === "import-backup") {
      const input = z
        .object({
          format: z.literal("personal-notes-1"),
          notebooks: z
            .array(
              z.object({
                id,
                parent_id: id.nullable(),
                title: z.string().trim().min(1).max(100),
                position: z.number().int().min(0).max(10000),
              }),
            )
            .max(300),
          notes: z
            .array(
              content
                .omit({ notebookId: true })
                .extend({
                  notebook_id: id.nullable(),
                  pinned: z.boolean(),
                  favorite: z.boolean(),
                  deleted_at: z.string().datetime({ offset: true }).nullable(),
                }),
            )
            .max(300),
        })
        .parse(data);
      const pending = new Map(input.notebooks.map((b) => [b.id, b]));
      if (pending.size !== input.notebooks.length) throw new UserError("笔记本重复");
      const ids = new Map<string, string>();
      while (pending.size) {
        const size = pending.size;
        for (const b of pending.values()) {
          if (b.parent_id && !ids.has(b.parent_id)) continue;
          const key = randomUUID();
          ids.set(b.id, key);
          pending.delete(b.id);
          await tx.oiNotebook.create({
            data: {
              id: key,
              childId,
              title: b.title,
              parentId: b.parent_id ? ids.get(b.parent_id) : null,
              position: b.position,
            },
          });
        }
        if (size === pending.size) throw new UserError("笔记本层级错误");
      }
      let firstId: string | null = null;
      for (const n of input.notes) {
        if (n.notebook_id && !ids.has(n.notebook_id)) throw new UserError("缺少所属笔记本");
        const note = await create(
          { title: n.title, body: n.body, tags: n.tags, notebookId: n.notebook_id ? ids.get(n.notebook_id)! : null },
          { pinned: n.pinned, favorite: n.favorite, deletedAt: n.deleted_at ? new Date(n.deleted_at) : null },
          "import",
        );
        if (!firstId && !note.deletedAt) firstId = note.id;
      }
      return { firstId, count: input.notes.length };
    }
    throw new UserError("不支持的笔记操作");
  });
}

export async function backup(childId: string) {
  const [books, rows] = await Promise.all([
    db.oiNotebook.findMany({ where: { childId } }),
    db.oiNote.findMany({ where: { childId }, include: withPoint }),
  ]);
  return {
    format: "personal-notes-1",
    exportedAt: new Date().toISOString(),
    notebooks: books.map((b) => ({ id: b.id, parent_id: b.parentId, title: b.title, position: b.position })),
    notes: rows.map((r) => ({
      title: r.title,
      body: asNote(r).body,
      notebook_id: r.notebookId,
      tags: r.tags,
      pinned: r.pinned,
      favorite: r.favorite,
      deleted_at: r.deletedAt?.toISOString() ?? null,
    })),
  };
}
