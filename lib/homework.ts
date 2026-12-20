import { Prisma, type HomeworkTask, type HomeworkSettings } from "@prisma/client";
import { z } from "zod";
import { db, transaction, type Tx } from "./db";
import { UserError } from "./errors";
import { addDays, dateKey, weekKey } from "./time";
import { HOMEWORK_KINDS, WORD_STUDY_KIND, homeworkTemplateKey, HOMEWORK_RULE, HOMEWORK_PENALTY_RULE, homeworkReward, makeHomeworkPlan, homeworkDeadline, type PlanBlock } from "./homework-policy";
import type { Actor } from "./service";

const id = z.string().min(1).max(100);
const text = z.string().trim().min(1).max(150);
const reason = z.string().trim().min(1, "请填写原因").max(1000);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => !Number.isNaN(new Date(`${v}T00:00:00+08:00`).getTime()) && dateKey(new Date(`${v}T00:00:00+08:00`)) === v, "日期无效");
const minute = z.number().int().min(0).max(1439);
const duration = z.number().int().min(10).max(600);
const money = z.number().min(0).max(120).multipleOf(.5);
const period = z.enum(["daily", "weekly", "monthly", "long"]);
const iso = z.string().datetime({ offset: true });
const options = z.object({ arrivalMinute: minute, dinnerStartMinute: minute, dinnerEndMinute: minute, endMinute: z.number().int().min(10).max(1440), focusMinutes: duration.max(120), restMinutes: duration.max(60) }).strict().refine(p => p.dinnerStartMinute < p.dinnerEndMinute && p.arrivalMinute < p.endMinute && p.dinnerEndMinute <= p.endMinute, "请检查到家、晚饭和结束时间的先后顺序");
const taskFields = z.object({
  id: id.optional(), title: text, subject: text.max(30), kind: text.max(60), period,
  requirements: z.string().trim().max(4000).default(""), estimatedMinutes: duration.optional(), pages: z.number().positive().max(30).optional(),
  plannedDate: date, deadline: iso, fixedDeadline: z.boolean().default(false), allowEarly: z.boolean().default(false),
  rewardMinutes: money.optional(), penaltyMinutes: money.optional(), rewardEligible: z.boolean().default(true),
  parentTaskId: id.nullable().optional(), linkedWordTaskId: id.nullable().optional()
}).strict();
const dayItems = z.array(z.object({ id, title: text, subject: text.max(30), kind: text.max(60), requirements: z.string().trim().max(4000), estimatedMinutes: duration, startMinute: minute.nullable().optional() }).strict()).min(1).max(50).refine(items => new Set(items.map(i => i.id)).size === items.length, "同一个作业不能重复").refine(items => items.filter(i => i.kind === WORD_STUDY_KIND).length === 1, "整日模板必须包含一项英语单词卡片学习");
function validateDayItems(items: z.infer<typeof dayItems>, settings: HomeworkSettings, opt: z.infer<typeof options>) {
  for (const item of items) if (!settings.subjects.includes(item.subject) || !settings.kinds.includes(item.kind) || item.kind === WORD_STUDY_KIND && item.subject !== "英语") throw new UserError("请检查作业的科目和类型；单词任务必须属于英语");
  const plan = makeHomeworkPlan(items, opt);
  if (plan.conflicts.length) throw new UserError(plan.conflicts[0]);
  if (plan.overflowMinutes) throw new UserError(`当前安排超出可用时间 ${plan.overflowMinutes} 分钟`);
  return plan;
}
const attachmentSelect = { id: true, name: true, mime: true, uploadedById: true, createdAt: true } as const;
function parent(actor: Actor) { if (actor.role === "child") throw new UserError("需要家长或管理员权限", 403); }
export async function homeworkAccess(tx: Tx, actor: Actor, taskId: string) {
  const task = await tx.homeworkTask.findUnique({ where: { id: taskId } });
  if (!task) throw new UserError("作业任务不存在", 404);
  const learner = await tx.user.findUnique({ where: { id: task.childId } });
  if (!learner || (actor.role === "child" ? task.childId !== actor.id : actor.role === "parent" && learner.parentId !== actor.id)) throw new UserError("只能操作自己家庭的作业", 403);
  return task;
}
async function ensureSettings(tx: Tx, childId: string) {
  const learner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
  const settings = await tx.homeworkSettings.upsert({ where: { childId }, create: { childId, pausedAt: learner.learningPausedAt, kinds: [...HOMEWORK_KINDS, WORD_STUDY_KIND] }, update: {} });
  if (!settings.kinds.includes(WORD_STUDY_KIND)) return tx.homeworkSettings.update({ where: { childId }, data: { kinds: [...settings.kinds, WORD_STUDY_KIND] } });
  return settings;
}
async function audit(tx: Tx, actor: Actor, childId: string, action: string, detail: unknown, taskId?: string) {
  await tx.homeworkAudit.create({ data: { childId, actorId: actor.id, action, taskId, detail: JSON.parse(JSON.stringify(detail)) } });
}
function accumulated(task: HomeworkTask, now: Date) { return task.elapsedSeconds + (task.runStartedAt ? Math.max(0, Math.floor((now.getTime() - task.runStartedAt.getTime()) / 1000)) : 0); }
function isLate(task: HomeworkTask, now: Date) { return !task.deadlineSuspended && task.deadline < (task.submittedAt ?? now); }
function actionable(task: HomeworkTask) { return !["pending", "completed", "cancelled"].includes(task.status); }
async function homeworkLedger(tx: Tx, actorId: string, task: HomeworkTask, seconds: number, key: string, why: string, submissionId?: string) {
  return tx.ledgerEntry.createMany({ skipDuplicates: true, data: {
    childId: task.childId, deltaSeconds: seconds, ruleCode: seconds < 0 ? HOMEWORK_PENALTY_RULE : HOMEWORK_RULE,
    ruleName: seconds < 0 ? "作业逾期扣减" : "完成作业", type: seconds < 0 ? "homework_penalty" : "reward", reason: why,
    rawInput: { homeworkTaskId: task.id, title: task.title, subject: task.subject, estimatedMinutes: task.estimatedMinutes, elapsedSeconds: task.elapsedSeconds, deadline: task.deadline.toISOString(), submittedAt: task.submittedAt?.toISOString() ?? null },
    actorId, registeredById: task.childId, sourceKey: key, submissionId
  } });
}
async function chargePenalty(tx: Tx, actor: Actor, task: HomeworkTask, why: string, now: Date) {
  if (!task.rewardEligible || task.linkedWordTaskId || task.status === "cancelled" || !isLate(task, now)) throw new UserError("该任务不需要逾期扣减");
  if (task.penaltyStatus === "exempt") throw new UserError("该任务已经豁免");
  if (task.penaltyStatus === "charged") return { message: "该任务已经扣减，不会重复扣减" };
  if (task.penaltySeconds > 0) await homeworkLedger(tx, actor.id, task, -task.penaltySeconds, `homework-penalty:${task.id}`, why);
  await tx.homeworkTask.update({ where: { id: task.id }, data: { penaltyStatus: "charged" } });
  await audit(tx, actor, task.childId, "penalty", { reason: why, seconds: task.penaltySeconds }, task.id);
  return { message: "逾期处理已记录，每项只扣减一次" };
}
export async function syncHomeworkPenalties(tx: Tx, childId: string, now = new Date()) {
  const settings = await ensureSettings(tx, childId);
  if (!settings.autoPenalty || settings.pausedAt || settings.needsReplan) return;
  const learner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
  if (learner.learningPausedAt) return;
  const owner = learner.parentId ?? (await tx.user.findFirstOrThrow({ where: { role: "admin" } })).id;
  const tasks = await tx.homeworkTask.findMany({ where: { childId, deadline: { lt: now }, deadlineSuspended: false, penaltyStatus: "none", rewardEligible: true, linkedWordTaskId: null, status: { notIn: ["cancelled", "completed"] } } });
  for (const task of tasks) if (isLate(task, now)) await chargePenalty(tx, { id: owner, name: "系统", role: "admin" }, task, "系统按家长开启的自动扣减规则结算", now);
}
export async function processHomeworkPenalties(now = new Date()) {
  const settings = await db.homeworkSettings.findMany({ where: { autoPenalty: true, pausedAt: null } });
  for (const setting of settings) await transaction(tx => syncHomeworkPenalties(tx, setting.childId, now));
}
export async function pauseHomework(tx: Tx, actor: Actor, childId: string, paused: boolean, now = new Date()) {
  const settings = await ensureSettings(tx, childId);
  if (Boolean(settings.pausedAt) === paused) return;
  const tasks = await tx.homeworkTask.findMany({ where: { childId, status: { notIn: ["completed", "cancelled", "pending"] } } });
  if (paused) for (const task of tasks) await tx.homeworkTask.update({ where: { id: task.id }, data: { deadlineSuspended: true, ...(task.status === "running" ? { status: "paused", runStartedAt: null, elapsedSeconds: accumulated(task, now) } : {}) } });
  await tx.homeworkSettings.update({ where: { childId }, data: { pausedAt: paused ? now : null, needsReplan: !paused } });
  await audit(tx, actor, childId, paused ? "pause" : "resume", { requiresReplan: !paused });
}

export async function homeworkAction(tx: Tx, actor: Actor, childId: string, action: string, data: unknown, now = new Date(), startWord?: (tx: Tx, actor: Actor, task: HomeworkTask) => Promise<{ id: string; replay: boolean }>): Promise<unknown> {
  const settings = await ensureSettings(tx, childId);
  if (action === "homework.day-template-save") {
    parent(actor);
    const p = z.object({ id: id.optional(), title: text, weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7), options, items: dayItems }).strict().parse(data);
    if (p.id && (await tx.homeworkDayTemplate.findUnique({ where: { id: p.id } }))?.childId !== childId) throw new UserError("模板不属于当前孩子", 403);
    validateDayItems(p.items, settings, p.options);
    const { id: templateId, ...fields } = p;
    const saved = templateId ? await tx.homeworkDayTemplate.update({ where: { id: templateId }, data: { ...fields, active: true } }) : await tx.homeworkDayTemplate.create({ data: { ...fields, childId } });
    await audit(tx, actor, childId, "day-template-save", { id: saved.id, ...fields });
    return { id: saved.id, message: "整日模板已保存，已有作业和时间表保持原安排" };
  }
  if (action === "homework.day-template-remove") {
    parent(actor); const p = z.object({ id }).strict().parse(data);
    if ((await tx.homeworkDayTemplate.findUnique({ where: { id: p.id } }))?.childId !== childId) throw new UserError("模板不属于当前孩子", 403);
    await tx.homeworkDayTemplate.update({ where: { id: p.id }, data: { active: false } });
    await audit(tx, actor, childId, "day-template-remove", p);
    return { message: "整日模板已删除，历史作业保留" };
  }
  if (action === "homework.day-template-generate") {
    parent(actor);
    const p = z.object({ id, date, options, items: dayItems }).strict().parse(data);
    if (settings.pausedAt) throw new UserError("请先恢复作业安排");
    const template = await tx.homeworkDayTemplate.findUnique({ where: { id: p.id } });
    if (!template || template.childId !== childId || !template.active) throw new UserError("模板不属于当前孩子或已删除", 403);
    validateDayItems(p.items, settings, p.options);
    const prefix = `day-template:${template.id}:${p.date}:`;
    const existing = await tx.homeworkTask.findMany({ where: { childId, templateKey: { startsWith: prefix } } });
    if (existing.length) return { existing: true, ids: existing.map(t => t.id), message: "该日期已从此模板生成，请通过安排时间表调整已有任务，不会重复派发" };
    const wordExisting = await tx.homeworkTask.findFirst({ where: { childId, wordStudy: true, plannedDate: p.date, status: { not: "cancelled" } } });
    if (wordExisting?.status === "running") throw new UserError("请先暂停正在执行的单词作业，再调整整日安排");
    if (wordExisting && !actionable(wordExisting)) throw new UserError("当天单词任务已提交，请在已有时间表查看，或选择其它安排日期");
    const taskIds: string[] = [], starts: Record<string, number> = {};
    for (const item of p.items) {
      const word = item.kind === WORD_STUDY_KIND;
      const task = word && wordExisting ? wordExisting : await tx.homeworkTask.create({ data: { childId, title: item.title, subject: item.subject, kind: item.kind, period: "daily", requirements: item.requirements, estimatedMinutes: item.estimatedMinutes, plannedDate: p.date, deadline: new Date(homeworkDeadline(p.date, p.options.endMinute)), wordStudy: word, rewardEligible: !word, rewardSeconds: word ? 0 : settings.rewardSeconds, penaltySeconds: word ? 0 : settings.penaltyMatchesReward ? settings.rewardSeconds : settings.penaltySeconds, createdById: actor.id, templateKey: `${prefix}${item.id}` } });
      if (word && wordExisting) await tx.homeworkTask.update({ where: { id: task.id }, data: { title: item.title, requirements: item.requirements, estimatedMinutes: item.estimatedMinutes } });
      taskIds.push(task.id); if (item.startMinute != null) starts[task.id] = item.startMinute;
    }
    await homeworkAction(tx, actor, childId, "homework.plan", { date: p.date, taskIds, options: p.options, starts }, now);
    await audit(tx, actor, childId, "day-template-generate", { templateId: p.id, date: p.date, taskIds });
    return { ids: taskIds, message: `已生成 ${taskIds.length} 项作业并发布时间表` };
  }
  if (action === "homework.settings") {
    parent(actor);
    const p = z.object({ ...options.shape, mathPageMinutes: duration.max(120), subjectMinutes: z.record(text.max(30), duration), subjects: z.array(text.max(30)).min(1).max(20), kinds: z.array(text.max(60)).min(1).max(20), rewardMinutes: money, penaltyMinutes: money, penaltyMatchesReward: z.boolean(), autoPenalty: z.boolean() }).strict().parse(data);
    options.parse(Object.fromEntries(Object.keys(options.shape).map(key => [key, p[key as keyof typeof p]])));
    const { rewardMinutes, penaltyMinutes, subjects, kinds, ...rest } = p;
    await tx.homeworkSettings.update({ where: { childId }, data: { ...rest, subjects: [...new Set(subjects)], kinds: [...new Set([...kinds, WORD_STUDY_KIND])], rewardSeconds: rewardMinutes * 60, penaltySeconds: penaltyMinutes * 60 } });
    await audit(tx, actor, childId, "settings", p);
    return { message: "作业设置已保存，奖励调整仅影响新任务" };
  }
  if (action === "homework.pause") {
    parent(actor); const p = z.object({ paused: z.boolean() }).strict().parse(data);
    const learner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
    if (!p.paused && learner.learningPausedAt) throw new UserError("请先在家庭管理中恢复学习");
    await pauseHomework(tx, actor, childId, p.paused, now);
    return { message: p.paused ? "作业已暂停，计时和扣减已停止" : "作业已恢复，请重新确认未完成任务的时间表" };
  }
  if (action === "homework.template-save") {
    parent(actor);
    const p = z.object({ id: id.optional(), title: text, subject: text.max(30), kind: text.max(60), period, requirements: z.string().max(4000), estimatedMinutes: duration, weekdays: z.array(z.number().int().min(0).max(6)).min(1), active: z.boolean().default(true) }).strict().parse(data);
    if (p.id && (await tx.homeworkTemplate.findUnique({ where: { id: p.id } }))?.childId !== childId) throw new UserError("模板不属于当前孩子", 403);
    if (!settings.subjects.includes(p.subject) || !settings.kinds.includes(p.kind)) throw new UserError("请选择已配置的科目和类型");
    const { id: templateId, ...rest } = p;
    const wordStudy = p.kind === WORD_STUDY_KIND;
    if (wordStudy && (p.subject !== "英语" || p.period !== "daily")) throw new UserError("单词卡片模板请选择英语、当天作业");
    const fields = { ...rest, wordStudy };
    if (templateId) await tx.homeworkTemplate.update({ where: { id: templateId }, data: fields });
    else await tx.homeworkTemplate.create({ data: { ...fields, childId } });
    await audit(tx, actor, childId, "template-save", p);
    return { message: "日常模板已保存" };
  }
  if (action === "homework.template-remove") {
    parent(actor); const p = z.object({ id }).strict().parse(data);
    if ((await tx.homeworkTemplate.findUnique({ where: { id: p.id } }))?.childId !== childId) throw new UserError("模板不属于当前孩子", 403);
    await tx.homeworkTemplate.update({ where: { id: p.id }, data: { active: false } });
    await audit(tx, actor, childId, "template-remove", p);
    return { message: "模板已停用，已有任务保留" };
  }
  if (action === "homework.generate") {
    parent(actor);
    const item = z.object({ templateId: id, title: text, subject: text.max(30), kind: text.max(60), requirements: z.string().trim().max(4000), estimatedMinutes: duration }).strict();
    const p = z.object({ date, items: z.array(item).min(1, "请至少选择一个任务").max(100).optional(), saveTemplates: z.boolean().default(false) }).strict().parse(data);
    if (settings.pausedAt) throw new UserError("请先恢复作业安排");
    if (p.items && new Set(p.items.map(i => i.templateId)).size !== p.items.length) throw new UserError("同一模板不能重复选择");
    const templates = await tx.homeworkTemplate.findMany({ where: { childId, active: true } });
    if (p.items?.some(i => !templates.some(t => t.id === i.templateId))) throw new UserError("模板不属于当前孩子或已停用", 403);
    let count = 0, skipped = 0;
    const ids: string[] = [];
    for (const template of templates) {
      const override = p.items?.find(i => i.templateId === template.id);
      if (p.items && !override) continue;
      if (!p.items && !template.weekdays.includes(new Date(`${p.date}T12:00:00+08:00`).getUTCDay())) continue;
      const fields = override ? { title: override.title, subject: override.subject, kind: override.kind, requirements: override.requirements, estimatedMinutes: override.estimatedMinutes } : { title: template.title, subject: template.subject, kind: template.kind, requirements: template.requirements, estimatedMinutes: template.estimatedMinutes };
      if (!settings.subjects.includes(fields.subject) || !settings.kinds.includes(fields.kind)) {
        if (override) throw new UserError("请选择已配置的科目和类型");
        continue;
      }
      const wordStudy = fields.kind === WORD_STUDY_KIND;
      if (wordStudy && (fields.subject !== "英语" || template.period !== "daily")) throw new UserError("单词卡片请选择英语、当天作业模板");
      const periodKey = template.period === "weekly" ? weekKey(new Date(`${p.date}T12:00:00+08:00`)) : p.date;
      const templateKey = homeworkTemplateKey(template, p.date, weekKey(new Date(`${p.date}T12:00:00+08:00`)));
      const existing = await tx.homeworkTask.findUnique({ where: { templateKey } });
      if (existing) { skipped++; continue; }
      if (wordStudy && await tx.homeworkTask.count({ where: { childId, wordStudy: true, plannedDate: p.date, status: { not: "cancelled" } } })) { skipped++; continue; }
      const monthEnd = new Date(`${p.date.slice(0, 7)}-01T12:00:00+08:00`); monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1);
      const dueDate = template.period === "weekly" ? addDays(periodKey, 6) : template.period === "monthly" ? addDays(dateKey(monthEnd), -1) : template.period === "long" ? addDays(p.date, 30) : p.date;
      const task = await tx.homeworkTask.create({ data: { ...fields, childId, period: template.period, wordStudy, plannedDate: p.date, deadline: new Date(homeworkDeadline(dueDate, settings.endMinute)), fixedDeadline: template.period !== "daily", rewardEligible: !wordStudy, rewardSeconds: wordStudy ? 0 : settings.rewardSeconds, penaltySeconds: wordStudy ? 0 : settings.penaltyMatchesReward ? settings.rewardSeconds : settings.penaltySeconds, createdById: actor.id, templateKey } });
      if (p.saveTemplates) await tx.homeworkTemplate.update({ where: { id: template.id }, data: { ...fields, wordStudy } });
      ids.push(task.id); count++;
    }
    await audit(tx, actor, childId, "generate", { ...p, count, skipped });
    return { ids, count, skipped, message: count ? `已生成 ${count} 项作业${skipped ? `，跳过 ${skipped} 项已有任务` : ""}，可以继续安排时间表` : skipped ? "所选任务已生成，可直接编辑已有任务或安排时间表" : "当天没有适用模板，请打开草稿勾选任务或设置模板" };
  }

  if (action === "homework.save") {
    parent(actor); const p = taskFields.parse(data);
    if (!settings.subjects.includes(p.subject) || !settings.kinds.includes(p.kind)) throw new UserError("请选择已配置的科目和作业类型");
    const wordStudy = p.kind === WORD_STUDY_KIND;
    if (wordStudy && (p.subject !== "英语" || p.period !== "daily")) throw new UserError("单词卡片任务请选择英语、当天作业");
    const existing = p.id ? await homeworkAccess(tx, actor, p.id) : null;
    if (existing?.childId && existing.childId !== childId) throw new UserError("请切换到对应孩子", 403);
    if (existing && !["available", "paused", "needs_work"].includes(existing.status)) throw new UserError("请先暂停正在执行的任务；已提交任务不能修改");
    const parentTask = p.parentTaskId ? await homeworkAccess(tx, actor, p.parentTaskId) : null;
    if (parentTask && (parentTask.childId !== childId || parentTask.rewardEligible || parentTask.parentTaskId || parentTask.id === p.id || ["completed", "cancelled", "pending"].includes(parentTask.status))) throw new UserError("请选择同一孩子的未完成、不计奖汇总任务");
    if (existing && !existing.rewardEligible && p.rewardEligible && await tx.homeworkTask.count({ where: { parentTaskId: existing.id } })) throw new UserError("含步骤的汇总任务不能重复奖励");
    if (existing && existing.penaltyStatus !== "none" && (p.rewardMinutes !== undefined && p.rewardMinutes * 60 !== existing.rewardSeconds || p.penaltyMinutes !== undefined && p.penaltyMinutes * 60 !== existing.penaltySeconds)) throw new UserError("已结算逾期的任务不能修改奖励金额");
    if (p.linkedWordTaskId) {
      const wordTask = await tx.learningTask.findUnique({ where: { id: p.linkedWordTaskId } });
      if (!wordTask || wordTask.childId !== childId) throw new UserError("关联单词任务不存在");
      const duplicate = await tx.homeworkTask.findFirst({ where: { childId, linkedWordTaskId: wordTask.id, status: { not: "cancelled" }, ...(p.id ? { id: { not: p.id } } : {}) } });
      if (duplicate) throw new UserError("该单词任务已加入时间表");
    }
    const estimatedMinutes = p.estimatedMinutes ?? (p.pages && p.subject === "数学" && p.kind === "写作业" ? Math.ceil(p.pages * settings.mathPageMinutes / 10) * 10 : p.kind === HOMEWORK_KINDS[0] ? 10 : Number((settings.subjectMinutes as Record<string, number>)[p.subject] ?? 20));
    duration.parse(estimatedMinutes);
    const rewardSeconds = existing?.rewardSeconds ?? (p.rewardMinutes === undefined ? settings.rewardSeconds : p.rewardMinutes * 60);
    const fields = {
      title: p.title, subject: p.subject, kind: p.kind, period: p.period, requirements: p.requirements, estimatedMinutes, pages: p.pages ?? null,
      plannedDate: p.plannedDate, deadline: new Date(p.deadline), fixedDeadline: p.fixedDeadline, deadlineSuspended: false, allowEarly: p.allowEarly,
      rewardSeconds: wordStudy ? 0 : existing && p.rewardMinutes !== undefined ? p.rewardMinutes * 60 : rewardSeconds,
      penaltySeconds: wordStudy ? 0 : p.penaltyMinutes !== undefined ? p.penaltyMinutes * 60 : existing?.penaltySeconds ?? (settings.penaltyMatchesReward ? rewardSeconds : settings.penaltySeconds),
      wordStudy, wordReplay: existing?.wordReplay ?? false,
      rewardEligible: wordStudy || p.linkedWordTaskId ? false : p.rewardEligible, parentTaskId: p.parentTaskId ?? null, linkedWordTaskId: p.linkedWordTaskId ?? null
    };
    const task = existing ? await tx.homeworkTask.update({ where: { id: existing.id }, data: fields }) : await tx.homeworkTask.create({ data: { ...fields, childId, createdById: actor.id } });
    // 修改任务用时后原时间表需重新确认，不继续显示失效的分配。
    if (existing) {
      const days = await tx.homeworkDay.findMany({ where: { childId } });
      for (const day of days) if ((day.blocks as PlanBlock[]).some(b => b.taskId === task.id)) await tx.homeworkDay.update({ where: { id: day.id }, data: { blocks: (day.blocks as PlanBlock[]).filter(b => b.taskId !== task.id) } });
    }
    await audit(tx, actor, childId, existing ? "task-edit" : "task-create", { before: existing, after: task }, task.id);
    return { id: task.id, message: existing ? "作业已更新，请确认时间表" : "作业已添加" };
  }
  if (action === "homework.plan") {
    parent(actor);
    const p = z.object({ date, taskIds: z.array(id).max(100), options, starts: z.record(id, minute).default({}), durations: z.record(id, duration).default({}) }).strict().parse(data);
    if (settings.pausedAt) throw new UserError("作业已暂停，请恢复后排程");
    if (new Set(p.taskIds).size !== p.taskIds.length) throw new UserError("同一任务不能重复排入时间表");
    const tasks: HomeworkTask[] = [];
    for (const taskId of p.taskIds) {
      const task = await homeworkAccess(tx, actor, taskId);
      if (task.childId !== childId || !actionable(task)) throw new UserError("只能安排当前孩子的未完成任务");
      if (p.durations[taskId] != null && p.durations[taskId] !== task.estimatedMinutes && task.status === "running") throw new UserError("请先暂停正在进行的作业，再调整学习时长");
      tasks.push({ ...task, estimatedMinutes: p.durations[taskId] ?? task.estimatedMinutes });
    }
    if (Object.keys(p.starts).some(key => !p.taskIds.includes(key))) throw new UserError("开始时间只能设置给所选任务");
    if (Object.keys(p.durations).some(key => !p.taskIds.includes(key))) throw new UserError("学习时长只能设置给所选任务");
    const plan = makeHomeworkPlan(tasks.map(t => ({ ...t, startMinute: p.starts[t.id] })), p.options);
    if (plan.conflicts.length) throw new UserError(plan.conflicts[0]);
    if (plan.overflowMinutes) throw new UserError(`当前安排超出可用时间 ${plan.overflowMinutes} 分钟，请减少任务或调整结束时间`);
    if (plan.blocks.some(b => b.end > 1440)) throw new UserError("时间表不能跨过当天午夜");
    // 固定截止日不得被排程覆盖；有冲突时必须先显式调整任务。
    for (const task of tasks) {
      const last = Math.max(...plan.blocks.filter(b => b.taskId === task.id).map(b => b.end));
      if (task.fixedDeadline && homeworkDeadline(p.date, last) > task.deadline.getTime()) throw new UserError(`${task.title} 的安排超过固定截止时间，请先调整任务`);
    }
    const days = await tx.homeworkDay.findMany({ where: { childId, dateKey: { not: p.date } } });
    for (const day of days) if ((day.blocks as PlanBlock[]).some(b => b.taskId && p.taskIds.includes(b.taskId))) await tx.homeworkDay.update({ where: { id: day.id }, data: { blocks: (day.blocks as PlanBlock[]).filter(b => !b.taskId || !p.taskIds.includes(b.taskId)) } });
    for (const task of tasks) {
      const last = Math.max(...plan.blocks.filter(b => b.taskId === task.id).map(b => b.end));
      await tx.homeworkTask.update({ where: { id: task.id }, data: { plannedDate: p.date, estimatedMinutes: task.estimatedMinutes, deadlineSuspended: false, ...(task.fixedDeadline ? {} : { deadline: new Date(homeworkDeadline(p.date, last)) }) } });
    }
    await tx.homeworkDay.upsert({ where: { childId_dateKey: { childId, dateKey: p.date } }, create: { childId, dateKey: p.date, ...p.options, blocks: plan.blocks }, update: { ...p.options, blocks: plan.blocks, publishedAt: now } });
    await tx.homeworkSettings.update({ where: { childId }, data: { needsReplan: false } });
    await audit(tx, actor, childId, "plan-publish", { date: p.date, taskIds: p.taskIds, durations: p.durations, ...plan });
    return { message: "时间表已发布，孩子可以按安排领取任务" };
  }
  const p = z.object({ id, note: z.string().trim().max(4000).optional(), reason: reason.optional(), reward: z.boolean().optional(), paused: z.boolean().optional() }).strict().parse(data);
  let task = await homeworkAccess(tx, actor, p.id);
  if (task.childId !== childId) throw new UserError("请切换到对应孩子", 403);
  if (["homework.start", "homework.stop", "homework.submit", "homework.word-finish"].includes(action)) {
    if (actor.role !== "child" || actor.id !== task.childId) throw new UserError("请使用孩子账号执行作业", 403);
    const learner = await tx.user.findUniqueOrThrow({ where: { id: childId } });
    if (settings.pausedAt || learner.learningPausedAt) throw new UserError("作业已暂停，请恢复后继续", 409);
    if (task.deadlineSuspended) throw new UserError("请家长重新确认该任务安排", 409);
  }
  if (action === "homework.start") {
    if (task.status === "running") return { wordTaskId: task.wordStudy ? task.linkedWordTaskId : undefined, message: "该任务已经开始" };
    if (!actionable(task)) throw new UserError("任务已经提交或结束");
    if (!task.allowEarly && task.plannedDate > dateKey(now)) throw new UserError("该任务暂不允许提前领取");
    if (await tx.homeworkTask.count({ where: { childId, status: "running", id: { not: task.id } } })) throw new UserError("请先暂停当前作业，再领取下一项");
    const word = task.wordStudy ? await (startWord ? startWord(tx, actor, task) : Promise.reject(new UserError("请从单词学习入口开始"))) : null;
    await tx.homeworkTask.update({ where: { id: task.id }, data: { status: "running", runStartedAt: now, claimedAt: task.claimedAt ?? now, ...(word ? { linkedWordTaskId: word.id, wordReplay: word.replay } : {}) } });
    await audit(tx, actor, childId, "start", {}, task.id);
    return { wordTaskId: word?.id, wordReplay: word?.replay, message: word ? "进入单词卡片学习，完成后自动同步作业" : "已开始作业，计时会保存" };
  }
  if (action === "homework.word-finish") {
    if (!task.wordStudy || !task.wordReplay || !task.claimedAt || !["running", "paused", "completed"].includes(task.status)) throw new UserError("请先完成当天的单词学习");
    const linked = task.linkedWordTaskId && await tx.learningTask.findUnique({ where: { id: task.linkedWordTaskId } });
    if (!linked || linked.childId !== childId || linked.status !== "completed") throw new UserError("回顾卡片不存在或尚未完成");
    if (task.status !== "completed") {
      await tx.homeworkTask.update({ where: { id: task.id }, data: { status: "completed", submittedAt: now, completedAt: now, runStartedAt: null, elapsedSeconds: accumulated(task, now) } });
      await audit(tx, actor, childId, "word-replay", {}, task.id);
    }
    return { message: "今日单词回顾已完成，不重复计奖" };
  }
  if (action === "homework.stop") {
    if (task.status === "paused") return { message: "任务已暂停" };
    if (task.status !== "running") throw new UserError("该任务尚未开始");
    await tx.homeworkTask.update({ where: { id: task.id }, data: { status: "paused", runStartedAt: null, elapsedSeconds: accumulated(task, now) } });
    await audit(tx, actor, childId, "stop", {}, task.id);
    return { message: "计时已暂停，进度保留" };
  }
  if (action === "homework.submit") {
    if (task.wordStudy) throw new UserError("请在单词学习页面完成；学习记录会自动同步，无需重复提交作业");
    if (["pending", "completed"].includes(task.status)) return { message: "任务已提交，不会重复记录" };
    if (!["running", "paused", "needs_work"].includes(task.status) || !task.claimedAt) throw new UserError("请先领取并完成作业");
    const steps = await tx.homeworkTask.findMany({ where: { parentTaskId: task.id, status: { not: "cancelled" } } });
    if (steps.some(t => t.status !== "completed")) throw new UserError("请先完成并检查通过全部步骤");
    if (task.linkedWordTaskId) {
      const linked = await tx.learningTask.findUnique({ where: { id: task.linkedWordTaskId } });
      if (!linked || !["pending", "completed"].includes(linked.status)) throw new UserError("请先在单词学习页面完成并提交关联任务");
    }
    task = await tx.homeworkTask.update({ where: { id: task.id }, data: { status: "pending", submittedAt: now, runStartedAt: null, elapsedSeconds: accumulated(task, now), completionNote: p.note ?? "", feedback: "" } });
    const payload = { taskId: task.id, title: task.title, subject: task.subject, completionNote: task.completionNote, submittedAt: task.submittedAt!.toISOString(), elapsedSeconds: task.elapsedSeconds };
    if (task.submissionId) {
      const saved = await tx.submission.findUniqueOrThrow({ where: { id: task.submissionId } });
      if (saved.status !== "rejected") throw new UserError("提交状态异常");
      await tx.submission.update({ where: { id: saved.id }, data: { status: "pending", payload, note: task.completionNote, rejectionReason: null, reviewedAt: null, reviewedById: null } });
      await tx.submissionAudit.create({ data: { submissionId: saved.id, actorId: actor.id, action: "resubmitted", after: payload } });
    } else {
      const submission = await tx.submission.create({ data: { childId, submittedById: actor.id, requestKey: `homework:${task.id}`, ruleCode: HOMEWORK_RULE, payload, note: task.completionNote, rateSnapshot: { [HOMEWORK_RULE]: task.rewardSeconds } } });
      await tx.homeworkTask.update({ where: { id: task.id }, data: { submissionId: submission.id } });
      await tx.submissionAudit.create({ data: { submissionId: submission.id, actorId: actor.id, action: "submitted", after: payload } });
    }
    await audit(tx, actor, childId, "submit", payload, task.id);
    return { message: "已提交完成，等待家长检查" };
  }
  if (action === "homework.penalty") {
    parent(actor); if (settings.pausedAt) throw new UserError("暂停期间不能扣减");
    return chargePenalty(tx, actor, task, reason.parse(p.reason), now);
  }
  if (action === "homework.waive") {
    parent(actor); const why = reason.parse(p.reason);
    if (task.penaltyStatus === "exempt") return { message: "已豁免，不会重复退回" };
    if (task.status === "cancelled") throw new UserError("任务已取消");
    const original = await tx.ledgerEntry.findUnique({ where: { sourceKey: `homework-penalty:${task.id}` }, include: { reversal: true } });
    if (original && !original.reversal) await tx.ledgerEntry.createMany({ skipDuplicates: true, data: { childId, deltaSeconds: -original.deltaSeconds, ruleCode: original.ruleCode, ruleName: original.ruleName, type: "reversal", reason: why, rawInput: { homeworkTaskId: task.id, originalEntryId: original.id }, actorId: actor.id, registeredById: actor.id, reversesEntryId: original.id, sourceKey: `homework-waive:${task.id}` } });
    const updated = await tx.homeworkTask.update({ where: { id: task.id }, data: { penaltyStatus: "exempt", waivedReward: p.reward ?? false } });
    // 已检查通过后豁免也可补发奖励，唯一来源键保证最多一次。
    if (task.status === "completed" && p.reward && !await tx.ledgerEntry.findUnique({ where: { sourceKey: `homework-reward:${task.id}` } })) {
      const reward = homeworkReward(updated);
      if (reward) await homeworkLedger(tx, actor.id, updated, reward, `homework-reward:${task.id}`, `${task.title} · 家长豁免并保留完成奖励`, task.submissionId ?? undefined);
    }
    await audit(tx, actor, childId, "waive", { reason: why, reward: p.reward ?? false }, task.id);
    return { message: "已豁免；已有扣减通过反向流水退回" };
  }
  if (action === "homework.cancel") {
    parent(actor); const why = reason.parse(p.reason);
    if (task.status === "cancelled") return { message: "任务已经取消" };
    if (task.status === "completed") throw new UserError("已通过任务请在账本作废，不能取消");
    if (await tx.homeworkTask.count({ where: { parentTaskId: task.id, status: { notIn: ["completed", "cancelled"] } } })) throw new UserError("请先处理汇总任务的未完成步骤");
    if (task.penaltyStatus === "charged") throw new UserError("请先豁免并退回已有扣减，再取消任务");
    if (task.submissionId) {
      await tx.submission.update({ where: { id: task.submissionId }, data: { status: "voided", reviewedById: actor.id, reviewedAt: now } });
      await tx.submissionAudit.create({ data: { submissionId: task.submissionId, actorId: actor.id, action: "cancelled", reason: why } });
    }
    await tx.homeworkTask.update({ where: { id: task.id }, data: { status: "cancelled", runStartedAt: null, elapsedSeconds: accumulated(task, now), feedback: why } });
    await audit(tx, actor, childId, "cancel", { reason: why }, task.id);
    return { message: "任务已取消，历史记录保留" };
  }
  throw new UserError("未知作业操作");
}

export async function homeworkSubmission(tx: Tx, actor: Actor, action: string, data: unknown, now = new Date()) {
  const p = z.object({ id, payload: z.unknown().optional(), reason: z.string().max(1000).optional(), note: z.string().max(4000).optional() }).parse(data);
  const s = await tx.submission.findUniqueOrThrow({ where: { id: p.id } });
  const task = await homeworkAccess(tx, actor, String((s.payload as Record<string, unknown>).taskId));
  if (s.childId !== task.childId || task.submissionId !== s.id) throw new UserError("作业提交与任务不一致");
  if (action === "submission.resubmit") throw new UserError("请在完成作业页面补做后重新提交");
  parent(actor);
  if (s.status !== "pending" || task.status !== "pending") throw new UserError("该作业已经处理，请刷新", 409);
  if (p.payload !== undefined && JSON.stringify(p.payload) !== JSON.stringify(s.payload)) throw new UserError("作业内容不能在审核时更换，请退回补做");
  if (action === "submission.reject") {
    const why = reason.parse(p.reason);
    await tx.homeworkTask.update({ where: { id: task.id }, data: { status: "needs_work", feedback: why, submittedAt: null } });
    await tx.submission.update({ where: { id: s.id }, data: { status: "rejected", rejectionReason: why, reviewedById: actor.id, reviewedAt: now } });
    await tx.submissionAudit.create({ data: { submissionId: s.id, actorId: actor.id, action: "rejected", reason: why } });
    await audit(tx, actor, task.childId, "reject", { reason: why }, task.id);
    return { message: "已退回补做，原提交记录保留" };
  }
  const settings = await ensureSettings(tx, task.childId);
  if (isLate(task, now) && task.penaltyStatus === "none" && task.rewardEligible && !task.linkedWordTaskId && task.penaltySeconds && !settings.pausedAt) throw new UserError("该作业逾期，请先确认扣减或豁免，再检查通过");
  const paid = await tx.ledgerEntry.findUnique({ where: { sourceKey: `homework-reward:${task.id}` } });
  const seconds = paid ? 0 : homeworkReward(task);
  const detail = `${task.subject} · ${task.title}；预计 ${task.estimatedMinutes} 分钟，实际 ${Math.ceil(task.elapsedSeconds / 60)} 分钟`;
  const preview = { seconds, detail, limit: task.linkedWordTaskId ? "关联单词任务按原规则奖励，作业不重复计奖" : !task.rewardEligible ? "汇总任务不计奖，执行步骤分别结算" : seconds ? "每项只奖励一次，使用发布时的金额" : "补做完成，无按时奖励", awards: [] };
  if (action === "submission.preview") return preview;
  if (action !== "submission.approve") throw new UserError("不支持的作业审核操作");
  if (seconds) await homeworkLedger(tx, actor.id, task, seconds, `homework-reward:${task.id}`, task.title, s.id);
  await tx.homeworkTask.update({ where: { id: task.id }, data: { status: "completed", completedAt: now, feedback: "" } });
  await tx.submission.update({ where: { id: s.id }, data: { status: "approved", reviewedById: actor.id, reviewedAt: now, payload: { ...(s.payload as Prisma.JsonObject), awardedSeconds: seconds } } });
  await tx.submissionAudit.create({ data: { submissionId: s.id, actorId: actor.id, action: "approved", after: { ...preview } } });
  await audit(tx, actor, task.childId, "approve", preview, task.id);
  return { ...preview, message: seconds ? `检查通过，奖励 ${seconds / 60} 分钟编程时间` : "检查通过，完成记录已保存" };
}

export async function syncHomeworkWords(tx: Tx, childId: string, now = new Date()) {
  const tasks = await tx.homeworkTask.findMany({ where: { childId, wordStudy: true, wordReplay: false, linkedWordTaskId: { not: null }, status: { notIn: ["completed", "cancelled"] } } });
  for (const task of tasks) {
    const word = await tx.learningTask.findUnique({ where: { id: task.linkedWordTaskId! } });
    if (!word || word.childId !== childId || !["pending", "completed"].includes(word.status)) continue;
    const submission = word.submissionId ? await tx.submission.findUnique({ where: { id: word.submissionId } }) : null;
    const status = submission?.status === "rejected" ? "needs_work" : word.status === "completed" ? "completed" : "pending";
    if (task.status === status && task.feedback === (submission?.rejectionReason ?? "")) continue;
    const finish = word.studiedAt ?? submission?.createdAt ?? now;
    await tx.homeworkTask.update({ where: { id: task.id }, data: { status, submittedAt: status === "needs_work" ? null : finish, completedAt: word.completedAt, feedback: submission?.rejectionReason ?? "", runStartedAt: null, elapsedSeconds: accumulated(task, finish), completionNote: "单词学习记录已自动同步" } });
  }
}

type Serializable<T> = T extends Date ? string : T extends (infer U)[] ? Serializable<U>[] : T extends object ? { [K in keyof T]: Serializable<T[K]> } : T;
export async function homeworkSnapshot(childId: string) {
  await transaction(async tx => {
    await ensureSettings(tx, childId);
    for (const subject of ["语文", "英语", "数学"]) {
      const templateId = `hw-default-${childId}-${subject}`;
      await tx.homeworkTemplate.upsert({ where: { id: templateId }, create: { id: templateId, childId, title: `${subject}书本与课堂笔记复习`, subject, kind: HOMEWORK_KINDS[0], estimatedMinutes: 10 }, update: {} });
    }
    await tx.homeworkTemplate.upsert({ where: { id: `hw-default-${childId}-words` }, create: { id: `hw-default-${childId}-words`, childId, title: "英语单词卡片学习", subject: "英语", kind: WORD_STUDY_KIND, wordStudy: true, estimatedMinutes: 20, weekdays: [0,1,2,3,4,5,6], requirements: "完成一组单词卡片，包含历史复习和听写巩固；完成后自动同步。" }, update: {} });
    const setting = await ensureSettings(tx, childId);
    const legacy = await tx.homeworkTemplate.findMany({ where: { childId, active: true, period: "daily" }, orderBy: { createdAt: "asc" } });
    const initial = legacy.filter(t => setting.subjects.includes(t.subject) && setting.kinds.includes(t.kind)).filter((t, i, all) => t.kind !== WORD_STUDY_KIND || all.findIndex(x => x.kind === WORD_STUDY_KIND) === i).map(t => ({ id: `item-${t.id}`, title: t.title, subject: t.subject, kind: t.kind, requirements: t.requirements, estimatedMinutes: t.estimatedMinutes }));
    if (!initial.some(t => t.kind === WORD_STUDY_KIND)) initial.push({ id: "daily-words", title: WORD_STUDY_KIND, subject: "英语", kind: WORD_STUDY_KIND, requirements: "完成单词学习、历史复习和听写", estimatedMinutes: 20 });
    await tx.homeworkDayTemplate.upsert({ where: { id: `hw-day-default-${childId}` }, create: { id: `hw-day-default-${childId}`, childId, title: "日常学习安排", items: initial, options: Object.fromEntries(Object.keys(options.shape).map(key => [key, setting[key as keyof HomeworkSettings]])) as Prisma.InputJsonObject }, update: {} });
    await syncHomeworkWords(tx, childId);
    await syncHomeworkPenalties(tx, childId);
  });
  const [settings, templates, tasks, days, audits, dayTemplates] = await Promise.all([
    db.homeworkSettings.findUniqueOrThrow({ where: { childId } }),
    db.homeworkTemplate.findMany({ where: { childId }, orderBy: { createdAt: "asc" } }),
    db.homeworkTask.findMany({ where: { childId }, include: { attachments: { select: attachmentSelect } }, orderBy: [{ createdAt: "asc" }] }),
    db.homeworkDay.findMany({ where: { childId }, orderBy: { dateKey: "desc" }, take: 60 }),
    db.homeworkAudit.findMany({ where: { childId }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.homeworkDayTemplate.findMany({ where: { childId, active: true }, orderBy: { createdAt: "asc" } })
  ]);
  const value = { settings, templates, tasks, days, audits, dayTemplates, serverNow: new Date() };
  return JSON.parse(JSON.stringify(value)) as Serializable<typeof value>;
}
export type HomeworkData = Awaited<ReturnType<typeof homeworkSnapshot>>;
