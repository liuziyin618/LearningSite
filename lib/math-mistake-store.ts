import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { UserError } from "@/lib/errors";
import { cleanMathQuestion, hasImageStatement, mathGradingSchema, maxPaperSize, maxPhotoLength, mistakeQuestionKey, outcomeSchema, questionSchema, similarity, variantQuestionKey, type MathQuestion, type Outcome } from "./math-mistake-content";
import { normalizeMathPhoto } from "./math-mistake-photo";
import type { MathMistakeData, MathMistakeDuplicate, MathMistakeSave, MathPaperRecord, MathSavedVariant, MistakeEvent } from "./math-mistake-types";
import { mathMistakePoints } from "./math-mistake-points";

const id = z.string().min(1).max(100);
const note = z.string().trim().max(2000);
const instant = z.iso.datetime();
const optionalPhoto = z.string().max(maxPhotoLength).nullable().optional();
const duplicateConfirmation = z.string().regex(/^[a-f0-9]{64}$/).optional();
const change = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"), id: z.uuid(), question: questionSchema, photo: optionalPhoto, duplicateConfirmation
  }),
  z.object({
    action: z.literal("edit"), id, updatedAt: instant, question: questionSchema, photo: optionalPhoto, duplicateConfirmation
  }),
  z.object({ action: z.literal("child.confirm"), id, updatedAt: instant, confirmed: z.boolean() }),
  z.object({ action: z.literal("mastery"), id, mastered: z.boolean() }),
  z.object({ action: z.literal("mastery.batch"), ids: z.array(id).min(1) }),
  z.object({ action: z.literal("wrong-count"), id, updatedAt: instant,
    count: z.number().int().min(0).max(100000), expectedCount: z.number().int().nonnegative() }),
  z.object({ action: z.literal("delete"), id, updatedAt: instant }),
  z.object({ action: z.literal("event"), id, eventId: z.uuid(), outcome: outcomeSchema, note, occurredAt: instant }),
  z.object({ action: z.literal("variant.save"), id: z.uuid(), mistakeId: id, updatedAt: instant.optional(), question: questionSchema }),
  z.object({ action: z.literal("variant.delete"), id: z.uuid(), mistakeId: id, updatedAt: instant }),
  z.object({
    action: z.literal("paper"), id: z.uuid(), title: z.string().trim().min(1).max(100),
    items: z.array(z.object({ mistakeId: id, variant: questionSchema.optional(), variantId: z.uuid().optional() })).min(1).max(maxPaperSize)
  }),
  z.object({
    action: z.literal("grade"), id, itemId: id, updatedAt: instant, testedAt: instant,
    outcome: outcomeSchema, analysis: mathGradingSchema.optional()
  }),
  z.object({
    action: z.literal("results"), id, updatedAt: instant, testedAt: instant.nullable(), note,
    items: z.array(z.object({ id, outcome: outcomeSchema.nullable(), note })).min(1).max(maxPaperSize)
  })
]);

function parseQuestion(value: Prisma.JsonValue, canManage: boolean): MathQuestion {
  const original = questionSchema.parse(value);
  const question = cleanMathQuestion(original);
  if (!question.statement) question.statement = original.statement;
  return canManage ? question : { ...question, answer: "", solution: "", errorNote: "" };
}

async function checkDuplicate(tx: Prisma.TransactionClient, childId: string, draft: MathQuestion,
  photo: Uint8Array | null, confirmed?: string, editing?: { id: string; imageId: string | null }) {
  const key = mistakeQuestionKey(draft.statement);
  const rows = await tx.mathMistake.findMany({
    where: { childId, id: { not: editing?.id ?? "" } },
    select: { id: true, question: true, imageId: true, createdAt: true },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }]
  });
  const matches: { candidate: MathMistakeDuplicate; score: number }[] = [];
  const needsDiagram = /(?:如图|见图|下图|图中|图示|所示)/.test(draft.statement);
  for (const row of rows) {
    const existing = parseQuestion(row.question, true);
    const sameText = mistakeQuestionKey(existing.statement) === key;
    const score = sameText ? 1 : similarity(draft.statement, existing);
    if (score < .82) continue;
    let exact = sameText && !needsDiagram && !row.imageId && !photo && !editing?.imageId;
    if (sameText && row.imageId) {
      exact = row.imageId === editing?.imageId;
      if (!exact && photo) {
        const image = await tx.mathMistakeImage.findUnique({ where: { id: row.imageId }, select: { jpeg: true } });
        exact = Boolean(image && Buffer.from(image.jpeg).equals(photo));
      }
    }
    matches.push({ candidate: { id: row.id, title: existing.title, statement: existing.statement, statementFormat: existing.statementFormat,
      imageId: row.imageId, createdAt: row.createdAt.toISOString(), exact }, score });
  }
  if (!matches.length) return null;
  const ranked = matches.sort((a, b) => Number(b.candidate.exact) - Number(a.candidate.exact) || b.score - a.score);
  const duplicates = ranked.slice(0, 3).map(match => match.candidate);
  if (duplicates.some(candidate => candidate.exact)) return { duplicates, confirmation: null } satisfies MathMistakeSave;
  const photoKey = photo ? createHash("sha256").update(photo).digest("hex") : editing?.imageId ?? null;
  const confirmation = createHash("sha256").update(JSON.stringify([
    childId, editing?.id, key, photoKey, ranked.map(({ candidate }) => [candidate.id, candidate.statement, candidate.imageId])
  ])).digest("hex");
  return confirmed === confirmation ? null : { duplicates, confirmation } satisfies MathMistakeSave;
}

const confirmationRequired = "这道题需要孩子先确认已掌握，才能抽查计分";

async function paperItemConfirmation(tx: Prisma.TransactionClient, childId: string, item: {
  mistakeId: string | null; childConfirmedAt: Date | null; outcome: string | null;
}, outcome: Outcome | null) {
  if (item.childConfirmedAt || !outcome || outcome === "skipped" || item.outcome === "correct" || item.outcome === "wrong") return item.childConfirmedAt;
  const mistake = item.mistakeId && await tx.mathMistake.findFirst({
    where: { id: item.mistakeId, childId }, select: { childConfirmedAt: true }
  });
  if (!mistake || !mistake.childConfirmedAt) throw new UserError(confirmationRequired, 409);
  return mistake.childConfirmedAt;
}

export async function getSavedMathVariants(childId: string, mistakeId: string): Promise<MathSavedVariant[]> {
  const mistake = await db.mathMistake.findFirst({
    where: { id: mistakeId, childId },
    select: { variants: { orderBy: [{ createdAt: "desc" }, { id: "asc" }] } }
  });
  if (!mistake) throw new UserError("找不到这道错题", 404);
  return mistake.variants.map(variant => ({
    id: variant.id, question: parseQuestion(variant.question, true), updatedAt: variant.updatedAt.toISOString()
  }));
}

function scoreTitle(question: MathQuestion) {
  return question.title || question.topic || "数学题";
}

async function recordPaperScore(tx: Prisma.TransactionClient, childId: string, item: {
  id: string; mistakeId: string | null; variant: boolean; question: Prisma.JsonValue; position: number;
}, createdAt: Date, outcome: Outcome | null, occurredAt: Date | null) {
  const id = `paper:${item.id}`;
  await tx.mathMistakeScoreAttempt.upsert({
    where: { id }, update: { outcome, occurredAt },
    create: {
      id, childId, outcome, occurredAt, createdAt, position: item.position,
      sourceKey: item.mistakeId ?? id, title: scoreTitle(parseQuestion(item.question, true)), kind: item.variant ? "variant" : "original"
    }
  });
}

const paperInclude = { items: { orderBy: { position: "asc" as const }, include: { review: true } } };
type Paper = Prisma.MathMistakePaperGetPayload<{ include: typeof paperInclude }>;

function publicPaper(paper: Paper, canManage: boolean): MathPaperRecord {
  return {
    id: paper.id, title: paper.title, note: paper.note, createdAt: paper.createdAt.toISOString(),
    updatedAt: paper.updatedAt.toISOString(), testedAt: paper.testedAt?.toISOString() ?? null,
    items: paper.items.map(item => ({
      id: item.id, mistakeId: item.mistakeId, imageId: item.imageId, variant: item.variant,
      question: parseQuestion(item.question, canManage), outcome: item.outcome as Outcome | null, note: item.note,
      review: canManage && item.review ? {
        analysis: mathGradingSchema.parse(item.review.analysis), reviewedAt: item.review.reviewedAt.toISOString()
      } : null
    }))
  };
}

export async function getMathPaper(childId: string, paperId: string, canManage: boolean) {
  const paper = await db.mathMistakePaper.findFirst({ where: { id: paperId, childId }, include: paperInclude });
  return paper ? publicPaper(paper, canManage) : null;
}

export async function getMathMistakeForPrint(childId: string, mistakeId: string, canManage: boolean) {
  const record = await db.mathMistake.findFirst({ where: { id: mistakeId, childId }, select: { id: true, imageId: true, question: true } });
  return record ? { ...record, question: parseQuestion(record.question, canManage) } : null;
}

export async function listMathMistakes(childId: string, canManage: boolean): Promise<MathMistakeData> {
  const [mistakes, papers, attempts] = await db.$transaction([
    db.mathMistake.findMany({
      where: { childId }, include: { events: { orderBy: { occurredAt: "desc" } } },
      orderBy: { createdAt: "desc" }
    }),
    db.mathMistakePaper.findMany({ where: { childId }, include: paperInclude, orderBy: { createdAt: "desc" } }),
    db.mathMistakeScoreAttempt.findMany({
      where: { childId, outcome: { not: null }, occurredAt: { not: null } },
      orderBy: [{ occurredAt: "asc" }, { createdAt: "asc" }, { position: "asc" }, { id: "asc" }]
    })
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  const paperEvents = new Map<string, MistakeEvent[]>();
  for (const paper of papers) {
    if (!paper.testedAt) continue;
    for (const item of paper.items) {
      if (!item.outcome || !item.mistakeId) continue;
      const entries = paperEvents.get(item.mistakeId) ?? [];
      entries.push({
        id: item.id, occurredAt: paper.testedAt.toISOString(), outcome: item.outcome as Outcome,
        note: item.note, paperId: paper.id, paperTitle: paper.title, variant: item.variant
      });
      paperEvents.set(item.mistakeId, entries);
    }
  }
  return {
    mistakes: mistakes.map(record => ({
      id: record.id, question: parseQuestion(record.question, canManage), imageId: record.imageId,
      createdAt: record.createdAt.toISOString(), updatedAt: record.updatedAt.toISOString(), masteredAt: record.masteredAt?.toISOString() ?? null,
      childConfirmedAt: record.childConfirmedAt?.toISOString() ?? null,
      wrongCountAdjustment: record.wrongCountAdjustment,
      events: [
        ...record.events.map(event => ({ id: event.id, note: event.note, occurredAt: event.occurredAt.toISOString(), outcome: event.outcome as Outcome })),
        ...(paperEvents.get(record.id) ?? [])
      ].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    })),
    papers: papers.map(paper => publicPaper(paper, canManage)),
    points: mathMistakePoints(attempts)
  };
}

export async function changeMathMistakes(childId: string, actor: { id: string; role: string }, body: unknown) {
  const parsed = change.safeParse(body);
  if (!parsed.success) throw new UserError(parsed.error.issues[0]?.message === "请填写题目" ? "请填写题目" : "请检查填写的内容和日期");
  const input = parsed.data;
  const actorId = actor.id;
  if ((input.action === "mastery" || input.action === "mastery.batch") && actor.role !== "parent") {
    throw new UserError("只有家长可以移动错题的掌握状态", 403);
  }
  if (input.action === "child.confirm") {
    if (actor.role !== "child" || actorId !== childId) throw new UserError("必须由孩子本人确认掌握", 403);
  } else if (actor.role === "child") {
    throw new UserError("请使用家长账号管理错题", 403);
  }
  const question = (input.action === "create" || input.action === "edit") ? cleanMathQuestion(input.question) : null;
  if (question && !question.statement) throw new UserError("请填写题目内容");
  const photo = (input.action === "create" || input.action === "edit") && input.photo
    ? await normalizeMathPhoto(input.photo) : null;
  try {
    return await db.$transaction(async tx => {
      if (input.action === "mastery.batch") {
        const ids = [...new Set(input.ids)];
        const masteredAt = new Date();
        let count = 0;
        for (let offset = 0; offset < ids.length; offset += 1000) {
          const moved = await tx.mathMistake.updateMany({
            where: { childId, id: { in: ids.slice(offset, offset + 1000) }, masteredAt: null },
            data: { masteredAt }
          });
          count += moved.count;
        }
        return { count };
      }
      if (input.action === "variant.save" || input.action === "variant.delete") {
        const original = await tx.mathMistake.findFirst({ where: { id: input.mistakeId, childId }, select: { id: true, question: true } });
        if (!original) throw new UserError("找不到这道错题", 404);
        const saved = await tx.mathMistakeVariant.findFirst({ where: { id: input.id, mistakeId: original.id } });
        if (input.updatedAt && saved?.updatedAt.toISOString() !== input.updatedAt) throw new UserError("相似题已变化，请重新打开后修改", 409);
        if (input.action === "variant.delete") {
          await tx.mathMistakeVariant.delete({ where: { id: input.id } });
          return { id: input.id };
        }
        const draft = cleanMathQuestion(input.question);
        const key = variantQuestionKey(draft.statement);
        if (!key) throw new UserError("请填写题目内容");
        if (key === variantQuestionKey(parseQuestion(original.question, true).statement)) throw new UserError("相似题的题面与原题重复");
        const fingerprint = createHash("sha256").update(key).digest("hex");
        const duplicate = await tx.mathMistakeVariant.findUnique({ where: { mistakeId_fingerprint: { mistakeId: original.id, fingerprint } } });
        if (duplicate && duplicate.id !== input.id) throw new UserError("这道相似题已经保留");
        const result = input.updatedAt
          ? await tx.mathMistakeVariant.update({ where: { id: input.id }, data: { question: draft, fingerprint } })
          : saved ?? await tx.mathMistakeVariant.create({ data: { id: input.id, mistakeId: original.id, question: draft, fingerprint } });
        return { id: result.id, question: parseQuestion(result.question, true), updatedAt: result.updatedAt.toISOString() };
      }

      if (input.action === "paper") {
        const prior = await tx.mathMistakePaper.findFirst({ where: { id: input.id, childId }, select: { id: true } });
        if (prior) return prior;
        const snapshots = await tx.mathMistake.findMany({
          where: { childId, id: { in: input.items.map(item => item.mistakeId) } },
          select: { id: true, imageId: true, question: true, childConfirmedAt: true }
        });
        const byId = new Map(snapshots.map(snapshot => [snapshot.id, snapshot]));
        const variantIds = input.items.flatMap(item => item.variantId ? [item.variantId] : []);
        const saved = variantIds.length ? await tx.mathMistakeVariant.findMany({
          where: { id: { in: variantIds }, mistake: { childId } }
        }) : [];
        const savedById = new Map(saved.map(item => [item.id, item]));
        const seen = new Set<string>();
        const items = input.items.map(({ mistakeId, variant, variantId }, position) => {
          const original = byId.get(mistakeId);
          if (!original) throw new UserError("有选中的错题已删除，请重新选择", 409);
          if (!original.childConfirmedAt) throw new UserError("有题目还没有孩子的掌握确认，请重新选择", 409);
          const originalQuestion = parseQuestion(original.question, true);
          const stored = variantId ? savedById.get(variantId) : undefined;
          if (variantId && stored?.mistakeId !== mistakeId) throw new UserError("选中的相似题已删除，请重新选择", 409);
          const candidate = stored ? parseQuestion(stored.question, true) : variant && cleanMathQuestion(variant);
          const key = candidate ? variantQuestionKey(candidate.statement) : "";
          if (candidate && (!key || key === variantQuestionKey(originalQuestion.statement))) throw new UserError("相似题题面为空或与原题重复");
          const selectionKey = `${mistakeId}:${key}`;
          if (seen.has(selectionKey)) throw new UserError("试卷里有重复题目");
          seen.add(selectionKey);
          return { mistakeId, position, variant: Boolean(candidate), imageId: candidate ? null : original.imageId,
            question: candidate ?? originalQuestion, childConfirmedAt: original.childConfirmedAt };
        });
        const paper = await tx.mathMistakePaper.create({
          data: { id: input.id, childId, title: input.title, createdById: actorId, items: { create: items } },
          select: { id: true, createdAt: true, items: { select: { id: true, position: true } } }
        });
        await tx.mathMistakeScoreAttempt.createMany({ data: paper.items.map(item => ({
          id: `paper:${item.id}`, childId, sourceKey: items[item.position].mistakeId, title: scoreTitle(items[item.position].question),
          kind: items[item.position].variant ? "variant" : "original", position: item.position, createdAt: paper.createdAt
        })) });
        return { id: paper.id };
      }

      if (input.action === "grade") {
        const item = await tx.mathMistakePaperItem.findFirst({
          where: { id: input.itemId, paperId: input.id, paper: { childId } },
          include: { paper: { select: { testedAt: true, createdAt: true } } }
        });
        if (!item) throw new UserError("找不到这道试卷题目", 404);
        const childConfirmedAt = await paperItemConfirmation(tx, childId, item, input.outcome);
        const testedAt = item.paper.testedAt ?? new Date(input.testedAt);
        if (testedAt.getTime() > Date.now()) throw new UserError("测试时间不能晚于现在");
        const changed = await tx.mathMistakePaper.updateMany({
          where: { id: input.id, childId, updatedAt: new Date(input.updatedAt) }, data: { testedAt }
        });
        if (!changed.count) throw new UserError("试卷结果已更新，请刷新试卷再判卷", 409);
        await tx.mathMistakePaperItem.update({
          where: { id: item.id },
          data: {
            outcome: input.outcome,
            childConfirmedAt,
            ...(input.analysis ? { review: { upsert: {
              create: { analysis: input.analysis, reviewedById: actorId },
              update: { analysis: input.analysis, reviewedById: actorId }
            } } } : {})
          }
        });
        await recordPaperScore(tx, childId, item, item.paper.createdAt, input.outcome, testedAt);
        return { id: input.id };
      }

      if (input.action === "results") {
        const paper = await tx.mathMistakePaper.findFirst({ where: { id: input.id, childId }, include: paperInclude });
        if (!paper) throw new UserError("找不到这张试卷", 404);
        const results = new Map(input.items.map(item => [item.id, item]));
        if (results.size !== input.items.length || results.size !== paper.items.length || paper.items.some(item => !results.has(item.id))) {
          throw new UserError("试卷题目已变化，请刷新");
        }
        if (input.items.some(item => item.outcome) && !input.testedAt) throw new UserError("请填写测试时间");
        const testedAt = input.testedAt ? new Date(input.testedAt) : null;
        if (testedAt && testedAt.getTime() > Date.now()) throw new UserError("测试时间不能晚于现在");
        const changed = await tx.mathMistakePaper.updateMany({
          where: { id: paper.id, updatedAt: new Date(input.updatedAt) }, data: { testedAt, note: input.note }
        });
        if (!changed.count) throw new UserError("试卷已更新，请重新打开后修改", 409);
        for (const item of paper.items) {
          const { outcome, note: itemNote } = results.get(item.id)!;
          const childConfirmedAt = await paperItemConfirmation(tx, childId, item, outcome);
          await tx.mathMistakePaperItem.update({ where: { id: item.id }, data: { outcome, note: itemNote, childConfirmedAt } });
          await recordPaperScore(tx, childId, item, paper.createdAt, outcome, testedAt);
        }
        return { id: paper.id };
      }

      if (input.action === "create") {
        if (hasImageStatement(question!) && !photo) throw new UserError("请上传完整的题面图片");
        const prior = await tx.mathMistake.findFirst({ where: { id: input.id, childId }, select: { id: true } });
        if (prior) return prior;
        const duplicate = await checkDuplicate(tx, childId, question!, photo, input.duplicateConfirmation);
        if (duplicate) return duplicate;
        const image = photo ? await tx.mathMistakeImage.create({ data: { childId, jpeg: photo }, select: { id: true } }) : null;
        return tx.mathMistake.create({
          data: { id: input.id, childId, createdById: actorId, question: question ?? input.question, imageId: image?.id }, select: { id: true }
        });
      }

      const mistake = await tx.mathMistake.findFirst({
        where: { id: input.id, childId }, select: { id: true, imageId: true, updatedAt: true, masteredAt: true, question: true, childConfirmedAt: true }
      });
      if (!mistake) throw new UserError("找不到这道错题", 404);
      if (input.action === "event") {
        if (new Date(input.occurredAt).getTime() > Date.now()) throw new UserError("记录时间不能晚于现在");
        const event = await tx.mathMistakeEvent.findUnique({ where: { id: input.eventId } });
        if (event && event.mistakeId !== mistake.id) throw new UserError("记录编号已使用", 409);
        if (!event) {
          if (!mistake.childConfirmedAt) throw new UserError(confirmationRequired, 409);
          const occurrence = await tx.mathMistakeEvent.create({ data: {
            id: input.eventId, mistakeId: mistake.id, outcome: input.outcome,
            occurredAt: new Date(input.occurredAt), note: input.note, createdById: actorId
          } });
          await tx.mathMistakeScoreAttempt.create({ data: {
            id: `event:${occurrence.id}`, childId, sourceKey: mistake.id, title: scoreTitle(parseQuestion(mistake.question, true)),
            kind: "practice", outcome: occurrence.outcome, occurredAt: occurrence.occurredAt, createdAt: occurrence.createdAt
          } });
        }
      } else if (input.action === "mastery") {
        if (input.mastered !== Boolean(mistake.masteredAt)) {
          await tx.mathMistake.update({ where: { id: mistake.id }, data: { masteredAt: input.mastered ? new Date() : null } });
        }
      } else if (input.action === "wrong-count") {
        const counts = await tx.mathMistake.findUniqueOrThrow({
          where: { id: mistake.id },
          select: { wrongCountAdjustment: true, _count: { select: {
            events: { where: { outcome: "wrong" } },
            paperItems: { where: { outcome: "wrong", variant: false, paper: { testedAt: { not: null } } } }
          } } }
        });
        const recorded = 1 + counts._count.events + counts._count.paperItems;
        if (input.updatedAt !== mistake.updatedAt.toISOString() ||
            input.expectedCount !== Math.max(0, recorded + counts.wrongCountAdjustment)) {
          throw new UserError("错误次数已更新，请刷新后再修改", 409);
        }
        const adjustment = input.count - recorded;
        if (adjustment !== counts.wrongCountAdjustment) {
          await tx.mathMistake.update({ where: { id: mistake.id }, data: { wrongCountAdjustment: adjustment } });
        }
      } else if (input.action === "child.confirm") {
        if (input.updatedAt !== mistake.updatedAt.toISOString()) throw new UserError("这道题已更新，请重新打开题目再确认", 409);
        if (input.confirmed !== Boolean(mistake.childConfirmedAt)) {
          await tx.mathMistake.update({ where: { id: mistake.id }, data: { childConfirmedAt: input.confirmed ? new Date() : null } });
        }
      } else {
        if (input.updatedAt !== mistake.updatedAt.toISOString()) throw new UserError("这道题已更新，请重新打开后修改", 409);
        if (input.action === "delete") {
          await tx.mathMistake.delete({ where: { id: mistake.id } });
        } else {
          const retainedImage = input.photo === undefined ? mistake.imageId : null;
          if (hasImageStatement(question!) && !retainedImage && !photo) throw new UserError("请保留完整的题面图片，或录入完整的文字题面");
          const changedQuestion = input.photo !== undefined && Boolean(mistake.imageId || photo)
            || hasImageStatement(parseQuestion(mistake.question, true)) !== hasImageStatement(question!)
            || mistakeQuestionKey(parseQuestion(mistake.question, true).statement) !== mistakeQuestionKey(question!.statement);
          if (changedQuestion) {
            const duplicate = await checkDuplicate(tx, childId, question!, photo, input.duplicateConfirmation, { id: mistake.id, imageId: retainedImage });
            if (duplicate) return duplicate;
          }
          const image = photo ? await tx.mathMistakeImage.create({ data: { childId, jpeg: photo }, select: { id: true } }) : null;
          await tx.mathMistake.update({ where: { id: mistake.id }, data: {
            question: question ?? input.question, imageId: retainedImage ?? image?.id ?? null,
            ...(changedQuestion ? { childConfirmedAt: null } : {})
          } });
        }
        if (mistake.imageId && (input.action === "delete" || input.photo !== undefined)) {
          await tx.mathMistakeImage.deleteMany({ where: { id: mistake.imageId, mistakes: { none: {} }, paperItems: { none: {} } } });
        }
      }
      return { id: mistake.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2003", "P2025", "P2034"].includes(error.code)) {
      throw new UserError("资料刚刚发生变化，请刷新或重试", 409);
    }
    throw error;
  }
}
