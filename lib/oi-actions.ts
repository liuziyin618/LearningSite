import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import type { Tx } from "./db";
import { UserError } from "./errors";

const id = z.string().min(1).max(100);
const pointInput = z.object({ pointId: id });
const noteInput = z.object({ id, version: z.number().int().nonnegative() });
const changed = () => new UserError("内容已在其他页面修改，请刷新后重试", 409);

export function visibleOiPoints(childId: string) {
  return { OR: [{ ownerChildId: null }, { ownerChildId: childId }] };
}

export async function oiAction(tx: Tx, childId: string, updatedById: string, action: string, input: unknown) {
  // A parent may have switched learners in another tab while writing a note.
  const { expectedChildId, ...data } = z.object({ expectedChildId: id.optional() }).passthrough().parse(input);
  if (expectedChildId && expectedChildId !== childId) throw new UserError("当前学习账号已切换，请先切回原账号", 409);
  const visible = visibleOiPoints(childId);
  async function pointFor(pointId: string) {
    const point = await tx.oiKnowledgePoint.findFirst({ where: { id: pointId, ...visible } });
    if (!point) throw new UserError("这个 OI 知识点不存在", 404);
    return point;
  }
  if (action === "oi.note.open") {
    const { pointId } = pointInput.strict().parse(data);
    const point = await pointFor(pointId);
    const note = await tx.oiNote.upsert({
      where: { childId_pointId: { childId, pointId } },
      create: { id: randomUUID(), childId, updatedById, pointId, title: point.content.slice(0, 500), body: "" },
      update: {},
      select: { id: true, deletedAt: true },
    });
    return note;
  }
  // Old tabs may still submit plain text. Never overwrite a rich document from one.
  if (action === "oi.note.read") {
    const p = z.object({ id }).strict().parse(data);
    const note = await tx.oiNote.findFirst({ where: { childId, id: p.id, deletedAt: null } });
    if (!note) throw new UserError("笔记已删除或不可见", 404);
    return note;
  }
  if (action === "oi.note.delete") {
    const p = noteInput.strict().parse(data);
    const result = await tx.oiNote.updateMany({
      where: { childId, ...p, deletedAt: null, richBody: { equals: Prisma.DbNull } },
      data: { deletedAt: new Date(), version: { increment: 1 }, updatedById },
    });
    if (!result.count) throw changed();
    return { message: "笔记已删除" };
  }
  if (action === "oi.note.save") {
    const p = noteInput
      .extend({
        pointId: id.nullable(),
        title: z.string().trim().min(1).max(500),
        body: z
          .string()
          .max(60000)
          .refine((value) => value.trim().length > 0, "请输入笔记内容"),
      })
      .strict()
      .parse(data);
    if (p.pointId) await pointFor(p.pointId);
    const { version, ...fields } = p;
    if (!version) {
      await tx.oiNote.create({ data: { ...fields, childId, updatedById } });
    } else {
      const result = await tx.oiNote.updateMany({
        where: { childId, id: p.id, pointId: p.pointId, version, deletedAt: null, richBody: { equals: Prisma.DbNull } },
        data: { title: p.title, body: p.body, updatedById, version: { increment: 1 } },
      });
      if (!result.count) throw changed();
    }
    return { message: "笔记已保存" };
  }

  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"oi-queue:" + childId}))`;
  async function nextPosition() {
    const { _max } = await tx.oiProgress.aggregate({ where: { childId }, _max: { queuePosition: true } });
    return (_max.queuePosition ?? 0) + 1;
  }
  if (action === "oi.create") {
    const p = z
      .object({ content: z.string().trim().min(1).max(300), id: z.string().regex(/^[0-9a-f]{32}$/) })
      .strict()
      .parse(data);
    if (
      await tx.oiKnowledgePoint.findFirst({
        where: { ...visible, content: { equals: p.content, mode: "insensitive" } },
      })
    ) {
      throw new UserError("已有同名知识点，请搜索后加入队列", 409);
    }
    await tx.oiKnowledgePoint.create({
      data: {
        id: p.id,
        ownerChildId: childId,
        content: p.content,
        stageCode: "custom",
        stageName: "自定义",
        topicTitle: "补充知识点",
        topicNumber: 0,
        sourceRow: 0,
        position: 1000000,
        progress: { create: { childId, updatedById, queuePosition: await nextPosition() } },
      },
    });
    return { message: "已添加到待学习" };
  }
  if (action === "oi.swap") {
    const pair = z.object({ pointId: id, queuePosition: z.number().int().positive() }).strict();
    const { first, second } = z.object({ first: pair, second: pair }).strict().parse(data);
    for (const [from, to] of [
      [first, second],
      [second, first],
    ]) {
      const result = await tx.oiProgress.updateMany({
        where: { childId, completed: false, ...from },
        data: { queuePosition: to.queuePosition, updatedById },
      });
      if (!result.count) throw changed();
    }
    return {};
  }
  if (action !== "oi.progress" && action !== "oi.queue") throw new UserError("未知操作");
  const p =
    action === "oi.progress"
      ? pointInput.extend({ completed: z.boolean() }).strict().parse(data)
      : pointInput.extend({ queued: z.boolean() }).strict().parse(data);
  await pointFor(p.pointId);
  const key = { childId, pointId: p.pointId };
  const previous = await tx.oiProgress.findUnique({ where: { childId_pointId: key } });
  if ("queued" in p && previous?.completed) throw changed();
  const completed = "completed" in p && p.completed;
  const queued = "queued" in p ? p.queued : !completed;
  if ("completed" in p && previous?.completed === completed) return { message: "学习进度已保存" };
  if ("queued" in p && (previous?.queuePosition != null) === queued) return {};
  const state = {
    completed,
    completedAt: completed ? new Date() : null,
    queuePosition: queued ? await nextPosition() : null,
    imported: false,
    updatedById,
  };
  await tx.oiProgress.upsert({
    where: { childId_pointId: key },
    create: { ...key, ...state },
    update: state,
  });
  return { message: completed ? "已标记为已学习" : queued ? "已加入待学习" : "已移回尚未学习" };
}
