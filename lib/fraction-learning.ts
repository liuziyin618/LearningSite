import { recordSolutionView, solutionVisible, solutionRequest } from "./math-solution";
import { canPlayMath, isAdminMathTester, isMathTestRun } from "./math-testing";
import type { MathRun, Prisma } from "@prisma/client";
import { z } from "zod";
import type { Tx } from "./db";
import { UserError } from "./errors";
import { fractionExpressionText, correctFraction, fractionQuestionKey, fractionAnswerStatus, fractionExplanation, generateFractionRound, FRACTION_RULES, FRACTION_STAGES, FRACTION_TOPIC, FRACTION_TITLE, type FractionSkill, type FractionAnswer, type FractionProblem } from "./fraction-game";
import { fractionOutcome, fractionTimingState, type FractionTimingSnapshot } from "./fraction-progression";
const TOTAL = 50, DURATION = 600000;

const id = z.string().min(1).max(100);
const answersOf = (run: MathRun) => run.answers as unknown as FractionAnswer[];
const problemsOf = (run: MathRun) => run.problems as unknown as FractionProblem[];
const ratesOf = (run: MathRun) => run.rateSnapshot as Record<string, number>;
const versionOf = (run: MathRun) => ratesOf(run).fractionGameVersion ?? 1;
const publicProblem = ({ answer: _private, ...problem }: FractionProblem) => problem;
const explanation = fractionExplanation;
const perfectWhere = (childId: string) => ({ childId, topicCode: FRACTION_TOPIC, mode: "challenge", status: "completed", cursor: 50, correctCount: 50, elapsedMs: { gte: 0, lte: DURATION } });

const timingOf = (run: MathRun) => run.factorSnapshot as FractionTimingSnapshot | null;
const outcomeOf = (run: MathRun, elapsed: number, correct = run.correctCount) => {
  if (versionOf(run) >= 2 && !timingOf(run)) throw new UserError("挑战计时快照缺失，请联系管理员");
  return fractionOutcome(run.cursor, correct, elapsed, run.mode, versionOf(run), run.stage ?? 1, ratesOf(run), timingOf(run));
};
const historyWhere = (childId: string, before?: Date, exclude?: string) => ({ ...perfectWhere(childId),
  ...(before ? { finishedAt: { lte: before } } : {}), ...(exclude ? { id: { not: exclude } } : {}) });
const historySelect = { id: true, stage: true, mode: true, status: true, cursor: true, correctCount: true, elapsedMs: true, startedAt: true, finishedAt: true } as const;

export function fractionRunPublic(run: MathRun, now = new Date(), detail = false) {
  const problems = problemsOf(run), answers = answersOf(run), last = answers.at(-1), done = run.status !== "active";
  const problem = problems[run.cursor], lastProblem = last ? problems[last.index] : null;
  const elapsed = run.elapsedMs ?? now.getTime() - run.startedAt.getTime();
  const { score, reward, improvement } = outcomeOf(run, elapsed);
  const durationMs = DURATION;
  const timedOut = run.mode === "challenge" && (run.status === "expired" || elapsed > durationMs);
  return { id: run.id, mode: run.mode, level: run.level, stage: run.stage, status: run.status, cursor: run.cursor, total: TOTAL, rulesVersion: versionOf(run), durationMs, timedOut,
    correct: run.correctCount, points: score.points, passed: done && run.status === "completed" && score.passed, attempted: run.attemptedCount, startedAt: run.startedAt.toISOString(), serverNow: now.toISOString(),
    deadlineAt: run.mode === "challenge" ? new Date(run.startedAt.getTime() + DURATION).toISOString() : null,
    elapsedMs: run.elapsedMs, rewardSubmissionId: run.rewardSubmissionId, eligible: !isMathTestRun(run) && done && score.eligible, improvement,
    rewardSeconds: done && !isMathTestRun(run) ? reward.totalSeconds : 0, baseRewardSeconds: done && !isMathTestRun(run) ? reward.baseSeconds : 0, timeBonusSeconds: done && !isMathTestRun(run) ? reward.speedSeconds : 0, improvementBonusSeconds: done && !isMathTestRun(run) ? reward.improvementBonusSeconds : 0, timeBonusUnits: done && !isMathTestRun(run) ? reward.speedUnits : 0, timeBonusStepMs: score.speedStepMs,
    solution: solutionVisible(run) ? (problem ? { index:run.cursor, question:fractionExpressionText(problem.expression), steps:explanation(problem).steps, answer:explanation(problem).expression } : null) : null,
    current: !done && problem ? publicProblem(problem) : null,
    last: last && lastProblem ? { ...last, message: fractionAnswerStatus(lastProblem, last.lastValues ?? last.values).message, solved: last.solved !== false, problem: publicProblem(lastProblem), explanation: done || last.solved ? explanation(lastProblem) : null } : null,
    review: detail && done ? answers.map(answer => ({ ...answer, solved: answer.solved !== false, problem: publicProblem(problems[answer.index]), explanation: explanation(problems[answer.index]) })) : [] };
}

// 审批重新核对服务器保存的全部原始答案和计时，不信任客户端或审批表单中的分数。
export async function eligibleFractionReward(tx: Tx, runId: string, childId: string, code: string) {
  const run = await tx.mathRun.findUnique({ where: { id: runId } });
  if (!run || isMathTestRun(run) || run.childId !== childId || run.topicCode !== FRACTION_TOPIC || run.mode !== "challenge" || run.status !== "completed" || !run.finishedAt) throw new UserError("只能领取自己已完成挑战的奖励");
  const problems = problemsOf(run), answers = answersOf(run), duration = run.finishedAt.getTime() - run.startedAt.getTime();
  if (problems.length !== TOTAL || run.cursor !== TOTAL || answers.length !== TOTAL || answers.some((a, i) => a.index !== i || a.solved === false || !correctFraction(problems[i], a.lastValues ?? a.values))) throw new UserError("挑战答题记录不完整");
  const correct = answers.filter((a, i) => !a.revealed && correctFraction(problems[i], a.values)).length;
  if (versionOf(run) >= 2) {
    const history = await tx.mathRun.findMany({ where: historyWhere(childId, run.startedAt, run.id), select: historySelect });
    const expected = fractionTimingState(history, run.stage!), snapshot = timingOf(run);
    if (!snapshot || snapshot.previousRunId !== expected.previousRunId || snapshot.previousElapsedMs !== expected.previousElapsedMs) throw new UserError("挑战提速基线与历史记录不符");
  }
  const { score, reward, improvement } = outcomeOf(run, duration, correct);
  if (!score.eligible || code !== score.rewardCode || duration !== run.elapsedMs || ratesOf(run)[`${code}:active`] !== 1) throw new UserError("挑战未达到对应奖励条件");
  return { ...score, ...reward, improvement, elapsedMs: duration, level: run.level, stage: run.stage, points: score.points };
}

async function finishRun(tx: Tx, run: MathRun, now: Date, status: string) {
  const saved = await tx.mathRun.update({ where: { id: run.id }, data: { status, finishedAt: now, elapsedMs: Math.max(0, now.getTime() - run.startedAt.getTime()) } });
  if (isMathTestRun(saved)) return saved;
  const { score, reward, improvement } = outcomeOf(saved, saved.elapsedMs!);
  if (status === "completed" && score.passed && saved.stage) {
    await tx.mathStageProgress.upsert({ where: { childId_topicCode_stage: { childId: saved.childId, topicCode: FRACTION_TOPIC, stage: saved.stage } },
      create: { childId: saved.childId, topicCode: FRACTION_TOPIC, stage: saved.stage, passedRunId: saved.id, passedAt: now }, update: {} });
    const passedStages = await tx.mathStageProgress.count({ where: { childId: saved.childId, topicCode: FRACTION_TOPIC } });
    if (passedStages === 5) {
      const progress = await tx.mathTopicProgress.findUnique({ where: { childId_topicCode: { childId: saved.childId, topicCode: FRACTION_TOPIC } } });
      if (!progress?.completed) await tx.mathTopicProgress.upsert({ where: { childId_topicCode: { childId: saved.childId, topicCode: FRACTION_TOPIC } },
        create: { childId: saved.childId, topicCode: FRACTION_TOPIC, completed: true, completedAt: now, updatedById: saved.childId },
        update: { completed: true, completedAt: now, updatedById: saved.childId } });
    }
  }
  if (status === "completed" && score.rewardCode && reward.totalSeconds > 0) {
    const payload = { runId: saved.id, total: saved.cursor, correct: saved.correctCount, percent: score.percent, elapsedMs: saved.elapsedMs!, level: saved.level, stage: saved.stage, points: score.points, speedStepMs: score.speedStepMs, improvement, ...reward };
    const submission = await tx.submission.create({ data: { childId: saved.childId, submittedById: saved.childId,
      requestKey: `fraction-run:${saved.id}`, ruleCode: score.rewardCode, payload, rateSnapshot: saved.rateSnapshot as Prisma.InputJsonValue,
      note: `分式化简${saved.stage ? FRACTION_STAGES[saved.stage - 1].name : "挑战"} ${score.points}分（${saved.correctCount}/50），${Math.ceil(saved.elapsedMs! / 1000)} 秒` } });
    await tx.submissionAudit.create({ data: { submissionId: submission.id, actorId: saved.childId, action: "submitted", after: payload } });
    return tx.mathRun.update({ where: { id: saved.id }, data: { rewardSubmissionId: submission.id } });
  }
  return saved;
}

export async function fractionAction(tx: Tx, actor: { id: string; role: string }, childId: string, action: string, raw: unknown, now = new Date()) {
  if (action === "math.fraction.progress") throw new UserError("课题在依次闯过五关后自动完成，无需手动勾选");
  if (action === "math.fraction.start") {
    if (!canPlayMath(actor, childId)) throw new UserError("请使用孩子账号开始练习", 403);
    const p = z.object({ mode: z.enum(["practice", "challenge"]), level: z.number().int().min(1).max(5) }).strict().parse(raw);
    const active = await tx.mathRun.findFirst({ where: { childId, topicCode: FRACTION_TOPIC, status: "active" } });
    if (active) {
      if (!isAdminMathTester(actor, childId) || active.stage === p.level && active.mode === p.mode) return fractionRunPublic(active, now);
      await finishRun(tx, active, now, "abandoned");
    }
    if (p.mode === "challenge" && !isAdminMathTester(actor, childId)) {
      const passed = await tx.mathStageProgress.findMany({ where: { childId, topicCode: FRACTION_TOPIC } });
      if (p.level < 5 && passed.some(s => s.stage === p.level)) throw new UserError("本关已通关，不能重复挑战；可以继续学习练习或挑战下一关");
      if (FRACTION_STAGES.slice(0, p.level - 1).some(s => !passed.some(progress => progress.stage === s.stage))) throw new UserError("请先通关前面的关卡，再挑战这一关");
    }
    const [previous, rules, history] = await Promise.all([
      tx.mathRun.findMany({ where: { childId, topicCode: FRACTION_TOPIC }, orderBy: { startedAt: "desc" }, take: 10 }),
      tx.rule.findMany({ where: { code: { in: FRACTION_RULES.map(r => r.code) } } }),
      tx.mathRun.findMany({ where: historyWhere(childId, now), select: historySelect })
    ]);
    const weakness: Partial<Record<FractionSkill, number>> = {};
    for (const run of previous) for (const answer of answersOf(run)) if (!answer.correct) { const skill = problemsOf(run)[answer.index].skill; weakness[skill] = (weakness[skill] ?? 0) + 1; }
    const recentSets = previous.filter(r => r.level === p.level).slice(0, 3).map(r => new Set(problemsOf(r).map(fractionQuestionKey)));
    const avoid = new Set(recentSets.flatMap(keys => [...keys]));
    let questions: FractionProblem[] = [];
    for (let attempt = 0; attempt < 4; attempt++) {
      questions = generateFractionRound(p.level, weakness, avoid);
      if (!recentSets.some(keys => questions.every(q => keys.has(fractionQuestionKey(q))))) break;
      if (attempt === 3) throw new UserError("暂时未生成新的题组，请重新开始");
    }
    const rateSnapshot = { ...Object.fromEntries(rules.flatMap(r => [[r.code, r.rewardSeconds], [`${r.code}:active`, r.active && !r.deletedAt ? 1 : 0]])), fractionGameVersion: 2, ...(isAdminMathTester(actor, childId) ? { adminMathTest: 1 } : {}) };
    const run = await tx.mathRun.create({ data: { childId, topicCode: FRACTION_TOPIC, mode: p.mode, level: p.level, stage: p.level,
      startedAt: now, problems: questions as unknown as Prisma.InputJsonValue, rateSnapshot, factorSnapshot: fractionTimingState(history, p.level) } });
    return fractionRunPublic(run, now);
  }
  const submitted = action === "math.fraction.answer" ? z.object({ id, index: z.number().int().min(0).max(49), values: z.tuple([z.string().max(120), z.string().max(120)]) }).strict().parse(raw) : null;
  const reveal = action === "math.fraction.solution" ? solutionRequest.parse(raw) : null;
  const p = submitted ?? reveal ?? z.object({ id }).strict().parse(raw);
  let run = await tx.mathRun.findUnique({ where: { id: p.id } });
  if (!run || run.childId !== childId || run.topicCode !== FRACTION_TOPIC) throw new UserError("不能访问这个数学练习", 403);
  if (action === "math.fraction.get") return fractionRunPublic(run, now, true);
  if (!canPlayMath(actor, childId)) throw new UserError("请使用孩子账号完成练习", 403);
  if (action === "math.fraction.resume") {
    if (run.status === "active") return fractionRunPublic(run, now);
    if (run.status !== "expired" || run.cursor >= TOTAL || run.mode !== "challenge" || run.rewardSubmissionId || now.getTime() <= run.startedAt.getTime() + DURATION) throw new UserError("只能继续尚未做完的超时挑战");
    if (await tx.mathRun.findFirst({ where: { childId, topicCode: FRACTION_TOPIC, status: "active" } })) throw new UserError("请先完成或退出当前一轮，再继续这次超时答题");
    run = await tx.mathRun.update({ where: { id: run.id }, data: { status: "active", finishedAt: null, elapsedMs: null } });
    return fractionRunPublic(run, now);
  }
  if (action === "math.fraction.abandon") {
    if (run.status === "active") run = await finishRun(tx, run, now, "abandoned");
    return fractionRunPublic(run, now, true);
  }
  if (reveal) { run = await recordSolutionView(tx,run,reveal.index,{values:["",""],lastValues:["",""]},now); return fractionRunPublic(run,now); }
  if (action !== "math.fraction.answer" || !submitted) throw new UserError("未知数学操作");
  const answers = answersOf(run);
  if (submitted.index < run.cursor) {
    const previous = answers[submitted.index];
    if (!previous || ![previous.values, previous.lastValues].some(f => JSON.stringify(f) === JSON.stringify(submitted.values))) throw new UserError("本题已完成，不能修改首次答案", 409);
    return fractionRunPublic(run, now, run.status !== "active");
  }
  if (run.status !== "active") throw new UserError("本轮练习已结束", 409);
  if (submitted.index !== run.cursor) throw new UserError("答题进度已更新，请继续当前题", 409);
  const correct = correctFraction(problemsOf(run)[run.cursor], submitted.values);
  const previous = answers[run.cursor];
  if (previous && JSON.stringify(previous.lastValues ?? previous.values) === JSON.stringify(submitted.values)) return fractionRunPublic(run, now);
  const answer: FractionAnswer = previous ? { ...previous, lastValues: submitted.values, solved: correct, ...(correct ? { solvedAt: now.toISOString() } : {}) }
    : { index: submitted.index, values: submitted.values, lastValues: submitted.values, correct, solved: correct, answeredAt: now.toISOString(), ...(correct ? { solvedAt: now.toISOString() } : {}) };
  const updatedAnswers = [...answers]; updatedAnswers[run.cursor] = answer;
  run = await tx.mathRun.update({ where: { id: run.id }, data: { cursor: { increment: correct ? 1 : 0 }, attemptedCount: { increment: previous ? 0 : 1 },
    correctCount: { increment: !previous && correct ? 1 : 0 }, answers: updatedAnswers as unknown as Prisma.InputJsonValue } });
  if (run.cursor === TOTAL) run = await finishRun(tx, run, now, run.mode === "challenge" && now.getTime() > run.startedAt.getTime() + DURATION ? "expired" : "completed");
  return fractionRunPublic(run, now, run.status !== "active");
}


export async function fractionSnapshot(tx: Tx, childId: string) {
  const [progress, recent, totals, best, stageProgress, active, history] = await Promise.all([
    tx.mathTopicProgress.findUnique({ where: { childId_topicCode: { childId, topicCode: FRACTION_TOPIC } } }),
    tx.mathRun.findMany({ where: { childId, topicCode: FRACTION_TOPIC }, orderBy: { startedAt: "desc" }, take: 30 }),
    tx.mathRun.aggregate({ where: { childId, topicCode: FRACTION_TOPIC }, _sum: { attemptedCount: true, correctCount: true }, _count: { _all: true } }),
    tx.mathRun.findFirst({ where: perfectWhere(childId), orderBy: { elapsedMs: "asc" }, select: { elapsedMs: true } }),
    tx.mathStageProgress.findMany({ where: { childId, topicCode: FRACTION_TOPIC } }),
    tx.mathRun.findFirst({ where: { childId, topicCode: FRACTION_TOPIC, status: "active" } }),
    tx.mathRun.findMany({ where: historyWhere(childId), select: historySelect })
  ]);
  const stages = FRACTION_STAGES.map(s => {
    const passed = stageProgress.find(p => p.stage === s.stage);
    return { ...s, previousElapsedMs: fractionTimingState(history, s.stage).previousElapsedMs, passed: !!passed, passedAt: passed?.passedAt.toISOString() ?? null, unlocked: FRACTION_STAGES.slice(0, s.stage - 1).every(previous => stageProgress.some(p => p.stage === previous.stage)), repeatable: s.stage === 5 };
  });
  return { title: FRACTION_TITLE, completed: progress?.completed ?? false, completedAt: progress?.completedAt?.toISOString() ?? null, stages,
    active: active ? fractionRunPublic(active) : null,
    recent: recent.filter(r => r.status !== "active").map(r => fractionRunPublic(r)),
    stats: { passedStages: stageProgress.length, rounds: totals._count._all, total: totals._sum.attemptedCount ?? 0, correct: totals._sum.correctCount ?? 0, bestPerfectMs: best?.elapsedMs ?? null }
  };
}
export type PublicFractionRun = ReturnType<typeof fractionRunPublic>;
