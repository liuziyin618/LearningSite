import { recordSolutionView, solutionVisible, solutionRequest } from "./math-solution";
import { canPlayMath, isAdminMathTester, isMathTestRun } from "./math-testing";
import type { MathRun, Prisma } from "@prisma/client";
import { z } from "zod";
import type { Tx } from "./db";
import { UserError } from "./errors";
import { EQUATION_TOPIC, EQUATION_TITLE, EQUATION_STAGES, EQUATION_SKILLS, EQUATION_ERRORS, EQUATION_TOTAL, EQUATION_DURATION, EQUATION_VERSION, equationDuration, correctEquation, equationAnswerStatus, equationPublicProblem, equationQuestionKey, generateEquationRound, type EquationAnswer, type EquationProblem, type EquationSkill } from "./equation-game";
import { EQUATION_RULES, equationOutcome, type EquationTimingSnapshot } from "./equation-rewards";

function equationSolution(p: EquationProblem,index: number) {
  const answer = p.solution.kind === "none" ? "无实数解" : p.solution.kind === "all" ? "原式定义域内的全体实数" : `x = ${p.solution.roots.join("，")}`;
  const diagnosis=p.diagnosis?.choices.find(c=>c.code===p.correctDiagnosis)?.label;
  return {index,question:p.display,steps:p.steps,answer:answer+(p.needsDomain?`；原式限制：x ≠ ${p.solution.excluded.join("、")}`:"")+(diagnosis?`；变形判断：${diagnosis}`:"")};
}
const problemsOf = (run: MathRun) => run.problems as unknown as EquationProblem[];
const answersOf = (run: MathRun) => run.answers as unknown as EquationAnswer[];
const ratesOf = (run: MathRun) => run.rateSnapshot as Record<string, number>;
type TimingRun = Pick<MathRun, "id" | "stage" | "status" | "mode" | "cursor" | "correctCount" | "startedAt" | "finishedAt" | "elapsedMs" | "rateSnapshot">;
export function equationTimingState(runs: TimingRun[], stage: number): EquationTimingSnapshot {
  const last = runs.filter(r => r.stage === stage && r.mode === "challenge" && r.status === "completed" && r.cursor === EQUATION_TOTAL && r.correctCount === EQUATION_TOTAL && r.finishedAt && r.elapsedMs !== null && r.elapsedMs >= 0 && r.elapsedMs <= equationDuration((r.rateSnapshot as Record<string, number>).equationGameVersion) && r.elapsedMs === r.finishedAt.getTime() - r.startedAt.getTime())
    .sort((a, b) => a.finishedAt!.getTime() - b.finishedAt!.getTime() || a.startedAt.getTime() - b.startedAt.getTime() || a.id.localeCompare(b.id)).at(-1);
  return { previousRunId: last?.id ?? null, previousElapsedMs: last?.elapsedMs ?? null };
}
const historyWhere = (childId: string, before?: Date, exclude?: string) => ({ childId, topicCode: EQUATION_TOPIC, mode: "challenge", status: "completed", cursor: EQUATION_TOTAL, correctCount: EQUATION_TOTAL,
  ...(before ? { finishedAt: { lte: before } } : {}), ...(exclude ? { id: { not: exclude } } : {}) });
const timingOf = (run: MathRun) => {
  const snapshot = run.factorSnapshot as EquationTimingSnapshot | null;
  if (!snapshot || ![1, EQUATION_VERSION].includes(ratesOf(run).equationGameVersion)) throw new UserError("方程挑战快照缺失或版本不正确，请联系管理员");
  return snapshot;
};
const outcomeOf = (run: MathRun, elapsed: number, correct = run.correctCount) => equationOutcome(run.cursor, correct, elapsed, run.mode, run.stage!, ratesOf(run), timingOf(run), ratesOf(run).equationGameVersion);

export function equationRunPublic(run: MathRun, now = new Date(), detail = false) {
  const problems = problemsOf(run), answers = answersOf(run), last = answers.at(-1), done = run.status !== "active";
  const elapsed = run.elapsedMs ?? now.getTime() - run.startedAt.getTime(), { score, reward, improvement } = outcomeOf(run, elapsed);
  const lastProblem = last ? problems[last.index] : null;
  return { id: run.id, stage: run.stage!, level: run.level, mode: run.mode, status: run.status, cursor: run.cursor, total: EQUATION_TOTAL, pointsPerQuestion: 2.5,
    attempted: run.attemptedCount, correct: run.correctCount, points: score.points, passed: run.status === "completed" && score.passed, eligible: !isMathTestRun(run) && run.status === "completed" && score.eligible,
    startedAt: run.startedAt.toISOString(), serverNow: now.toISOString(), elapsedMs: run.elapsedMs, durationMs: equationDuration(ratesOf(run).equationGameVersion),
    deadlineAt: run.mode === "challenge" ? new Date(run.startedAt.getTime() + equationDuration(ratesOf(run).equationGameVersion)).toISOString() : null,
    timedOut: run.mode === "challenge" && (run.status === "expired" || elapsed > equationDuration(ratesOf(run).equationGameVersion)), rulesVersion: ratesOf(run).equationGameVersion,
    rewardSubmissionId: run.rewardSubmissionId, rewardSeconds: run.status === "completed" && !isMathTestRun(run) ? reward.totalSeconds : 0,
    baseRewardSeconds: done && !isMathTestRun(run) ? reward.baseSeconds : 0, timeBonusSeconds: done && !isMathTestRun(run) ? reward.speedSeconds : 0, timeBonusUnits: done && !isMathTestRun(run) ? reward.speedUnits : 0, timeBonusStepMs: score.speedStepMs,
    improvementBonusSeconds: done && !isMathTestRun(run) ? reward.improvementBonusSeconds : 0, improvement,
    solution: solutionVisible(run) ? (problems[run.cursor] ? equationSolution(problems[run.cursor],run.cursor) : null) : null,
    current: !done && problems[run.cursor] ? equationPublicProblem(problems[run.cursor]) : null,
    last: last && lastProblem ? { index: last.index, values: last.lastValues, correct: last.correct, solved: last.solved, feedback: equationAnswerStatus(lastProblem, last.lastValues),
      ...(done ? { explanation: lastProblem.steps, solution: lastProblem.solution } : {}) } : null,
    review: detail && done ? answers.map(a => ({ ...a, problem: { ...equationPublicProblem(problems[a.index]), skill: problems[a.index].skill }, solution: problems[a.index].solution, steps: problems[a.index].steps })) : [] };
}

export async function eligibleEquationReward(tx: Tx, runId: string, childId: string, code: string) {
  const run = await tx.mathRun.findUnique({ where: { id: runId } });
  if (!run || isMathTestRun(run) || run.childId !== childId || run.topicCode !== EQUATION_TOPIC || run.mode !== "challenge" || run.status !== "completed" || !run.finishedAt) throw new UserError("只能领取自己已完成方程挑战的奖励");
  const problems = problemsOf(run), answers = answersOf(run), duration = run.finishedAt.getTime() - run.startedAt.getTime();
  if (problems.length !== EQUATION_TOTAL || run.cursor !== EQUATION_TOTAL || run.attemptedCount !== EQUATION_TOTAL || answers.length !== EQUATION_TOTAL || answers.some((a, i) => a.index !== i || a.solved !== true || !correctEquation(problems[i], a.lastValues) || a.correct !== (!a.revealed && correctEquation(problems[i], a.values)))) throw new UserError("方程答题原始记录不完整或不一致");
  const correct = answers.filter((a, i) => !a.revealed && correctEquation(problems[i], a.values)).length;
  if (correct !== run.correctCount) throw new UserError("方程成绩与首次答案不一致");
  const history = await tx.mathRun.findMany({ where: historyWhere(childId, run.startedAt, run.id) });
  const expected = equationTimingState(history, run.stage!), snapshot = timingOf(run);
  if (snapshot.previousRunId !== expected.previousRunId || snapshot.previousElapsedMs !== expected.previousElapsedMs) throw new UserError("方程提速基线与真实历史不符");
  const { score, reward, improvement } = outcomeOf(run, duration, correct);
  if (!score.eligible || code !== score.rewardCode || duration !== run.elapsedMs || ratesOf(run)[`${code}:active`] !== 1) throw new UserError("方程挑战未达到对应奖励条件");
  return { ...score, ...reward, improvement, elapsedMs: duration, level: run.level, stage: run.stage, points: score.points };
}

async function finishRun(tx: Tx, run: MathRun, now: Date, status: string) {
  const saved = await tx.mathRun.update({ where: { id: run.id }, data: { status, finishedAt: now, elapsedMs: Math.max(0, now.getTime() - run.startedAt.getTime()) } });
  if (isMathTestRun(saved)) return saved;
  const { score, reward, improvement } = outcomeOf(saved, saved.elapsedMs!);
  if (status === "completed" && score.passed) {
    await tx.mathStageProgress.upsert({ where: { childId_topicCode_stage: { childId: saved.childId, topicCode: EQUATION_TOPIC, stage: saved.stage! } }, create: { childId: saved.childId, topicCode: EQUATION_TOPIC, stage: saved.stage!, passedRunId: saved.id, passedAt: now }, update: {} });
    if (await tx.mathStageProgress.count({ where: { childId: saved.childId, topicCode: EQUATION_TOPIC } }) === 5) {
      await tx.mathTopicProgress.upsert({ where: { childId_topicCode: { childId: saved.childId, topicCode: EQUATION_TOPIC } }, create: { childId: saved.childId, topicCode: EQUATION_TOPIC, completed: true, completedAt: now, updatedById: saved.childId }, update: {} });
    }
  }
  if (status === "completed" && score.rewardCode && reward.totalSeconds > 0) {
    const payload = { runId: saved.id, total: EQUATION_TOTAL, correct: saved.correctCount, percent: score.percent, elapsedMs: saved.elapsedMs!, level: saved.level, stage: saved.stage, points: score.points, speedStepMs: score.speedStepMs, improvement, ...reward };
    const submission = await tx.submission.create({ data: { childId: saved.childId, submittedById: saved.childId, requestKey: `equation-run:${saved.id}`, ruleCode: score.rewardCode,
      payload, rateSnapshot: saved.rateSnapshot as Prisma.InputJsonValue, note: `方程与验根${EQUATION_STAGES[saved.stage! - 1].name} ${score.points}分（${saved.correctCount}/${EQUATION_TOTAL}），${Math.ceil(saved.elapsedMs! / 1000)} 秒` } });
    await tx.submissionAudit.create({ data: { submissionId: submission.id, actorId: saved.childId, action: "submitted", after: payload } });
    return tx.mathRun.update({ where: { id: saved.id }, data: { rewardSubmissionId: submission.id } });
  }
  return saved;
}
const id = z.string().min(1).max(100);
const valuesSchema = z.object({ kind: z.enum(["finite", "none", "all"]), roots: z.string().max(400), excluded: z.string().max(400), diagnosis: z.string().max(30).optional() }).strict();
export async function equationAction(tx: Tx, actor: { id: string; role: string }, childId: string, action: string, raw: unknown, now = new Date()) {
  if (action === "math.equation.progress") throw new UserError("五关满分通关后自动完成，无需手动勾选");
  if (action === "math.equation.start") {
    if (!canPlayMath(actor, childId)) throw new UserError("请使用孩子账号开始方程练习", 403);
    const p = z.object({ mode: z.enum(["practice", "challenge"]), level: z.number().int().min(1).max(5) }).strict().parse(raw);
    const active = await tx.mathRun.findFirst({ where: { childId, topicCode: EQUATION_TOPIC, status: "active" } });
    if (active) {
      if (!isAdminMathTester(actor, childId) || active.stage === p.level && active.mode === p.mode) return equationRunPublic(active, now);
      await finishRun(tx, active, now, "abandoned");
    }
    if (p.mode === "challenge" && !isAdminMathTester(actor, childId)) {
      const passed = await tx.mathStageProgress.findMany({ where: { childId, topicCode: EQUATION_TOPIC } });
      if (p.level < 5 && passed.some(s => s.stage === p.level)) throw new UserError("本关已通关，可以继续练习或挑战下一关");
      if (EQUATION_STAGES.slice(0, p.level - 1).some(s => !passed.some(p => p.stage === s.stage))) throw new UserError("请先通关前面的方程关卡");
    }
    const [previous, rules, history] = await Promise.all([
      tx.mathRun.findMany({ where: { childId, topicCode: EQUATION_TOPIC }, orderBy: { startedAt: "desc" }, take: 10 }),
      tx.rule.findMany({ where: { code: { in: EQUATION_RULES.map(r => r.code) } } }),
      tx.mathRun.findMany({ where: historyWhere(childId, now) })
    ]);
    const weakness: Partial<Record<EquationSkill, number>> = {};
    for (const run of previous) for (const a of answersOf(run)) if (!a.correct) { const skill = problemsOf(run)[a.index].skill; weakness[skill] = (weakness[skill] ?? 0) + 1; }
    const avoid = new Set(previous.filter(r => r.stage === p.level).slice(0, 3).flatMap(r => problemsOf(r).map(equationQuestionKey)));
    const questions = generateEquationRound(p.level, weakness, avoid), rateSnapshot = { ...(isAdminMathTester(actor, childId) ? { adminMathTest: 1 } : {}), equationGameVersion: EQUATION_VERSION, ...Object.fromEntries(rules.flatMap(r => [[r.code, r.rewardSeconds], [`${r.code}:active`, r.active && !r.deletedAt ? 1 : 0]])) };
    const run = await tx.mathRun.create({ data: { childId, topicCode: EQUATION_TOPIC, mode: p.mode, stage: p.level, level: p.level, startedAt: now, problems: questions as unknown as Prisma.InputJsonValue,
      rateSnapshot, factorSnapshot: equationTimingState(history, p.level) } });
    return equationRunPublic(run, now);
  }
  const submitted = action === "math.equation.answer" ? z.object({ id, index: z.number().int().min(0).max(EQUATION_TOTAL - 1), values: valuesSchema }).strict().parse(raw) : null;
  const reveal = action === "math.equation.solution" ? solutionRequest.parse(raw) : null;
  const p = submitted ?? reveal ?? z.object({ id }).strict().parse(raw);
  let run = await tx.mathRun.findUnique({ where: { id: p.id } });
  if (!run || run.childId !== childId || run.topicCode !== EQUATION_TOPIC) throw new UserError("不能访问这个方程练习", 403);
  if (action === "math.equation.get") return equationRunPublic(run, now, true);
  if (!canPlayMath(actor, childId)) throw new UserError("请使用孩子账号作答", 403);
  if (action === "math.equation.resume") {
    if (run.status === "active") return equationRunPublic(run, now);
    if (run.status !== "expired" || run.cursor >= EQUATION_TOTAL || run.mode !== "challenge" || run.rewardSubmissionId || now.getTime() <= run.startedAt.getTime() + equationDuration(ratesOf(run).equationGameVersion)) throw new UserError("只能继续未做完的超时方程挑战");
    if (await tx.mathRun.findFirst({ where: { childId, topicCode: EQUATION_TOPIC, status: "active" } })) throw new UserError("请先完成或退出当前方程练习");
    run = await tx.mathRun.update({ where: { id: run.id }, data: { status: "active", finishedAt: null, elapsedMs: null } }); return equationRunPublic(run, now);
  }
  if (action === "math.equation.abandon") { if (run.status === "active") run = await finishRun(tx, run, now, "abandoned"); return equationRunPublic(run, now, true); }
  if (reveal) { run = await recordSolutionView(tx,run,reveal.index,{values:{kind:"finite",roots:"",excluded:""},lastValues:{kind:"finite",roots:"",excluded:""},errors:[]},now); return equationRunPublic(run,now); }
  if (action !== "math.equation.answer" || !submitted) throw new UserError("未知方程操作");
  const answers = answersOf(run), previous = answers[submitted.index];
  if (submitted.index < run.cursor) {
    if (!previous || ![previous.values, previous.lastValues].some(v => JSON.stringify(v) === JSON.stringify(submitted.values))) throw new UserError("本题已完成，不能修改首次答案", 409);
    return equationRunPublic(run, now, run.status !== "active");
  }
  if (run.status !== "active") throw new UserError("本轮方程练习已结束", 409);
  if (submitted.index !== run.cursor) throw new UserError("方程答题进度已更新", 409);
  if (previous && JSON.stringify(previous.lastValues) === JSON.stringify(submitted.values)) return equationRunPublic(run, now);
  const feedback = equationAnswerStatus(problemsOf(run)[run.cursor], submitted.values), correct = feedback.correct;
  const errors = [...new Set([...(previous?.errors ?? []), ...(feedback.code ? [feedback.code] : [])])];
  const answer: EquationAnswer = previous ? { ...previous, lastValues: submitted.values, solved: correct, errors, ...(correct ? { solvedAt: now.toISOString() } : {}) }
    : { index: submitted.index, values: submitted.values, lastValues: submitted.values, correct, solved: correct, errors, answeredAt: now.toISOString(), ...(correct ? { solvedAt: now.toISOString() } : {}) };
  const updated = [...answers]; updated[run.cursor] = answer;
  run = await tx.mathRun.update({ where: { id: run.id }, data: { cursor: { increment: correct ? 1 : 0 }, attemptedCount: { increment: previous ? 0 : 1 }, correctCount: { increment: !previous && correct ? 1 : 0 }, answers: updated as unknown as Prisma.InputJsonValue } });
  if (run.cursor === EQUATION_TOTAL) run = await finishRun(tx, run, now, run.mode === "challenge" && now.getTime() > run.startedAt.getTime() + equationDuration(ratesOf(run).equationGameVersion) ? "expired" : "completed");
  return equationRunPublic(run, now, run.status !== "active");
}

export async function equationSnapshot(tx: Tx, childId: string) {
  const [progress, stages, recent, totals, active, history] = await Promise.all([
    tx.mathTopicProgress.findUnique({ where: { childId_topicCode: { childId, topicCode: EQUATION_TOPIC } } }),
    tx.mathStageProgress.findMany({ where: { childId, topicCode: EQUATION_TOPIC } }),
    tx.mathRun.findMany({ where: { childId, topicCode: EQUATION_TOPIC }, orderBy: { startedAt: "desc" }, take: 30 }),
    tx.mathRun.aggregate({ where: { childId, topicCode: EQUATION_TOPIC }, _sum: { attemptedCount: true, correctCount: true }, _count: { _all: true } }),
    tx.mathRun.findFirst({ where: { childId, topicCode: EQUATION_TOPIC, status: "active" } }),
    tx.mathRun.findMany({ where: historyWhere(childId) })
  ]);
  const valid = history.filter(r => r.elapsedMs !== null && r.finishedAt && r.elapsedMs === r.finishedAt.getTime() - r.startedAt.getTime() && r.elapsedMs >= 0 && r.elapsedMs <= equationDuration((r.rateSnapshot as Record<string, number>).equationGameVersion));
  const skills = Object.entries(EQUATION_SKILLS).map(([code, name]) => {
    const answers = recent.flatMap(r => answersOf(r).filter(a => problemsOf(r)[a.index].skill === code));
    return { code, name, total: answers.length, correct: answers.filter(a => a.correct).length };
  });
  const errors = Object.entries(EQUATION_ERRORS).map(([code, name]) => ({ code, name, count: recent.flatMap(answersOf).filter(a => a.errors.includes(code as keyof typeof EQUATION_ERRORS)).length }));
  return { title: EQUATION_TITLE, durationMs: EQUATION_DURATION, completed: progress?.completed ?? false, completedAt: progress?.completedAt?.toISOString() ?? null,
    stages: EQUATION_STAGES.map(s => ({ ...s, passed: stages.some(p => p.stage === s.stage), passedAt: stages.find(p => p.stage === s.stage)?.passedAt.toISOString() ?? null,
      unlocked: EQUATION_STAGES.slice(0, s.stage - 1).every(s => stages.some(p => p.stage === s.stage)), repeatable: s.stage === 5, ...equationTimingState(history, s.stage) })),
    active: active ? equationRunPublic(active) : null,
    recent: recent.filter(r => r.status !== "active").map(r => ({ id: r.id, stage: r.stage!, level: r.level, mode: r.mode, status: r.status, points: r.correctCount * 2.5, attempted: r.attemptedCount, correct: r.correctCount, elapsedMs: r.elapsedMs, startedAt: r.startedAt.toISOString() })),
    stats: { passedStages: stages.length, rounds: totals._count._all, total: totals._sum.attemptedCount ?? 0, correct: totals._sum.correctCount ?? 0, bestPerfectMs: valid.length ? Math.min(...valid.map(r => r.elapsedMs!)) : null }, skills, errors };
}
export type PublicEquationRun = ReturnType<typeof equationRunPublic>;
