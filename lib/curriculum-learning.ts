import { recordSolutionView, solutionVisible, solutionRequest } from "./math-solution";
import { canPlayMath, isAdminMathTester, isMathTestRun } from "./math-testing";
import type { MathRun, Prisma } from "@prisma/client";
import { z } from "zod";
import type { Tx } from "./db";
import { UserError } from "./errors";
import { CURRICULUM_TOPICS, CURRICULUM_VERSION, curriculumDuration, curriculumTopic } from "./math-curriculum";
import { curriculumSolutionSteps, curriculumAnswerStatus, curriculumPublicProblem, curriculumQuestionKey, generateCurriculumRound, SKILL_NAMES, CURRICULUM_ERRORS, type CurriculumProblem, type CurriculumAnswer } from "./curriculum-problems";
import { curriculumScore, CURRICULUM_RULES } from "./curriculum-rewards";
const topics = CURRICULUM_TOPICS.map(t => t.code);
const problemsOf = (run: MathRun) => run.problems as unknown as CurriculumProblem[];
const answersOf = (run: MathRun) => run.answers as unknown as CurriculumAnswer[];
const ratesOf = (run: MathRun) => run.rateSnapshot as Record<string, number>;
function topicOf(run: MathRun) {
  const topic = { ...curriculumTopic(run.topicCode), durationMs: curriculumDuration(ratesOf(run).curriculumGameVersion) }, snapshot = run.factorSnapshot as { topicCode: string; total: number; durationMs: number } | null;
  if (![1, CURRICULUM_VERSION].includes(ratesOf(run).curriculumGameVersion) || !snapshot || snapshot.topicCode !== topic.code || snapshot.total !== topic.total || snapshot.durationMs !== topic.durationMs) throw new UserError("数学专题版本或开局快照不一致，请联系管理员");
  return topic;
}
export function curriculumRunPublic(run: MathRun, now = new Date(), detail = false) {
  const topic = topicOf(run), problems = problemsOf(run), answers = answersOf(run), done = run.status !== "active", last = answers.at(-1);
  const score = curriculumScore(run.topicCode, run.cursor, run.correctCount, run.elapsedMs ?? now.getTime() - run.startedAt.getTime(), run.mode, run.stage!, ratesOf(run), ratesOf(run).curriculumGameVersion);
  return { id: run.id, topicCode: topic.code, title: topic.title, stage: run.stage!, mode: run.mode, status: run.status, cursor: run.cursor, total: topic.total, attempted: run.attemptedCount, correct: run.correctCount,
    points: score.points, passed: run.status === "completed" && score.passed, eligible: !isMathTestRun(run) && run.status === "completed" && score.eligible,
    startedAt: run.startedAt.toISOString(), serverNow: now.toISOString(), elapsedMs: run.elapsedMs, durationMs: topic.durationMs, rulesVersion: ratesOf(run).curriculumGameVersion, deadlineAt: run.mode === "challenge" ? new Date(run.startedAt.getTime() + topic.durationMs).toISOString() : null,
    rewardSeconds: run.status === "completed" && !isMathTestRun(run) ? score.totalSeconds : 0, baseRewardSeconds: done && !isMathTestRun(run) ? score.baseSeconds : 0, timeBonusSeconds: done && !isMathTestRun(run) ? score.speedSeconds : 0, rewardSubmissionId: run.rewardSubmissionId,
    solution: solutionVisible(run) ? (problems[run.cursor] ? { index:run.cursor, question:problems[run.cursor].prompt, steps:curriculumSolutionSteps(problems[run.cursor]), answer:problems[run.cursor].fields.map(f=>`${f.label}：${problems[run.cursor].solution[f.id]}`).join("；") } : null) : null,
    current: !done && problems[run.cursor] ? curriculumPublicProblem(problems[run.cursor], run.mode === "practice") : null,
    last: last ? { index: last.index, values: last.lastValues, correct: last.correct, solved: last.solved, feedback: curriculumAnswerStatus(problems[last.index], last.lastValues) } : null,
    review: detail && done ? answers.map(a => ({ ...a, problem: curriculumPublicProblem(problems[a.index]), skill: problems[a.index].skill, solution: problems[a.index].solution, steps: problems[a.index].steps })) : [] };
}
export async function eligibleCurriculumReward(tx: Tx, runId: string, childId: string, code: string) {
  const run = await tx.mathRun.findUnique({ where: { id: runId } });
  if (!run || isMathTestRun(run) || run.childId !== childId || !topics.includes(run.topicCode) || run.mode !== "challenge" || run.status !== "completed" || !run.finishedAt) throw new UserError("只能领取自己已完成数学专题挑战的奖励");
  const topic = topicOf(run), problems = problemsOf(run), answers = answersOf(run), elapsed = run.finishedAt.getTime() - run.startedAt.getTime();
  if (problems.length !== topic.total || run.cursor !== topic.total || run.attemptedCount !== topic.total || answers.length !== topic.total || answers.some((a, i) => a.index !== i || !a.solved || !curriculumAnswerStatus(problems[i], a.lastValues).correct || a.correct !== (!a.revealed && curriculumAnswerStatus(problems[i], a.values).correct))) throw new UserError("数学专题原始答题记录不完整或不一致");
  const correct = answers.filter((a, i) => !a.revealed && curriculumAnswerStatus(problems[i], a.values).correct).length;
  const score = curriculumScore(run.topicCode, run.cursor, correct, elapsed, run.mode, run.stage!, ratesOf(run), ratesOf(run).curriculumGameVersion);
  if (correct !== run.correctCount || elapsed !== run.elapsedMs || !score.eligible || code !== score.rewardCode || ratesOf(run)[`${code}:active`] !== 1) throw new UserError("数学专题成绩未满足对应奖励条件");
  return { ...score, elapsedMs: elapsed, level: run.level };
}
async function finish(tx: Tx, run: MathRun, now: Date, status: string) {
  const saved = await tx.mathRun.update({ where: { id: run.id }, data: { status, finishedAt: now, elapsedMs: Math.max(0, now.getTime() - run.startedAt.getTime()) } }), topic = topicOf(saved);
  if (isMathTestRun(saved)) return saved;
  const score = curriculumScore(saved.topicCode, saved.cursor, saved.correctCount, saved.elapsedMs!, saved.mode, saved.stage!, ratesOf(saved), ratesOf(saved).curriculumGameVersion);
  if (status === "completed" && score.passed) {
    await tx.mathStageProgress.upsert({ where: { childId_topicCode_stage: { childId: saved.childId, topicCode: saved.topicCode, stage: saved.stage! } }, create: { childId: saved.childId, topicCode: saved.topicCode, stage: saved.stage!, passedRunId: saved.id, passedAt: now }, update: {} });
    if (await tx.mathStageProgress.count({ where: { childId: saved.childId, topicCode: saved.topicCode } }) === 5) await tx.mathTopicProgress.upsert({ where: { childId_topicCode: { childId: saved.childId, topicCode: saved.topicCode } }, create: { childId: saved.childId, topicCode: saved.topicCode, completed: true, completedAt: now, updatedById: saved.childId }, update: {} });
  }
  if (status === "completed" && score.rewardCode && score.totalSeconds > 0) {
    const payload = { runId: saved.id, topicCode: topic.code, elapsedMs: saved.elapsedMs!, ...score };
    const submission = await tx.submission.create({ data: { childId: saved.childId, submittedById: saved.childId, requestKey: `curriculum-run:${saved.id}`, ruleCode: score.rewardCode, payload, rateSnapshot: saved.rateSnapshot as Prisma.InputJsonValue, note: `${topic.title}第${saved.stage}关 ${score.points}分（${saved.correctCount}/${topic.total}），${Math.ceil(saved.elapsedMs! / 1000)}秒` } });
    await tx.submissionAudit.create({ data: { submissionId: submission.id, actorId: saved.childId, action: "submitted", after: payload } });
    return tx.mathRun.update({ where: { id: saved.id }, data: { rewardSubmissionId: submission.id } });
  }
  return saved;
}
const id = z.string().min(1).max(100);
const valuesSchema = z.record(z.string().min(1).max(50), z.string().max(400)).refine(v => Object.keys(v).length <= 12, "填写项目过多");
export async function curriculumAction(tx: Tx, actor: { id: string; role: string }, childId: string, action: string, raw: unknown, now = new Date()) {
  if (action === "math.curriculum.start") {
    if (!canPlayMath(actor, childId)) throw new UserError("请使用孩子账号开始数学专题", 403);
    const p = z.object({ topicCode: z.enum(topics as [string, ...string[]]), mode: z.enum(["practice", "challenge"]), level: z.number().int().min(1).max(5) }).strict().parse(raw), topic = curriculumTopic(p.topicCode);
    const active = await tx.mathRun.findFirst({ where: { childId, topicCode: topic.code, status: "active" } }); if (active) {
      if (!isAdminMathTester(actor, childId) || active.stage === p.level && active.mode === p.mode) return curriculumRunPublic(active, now);
      await finish(tx, active, now, "abandoned");
    }
    if (p.mode === "challenge" && !isAdminMathTester(actor, childId)) {
      const passed = await tx.mathStageProgress.findMany({ where: { childId, topicCode: topic.code } });
      if (p.level < 5 && passed.some(s => s.stage === p.level)) throw new UserError("本关已通关，可继续不限时练习");
      if (topic.stages.slice(0, p.level - 1).some(s => !passed.some(p => p.stage === s.stage))) throw new UserError("请先通关前面的专题关卡");
    }
    const [recent, rules] = await Promise.all([tx.mathRun.findMany({ where: { childId, topicCode: topic.code }, orderBy: { startedAt: "desc" }, take: 10 }), tx.rule.findMany({ where: { code: { in: CURRICULUM_RULES.map(r => r.code) } } })]);
    const weakness: Record<string, number> = {};
    for (const run of recent) for (const a of answersOf(run)) if (!a.correct) { const skill = problemsOf(run)[a.index].skill; weakness[skill] = (weakness[skill] ?? 0) + 1; }
    const avoid = new Set(recent.filter(r => r.stage === p.level).slice(0, 3).flatMap(r => problemsOf(r).map(curriculumQuestionKey)));
    const questions = generateCurriculumRound(topic.code, p.level, weakness, avoid), rateSnapshot = { ...(isAdminMathTester(actor, childId) ? { adminMathTest: 1 } : {}), curriculumGameVersion: CURRICULUM_VERSION, ...Object.fromEntries(rules.flatMap(r => [[r.code, r.rewardSeconds], [`${r.code}:active`, r.active && !r.deletedAt ? 1 : 0]])) };
    const run = await tx.mathRun.create({ data: { childId, topicCode: topic.code, mode: p.mode, stage: p.level, level: p.level, startedAt: now, problems: questions as unknown as Prisma.InputJsonValue, rateSnapshot,
      factorSnapshot: { topicCode: topic.code, total: topic.total, durationMs: topic.durationMs } } });
    return curriculumRunPublic(run, now);
  }
  const submitted = action === "math.curriculum.answer" ? z.object({ id, index: z.number().int().min(0).max(39), values: valuesSchema }).strict().parse(raw) : null;
  const reveal = action === "math.curriculum.solution" ? solutionRequest.parse(raw) : null;
  const p = submitted ?? reveal ?? z.object({ id }).strict().parse(raw);
  let run = await tx.mathRun.findUnique({ where: { id: p.id } });
  if (!run || run.childId !== childId || !topics.includes(run.topicCode)) throw new UserError("不能访问这个数学专题", 403);
  const topic = topicOf(run);
  if (action === "math.curriculum.get") return curriculumRunPublic(run, now, true);
  if (!canPlayMath(actor, childId)) throw new UserError("请使用孩子账号作答", 403);
  if (action === "math.curriculum.abandon") { if (run.status === "active") run = await finish(tx, run, now, "abandoned"); return curriculumRunPublic(run, now, true); }
  if (reveal) { run = await recordSolutionView(tx,run,reveal.index,{values:{},lastValues:{},errors:[]},now); return curriculumRunPublic(run,now); }
  if (action !== "math.curriculum.answer" || !submitted) throw new UserError("未知数学专题操作");
  const answers = answersOf(run), previous = answers[submitted.index];
  const same = (a: Record<string, string>, b: Record<string, string>) => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => b[k] === v);
  if (submitted.index < run.cursor) { if (!previous || ![previous.values, previous.lastValues].some(v => same(v, submitted.values))) throw new UserError("本题已完成，不能修改首次答案", 409); return curriculumRunPublic(run, now, run.status !== "active"); }
  if (run.status !== "active") throw new UserError("本轮已结束", 409);
  if (submitted.index !== run.cursor) throw new UserError("答题进度已更新", 409);
  const problem = problemsOf(run)[run.cursor];
  if (Object.keys(submitted.values).some(key => !problem.fields.some(f => f.id === key))) throw new UserError("作答项目与当前题目不一致");
  if (previous && same(previous.lastValues, submitted.values)) return curriculumRunPublic(run, now);
  const feedback = curriculumAnswerStatus(problem, submitted.values), correct = feedback.correct;
  const errors = [...new Set([...(previous?.errors ?? []), ...feedback.errors])];
  const answer: CurriculumAnswer = previous ? { ...previous, lastValues: submitted.values, solved: correct, errors, ...(correct ? { solvedAt: now.toISOString() } : {}) } : { index: submitted.index, values: submitted.values, lastValues: submitted.values, correct, solved: correct, errors, answeredAt: now.toISOString(), ...(correct ? { solvedAt: now.toISOString() } : {}) };
  const updated = [...answers]; updated[run.cursor] = answer;
  run = await tx.mathRun.update({ where: { id: run.id }, data: { cursor: { increment: correct ? 1 : 0 }, attemptedCount: { increment: previous ? 0 : 1 }, correctCount: { increment: !previous && correct ? 1 : 0 }, answers: updated as unknown as Prisma.InputJsonValue } });
  if (run.cursor === topic.total) run = await finish(tx, run, now, run.mode === "challenge" && now.getTime() - run.startedAt.getTime() > topic.durationMs ? "expired" : "completed");
  return curriculumRunPublic(run, now, run.status !== "active");
}
export async function curriculumSnapshot(tx: Tx, childId: string) {
  const [progress, stages, active, totals, recentGroups] = await Promise.all([
    tx.mathTopicProgress.findMany({ where: { childId, topicCode: { in: topics } } }), tx.mathStageProgress.findMany({ where: { childId, topicCode: { in: topics } } }),
    tx.mathRun.findMany({ where: { childId, topicCode: { in: topics }, status: "active" } }),
    tx.mathRun.groupBy({ by: ["topicCode"], where: { childId, topicCode: { in: topics } }, _sum: { attemptedCount: true, correctCount: true }, _count: { _all: true } }),
    Promise.all(topics.map(topicCode => tx.mathRun.findMany({ where: { childId, topicCode }, orderBy: { startedAt: "desc" }, take: 30 })))
  ]);
  return CURRICULUM_TOPICS.map((topic, index) => {
    const recent = recentGroups[index], attempted = recent.flatMap(run => answersOf(run).map(a => ({ ...a, skill: problemsOf(run)[a.index].skill }))), total = totals.find(t => t.topicCode === topic.code), completed = progress.find(p => p.topicCode === topic.code), topicStages = stages.filter(s => s.topicCode === topic.code);
    const running = active.find(r => r.topicCode === topic.code);
    return { ...topic, completed: completed?.completed ?? false, completedAt: completed?.completedAt?.toISOString() ?? null,
      stages: topic.stages.map(s => ({ ...s, passed: topicStages.some(p => p.stage === s.stage), unlocked: topic.stages.slice(0, s.stage - 1).every(p => topicStages.some(q => q.stage === p.stage)) })),
      active: running ? curriculumRunPublic(running) : null,
      skills: topic.stages.flatMap(s => s.skills).map(code => ({ code, name: SKILL_NAMES[code], total: attempted.filter(a => a.skill === code).length, correct: attempted.filter(a => a.skill === code && a.correct).length })),
      errors: Object.entries(CURRICULUM_ERRORS).map(([code, name]) => ({ code, name, count: attempted.filter(a => a.errors.includes(code)).length })),
      stats: { passedStages: topicStages.length, rounds: total?._count._all ?? 0, total: total?._sum.attemptedCount ?? 0, correct: total?._sum.correctCount ?? 0 },
      recent: recent.filter(r => r.status !== "active").map(r => ({ id: r.id, stage: r.stage!, mode: r.mode, status: r.status, points: r.correctCount * 100 / topic.total, attempted: r.attemptedCount, correct: r.correctCount, elapsedMs: r.elapsedMs, startedAt: r.startedAt.toISOString() })) };
  });
}
export type PublicCurriculumRun = ReturnType<typeof curriculumRunPublic>;
export type CurriculumData = Awaited<ReturnType<typeof curriculumSnapshot>>;
