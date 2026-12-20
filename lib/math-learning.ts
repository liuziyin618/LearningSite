import { recordSolutionView, solutionVisible, solutionRequest } from "./math-solution";
import { validLinearFactor } from "./factor-symbolic";
import { advancedKindLabel } from "./factor-advanced";
import { canPlayMath, isAdminMathTester, isMathTestRun } from "./math-testing";
import type { MathRun, Prisma } from "@prisma/client";
import { z } from "zod";
import type { Tx } from "./db";
import { fractionAction, fractionSnapshot } from "./fraction-learning";
import { curriculumAction, curriculumSnapshot } from "./curriculum-learning";
import { equationAction, equationSnapshot } from "./equation-learning";
import { UserError } from "./errors";
import { polynomial, correctFactors, factorQuestionKey, factorExplanation, factorScore, factorDuration, factorRewardBreakdown, generateFactorRound, validScalar, FACTOR_STAGES, FACTOR_STAGE_RULES, FACTOR_SPEED_RULES, FACTOR_REPEAT_RULES, FACTOR_REPEAT_INCREMENT, stageImprovementRule, FACTOR_SKILLS, FACTOR_TOPIC, FACTOR_VERSION, factorTotal, factorRoundConfig, type FactorAnswer, type FactorProblem, type FactorSkill } from "./factor-game";

import { factorOutcome, factorTimingState, factorUnlockTarget, type FactorTimingSnapshot } from "./factor-progression";

export const MATH_TOPICS = [{ code: FACTOR_TOPIC, title: "因式分解", description: "十字交叉为核心，配合完全平方公式与平方差，练准、练快、练熟。" }];
const id = z.string().min(1).max(100);
const answersOf = (run: MathRun) => run.answers as unknown as FactorAnswer[];
const problemsOf = (run: MathRun) => run.problems as unknown as FactorProblem[];
const ratesOf = (run: MathRun) => run.rateSnapshot as Record<string, number>;
const versionOf = (run: MathRun) => ratesOf(run).factorGameVersion ?? 1;
const totalOf = (run: MathRun) => factorTotal(versionOf(run), run.stage ?? 1);
const publicProblem = ({ factors: _private, ...problem }: FactorProblem) => problem;

const timingOf = (run: MathRun) => run.factorSnapshot as FactorTimingSnapshot | null;
const outcomeOf = (run: MathRun, elapsed: number, correct = run.correctCount) => {
  if (versionOf(run) >= 6 && !timingOf(run)) throw new UserError("挑战计时快照缺失，请联系管理员");
  return factorOutcome(run.cursor, correct, elapsed, run.mode, versionOf(run), run.stage ?? 1, ratesOf(run), timingOf(run));
};
const historyWhere = (childId: string, before?: Date, exclude?: string) => ({ childId, topicCode: FACTOR_TOPIC, mode: "challenge", status: "completed", OR: [{ cursor: 50, correctCount: 50 }, { cursor: 40, correctCount: 40 }, { cursor: 25, correctCount: 25 }],
  ...(before ? { finishedAt: { lte: before } } : {}), ...(exclude ? { id: { not: exclude } } : {}) });
const historySelect = { id: true, stage: true, mode: true, status: true, cursor: true, correctCount: true, elapsedMs: true, startedAt: true, finishedAt: true, rateSnapshot: true } as const;

export function mathRunPublic(run: MathRun, now = new Date(), detail = false, previewIndex?: number) {
  const problems = problemsOf(run), answers = answersOf(run), last = answers.at(-1), done = run.status !== "active", rewardCancelled = ratesOf(run).factorRewardCancelled === 1;
  const displayIndex = isMathTestRun(run) && previewIndex !== undefined ? previewIndex : run.cursor;
  const problem = problems[displayIndex], lastProblem = last ? problems[last.index] : null;
  const elapsed = run.elapsedMs ?? now.getTime() - run.startedAt.getTime();
  const { score, reward, improvement } = outcomeOf(run, elapsed);
  const durationMs = factorDuration(versionOf(run), run.stage ?? 1), total = totalOf(run);
  const timedOut = run.mode === "challenge" && (run.status === "expired" || elapsed > durationMs);
  return { rewardCancelled, progressReset: Boolean(ratesOf(run).factorProgressResetAt), previewIndex: displayIndex, questionMenu: isMathTestRun(run) ? problems.map((p,index)=>({index,label:p.form?.structured ? advancedKindLabel(p.form.structured) : FACTOR_SKILLS[p.skill]})) : null, advanced: versionOf(run) >= 14 && (run.stage ?? 1) >= 4, methodSummary: factorRoundConfig(versionOf(run),run.stage ?? 1).description, id: run.id, mode: run.mode, level: run.level, stage: run.stage, status: run.status, cursor: run.cursor, total, pointsPerQuestion: 100 / total, crossMin: factorRoundConfig(versionOf(run), run.stage ?? 1).crossMin, crossMax: factorRoundConfig(versionOf(run), run.stage ?? 1).crossMax, rulesVersion: versionOf(run), durationMs, timedOut,
    correct: run.correctCount, points: score.points, passed: done && run.status === "completed" && score.passed, attempted: run.attemptedCount, startedAt: run.startedAt.toISOString(), serverNow: now.toISOString(),
    deadlineAt: run.mode === "challenge" ? new Date(run.startedAt.getTime() + factorDuration(versionOf(run), run.stage ?? 1)).toISOString() : null,
    elapsedMs: run.elapsedMs, rewardSubmissionId: run.rewardSubmissionId, eligible: !isMathTestRun(run) && !rewardCancelled && done && score.eligible, improvement,
    rewardSeconds: done && !isMathTestRun(run) && !rewardCancelled ? reward.totalSeconds : 0, baseRewardSeconds: done && !isMathTestRun(run) && !rewardCancelled ? reward.baseSeconds : 0, timeBonusSeconds: done && !isMathTestRun(run) && !rewardCancelled ? reward.speedSeconds : 0, improvementBonusSeconds: done && !isMathTestRun(run) && !rewardCancelled ? reward.improvementBonusSeconds : 0, timeBonusUnits: done && !isMathTestRun(run) && !rewardCancelled ? reward.speedUnits : 0, timeBonusStepMs: score.speedStepMs,
    solution: solutionVisible(run) && displayIndex === run.cursor ? (problem ? { index:run.cursor, question:polynomial(problem.a,problem.b,problem.c,problem.form), steps:factorExplanation(problem).steps, answer:factorExplanation(problem).expression } : null) : null,
    current: !done && problem ? publicProblem(problem) : null,
    last: last && lastProblem ? { ...last, solved: last.solved !== false, problem: publicProblem(lastProblem), explanation: factorExplanation(lastProblem) } : null,
    review: detail && done ? answers.map(answer => ({ ...answer, solved: answer.solved !== false, problem: publicProblem(problems[answer.index]), explanation: factorExplanation(problems[answer.index]) })) : [] };
}

// 审批重新核对服务器保存的全部原始答案和计时，不信任客户端或审批表单中的分数。
export async function eligibleFactorReward(tx: Tx, runId: string, childId: string, code: string) {
  const run = await tx.mathRun.findUnique({ where: { id: runId } });
  if (!run || isMathTestRun(run) || run.topicCode !== FACTOR_TOPIC || run.childId !== childId || run.mode !== "challenge" || run.status !== "completed" || !run.finishedAt) throw new UserError("只能领取自己已完成挑战的奖励");
  if (ratesOf(run).factorRewardCancelled === 1) throw new UserError("这次挑战奖励已按要求取消，不能重新申请；请重新挑战第四关");
  const problems = problemsOf(run), answers = answersOf(run), duration = run.finishedAt.getTime() - run.startedAt.getTime();
  if (problems.length !== totalOf(run) || run.cursor !== totalOf(run) || answers.length !== totalOf(run) || answers.some((a, i) => a.index !== i || a.solved === false)) throw new UserError("挑战答题记录不完整");
  const correct = answers.filter((a, i) => !a.revealed && correctFactors(problems[i], a.factors)).length;
  if (versionOf(run) >= 6) {
    const history = await tx.mathRun.findMany({ where: historyWhere(childId, run.startedAt, run.id), select: historySelect });
    const expected = factorTimingState(history, run.stage!, run.startedAt);
    const snapshot = timingOf(run);
    if (!snapshot || snapshot.previousRunId !== expected.previousRunId || snapshot.previousElapsedMs !== expected.previousElapsedMs || snapshot.stage5Boosts !== expected.stage5Boosts) throw new UserError("挑战提速基线与历史记录不符");
  }
  const { score, reward, improvement } = outcomeOf(run, duration, correct);
  if (!score.eligible || code !== score.rewardCode || duration !== run.elapsedMs || ratesOf(run)[`${code}:active`] !== 1) throw new UserError("挑战未达到对应奖励条件");
  return { ...score, ...reward, improvement, elapsedMs: duration, level: run.level, stage: run.stage, points: score.points };
}

async function finishRun(tx: Tx, run: MathRun, now: Date, status: string) {
  const saved = await tx.mathRun.update({ where: { id: run.id }, data: { status, finishedAt: now, elapsedMs: Math.max(0, now.getTime() - run.startedAt.getTime()) } });
  if (isMathTestRun(saved)) return saved;
  const { score, reward, improvement } = outcomeOf(saved, saved.elapsedMs!);
  if (status === "completed" && versionOf(saved) >= 3 && score.passed && saved.stage) {
    await tx.mathStageProgress.upsert({ where: { childId_topicCode_stage: { childId: saved.childId, topicCode: FACTOR_TOPIC, stage: saved.stage } },
      create: { childId: saved.childId, topicCode: FACTOR_TOPIC, stage: saved.stage, passedRunId: saved.id, passedAt: now }, update: {} });
    const passedStages = await tx.mathStageProgress.count({ where: { childId: saved.childId, topicCode: FACTOR_TOPIC } });
    if (passedStages === 5) {
      const progress = await tx.mathTopicProgress.findUnique({ where: { childId_topicCode: { childId: saved.childId, topicCode: FACTOR_TOPIC } } });
      if (!progress?.completed) await tx.mathTopicProgress.upsert({ where: { childId_topicCode: { childId: saved.childId, topicCode: FACTOR_TOPIC } },
        create: { childId: saved.childId, topicCode: FACTOR_TOPIC, completed: true, completedAt: now, updatedById: saved.childId },
        update: { completed: true, completedAt: now, updatedById: saved.childId } });
    }
  }
  if (status === "completed" && score.rewardCode && reward.totalSeconds > 0) {
    const payload = { runId: saved.id, total: saved.cursor, correct: saved.correctCount, percent: score.percent, elapsedMs: saved.elapsedMs!, level: saved.level, stage: saved.stage, points: score.points, speedStepMs: score.speedStepMs, improvement, ...reward };
    const submission = await tx.submission.create({ data: { childId: saved.childId, submittedById: saved.childId,
      requestKey: `factor-run:${saved.id}`, ruleCode: score.rewardCode, payload, rateSnapshot: saved.rateSnapshot as Prisma.InputJsonValue,
      note: `因式分解${saved.stage ? FACTOR_STAGES[saved.stage - 1].name : "挑战"} ${score.points}分（${saved.correctCount}/${totalOf(saved)}），${Math.ceil(saved.elapsedMs! / 1000)} 秒` } });
    await tx.submissionAudit.create({ data: { submissionId: submission.id, actorId: saved.childId, action: "submitted", after: payload } });
    return tx.mathRun.update({ where: { id: saved.id }, data: { rewardSubmissionId: submission.id } });
  }
  return saved;
}

export async function mathAction(tx: Tx, actor: { id: string; role: string }, childId: string, action: string, raw: unknown, now = new Date()) {
  if (action.startsWith("math.curriculum.")) return curriculumAction(tx, actor, childId, action, raw, now);
  if (action.startsWith("math.equation.")) return equationAction(tx, actor, childId, action, raw, now);
  if (action.startsWith("math.fraction.")) return fractionAction(tx, actor, childId, action, raw, now);
  if (action === "math.progress") throw new UserError("课题在依次闯过五关后自动完成，无需手动勾选");
  if (action === "math.start") {
    if (!canPlayMath(actor, childId)) throw new UserError("请使用孩子账号开始练习", 403);
    const p = z.object({ mode: z.enum(["practice", "challenge"]), level: z.number().int().min(1).max(5) }).strict().parse(raw);
    const active = await tx.mathRun.findFirst({ where: { childId, topicCode: FACTOR_TOPIC, status: "active" } });
    if (active) {
      if (!isAdminMathTester(actor, childId) || active.stage === p.level && active.mode === p.mode) return mathRunPublic(active, now);
      await finishRun(tx, active, now, "abandoned");
    }
    const [history, previous, rules] = await Promise.all([
      tx.mathRun.findMany({ where: historyWhere(childId, now), select: historySelect }),
      tx.mathRun.findMany({ where: { childId, topicCode: FACTOR_TOPIC }, orderBy: { startedAt: "desc" }, take: 10 }),
      tx.rule.findMany({ where: { code: { in: [...FACTOR_STAGE_RULES, ...FACTOR_SPEED_RULES, ...FACTOR_REPEAT_RULES].map(r => r.code) } } })
    ]);
    if (!isAdminMathTester(actor, childId) && p.mode === "challenge" && FACTOR_STAGES.slice(0, p.level - 1).some(s => {
      const best = factorTimingState(history, s.stage, now).bestMs;
      return best === null || best > factorUnlockTarget(s.stage)!;
    })) throw new UserError("请先通关前面的关卡，并分别在6分钟、8分钟、9分钟、9分30秒内满分完成，再挑战这一关");
    const timing = factorTimingState(history, p.level, now);
    const factorSnapshot: FactorTimingSnapshot = { previousRunId: timing.previousRunId, previousElapsedMs: timing.previousElapsedMs, stage5Boosts: timing.stage5Boosts };
    const weakness: Partial<Record<FactorSkill, number>> = {};
    for (const run of previous) for (const answer of answersOf(run)) if (!answer.correct) { const skill = problemsOf(run)[answer.index].skill; weakness[skill] = (weakness[skill] ?? 0) + 1; }
    const recentSets = previous.filter(r => r.level === p.level).slice(0, 3).map(r => new Set(problemsOf(r).map(factorQuestionKey)));
    const avoid = new Set(recentSets.flatMap(keys => [...keys]));
    let questions: FactorProblem[] = [];
    for (let attempt = 0; attempt < 4; attempt++) {
      questions = generateFactorRound(p.level, weakness, Math.random, avoid, FACTOR_VERSION);
      if (!recentSets.some(keys => questions.every(q => keys.has(factorQuestionKey(q))))) break;
      if (attempt === 3) throw new UserError("暂时未生成新的题组，请重新开始");
    }
    const rateSnapshot = { ...Object.fromEntries(rules.flatMap(r => [[r.code, r.rewardSeconds], [`${r.code}:active`, r.active && !r.deletedAt ? 1 : 0]])), factorGameVersion: FACTOR_VERSION, ...(isAdminMathTester(actor, childId) ? { adminMathTest: 1 } : {}) };
    const run = await tx.mathRun.create({ data: { childId, topicCode: FACTOR_TOPIC, mode: p.mode, level: p.level, stage: p.level,
      startedAt: now, problems: questions as unknown as Prisma.InputJsonValue, rateSnapshot, factorSnapshot } });
    return mathRunPublic(run, now);
  }
  const submitted = action === "math.answer" ? z.object({ id, index: z.number().int().min(0).max(49), factors: z.tuple([z.union([z.number().int().min(-10000).max(10000), z.string().max(80)]).refine(v=>validScalar(v)||validLinearFactor(v), "请输入有效的系数或一次因式"), z.union([z.number().int().min(-10000).max(10000), z.string().max(80)]).refine(v=>validScalar(v)||validLinearFactor(v), "请输入有效的系数或一次因式"), z.union([z.number().int().min(-10000).max(10000), z.string().max(80)]).refine(v=>validScalar(v)||validLinearFactor(v), "请输入有效的系数或一次因式"), z.union([z.number().int().min(-10000).max(10000), z.string().max(80)]).refine(v=>validScalar(v)||validLinearFactor(v), "请输入有效的系数或一次因式")]) }).strict().parse(raw) : null;
  const jump = action === "math.jump" ? z.object({id,index:z.number().int().min(0).max(49)}).strict().parse(raw) : null;
  const reveal = action === "math.solution" ? solutionRequest.parse(raw) : null;
  const p = submitted ?? reveal ?? jump ?? z.object({ id }).strict().parse(raw);
  let run = await tx.mathRun.findUnique({ where: { id: p.id } });
  if (!run || run.topicCode !== FACTOR_TOPIC || run.childId !== childId) throw new UserError("不能访问这个数学练习", 403);
  if (action === "math.get") return mathRunPublic(run, now, true);
  if (!canPlayMath(actor, childId)) throw new UserError("请使用孩子账号完成练习", 403);
  if (action === "math.jump") {
    if (!isAdminMathTester(actor,childId) || !isMathTestRun(run)) throw new UserError("仅管理员本人测试轮次可以跳题",403);
    if (!jump || jump.index >= totalOf(run) || run.status !== "active") throw new UserError("请选择进行中测试轮次的有效题号");
    return mathRunPublic(run,now,false,jump.index);
  }
  if (action === "math.resume") {
    if (run.status === "active") return mathRunPublic(run, now);
    if (run.status !== "expired" || run.cursor >= totalOf(run) || run.mode !== "challenge" || run.rewardSubmissionId || now.getTime() <= run.startedAt.getTime() + factorDuration(versionOf(run), run.stage ?? 1)) throw new UserError("只能继续尚未做完的超时挑战");
    if (await tx.mathRun.findFirst({ where: { childId, topicCode: FACTOR_TOPIC, status: "active" } })) throw new UserError("请先完成或退出当前一轮，再继续这次超时答题");
    run = await tx.mathRun.update({ where: { id: run.id }, data: { status: "active", finishedAt: null, elapsedMs: null } });
    return mathRunPublic(run, now);
  }
  if (action === "math.abandon") {
    if (run.status === "active") run = await finishRun(tx, run, now, "abandoned");
    return mathRunPublic(run, now, true);
  }
  if (reveal) { run = await recordSolutionView(tx,run,reveal.index,{factors:[0,0,0,0],lastFactors:[0,0,0,0]},now); return mathRunPublic(run,now); }
  if (action !== "math.answer" || !submitted) throw new UserError("未知数学操作");
  if (submitted.index >= totalOf(run)) throw new UserError("题号超出本轮范围");
  const answers = answersOf(run);
  if (submitted.index < run.cursor) {
    const previous = answers[submitted.index];
    if (!previous || ![previous.factors, previous.lastFactors].some(f => JSON.stringify(f) === JSON.stringify(submitted.factors))) throw new UserError("本题已完成，不能修改首次答案", 409);
    return mathRunPublic(run, now, run.status !== "active");
  }
  if (run.status !== "active") throw new UserError("本轮练习已结束", 409);
  if (submitted.index !== run.cursor) throw new UserError("答题进度已更新，请继续当前题", 409);
  const correct = correctFactors(problemsOf(run)[run.cursor], submitted.factors);
  const previous = answers[run.cursor];
  if (previous && JSON.stringify(previous.lastFactors ?? previous.factors) === JSON.stringify(submitted.factors)) return mathRunPublic(run, now);
  const answer: FactorAnswer = previous ? { ...previous, lastFactors: submitted.factors, solved: correct, ...(correct ? { solvedAt: now.toISOString() } : {}) }
    : { index: submitted.index, factors: submitted.factors, lastFactors: submitted.factors, correct, solved: correct, answeredAt: now.toISOString(), ...(correct ? { solvedAt: now.toISOString() } : {}) };
  const updatedAnswers = [...answers]; updatedAnswers[run.cursor] = answer;
  run = await tx.mathRun.update({ where: { id: run.id }, data: { cursor: { increment: correct ? 1 : 0 }, attemptedCount: { increment: previous ? 0 : 1 },
    correctCount: { increment: !previous && correct ? 1 : 0 }, answers: updatedAnswers as unknown as Prisma.InputJsonValue } });
  if (run.cursor === totalOf(run)) run = await finishRun(tx, run, now, run.mode === "challenge" && now.getTime() > run.startedAt.getTime() + factorDuration(versionOf(run), run.stage ?? 1) ? "expired" : "completed");
  return mathRunPublic(run, now, run.status !== "active");
}

export async function mathSnapshot(tx: Tx, childId: string) {
  const [progress, recent, totals, stageProgress, fraction, timingHistory, activeRun, repeatRules, equation, curriculum] = await Promise.all([
    tx.mathTopicProgress.findMany({ where: { childId } }),
    tx.mathRun.findMany({ where: { childId, topicCode: FACTOR_TOPIC }, orderBy: { startedAt: "desc" }, take: 30 }),
    tx.mathRun.aggregate({ where: { childId, topicCode: FACTOR_TOPIC }, _sum: { attemptedCount: true, correctCount: true }, _count: { _all: true } }),
    tx.mathStageProgress.findMany({ where: { childId, topicCode: FACTOR_TOPIC } }),
    fractionSnapshot(tx, childId),
    tx.mathRun.findMany({ where: historyWhere(childId), select: historySelect }),
    tx.mathRun.findFirst({ where: { childId, topicCode: FACTOR_TOPIC, status: "active" } }),
    tx.rule.findMany({ where: { code: { in: FACTOR_REPEAT_RULES.map(r => r.code) } } }),
    equationSnapshot(tx, childId),
    curriculumSnapshot(tx, childId)
  ]);
  const skills = Object.entries(FACTOR_SKILLS).map(([code, name]) => {
    const answers = recent.flatMap(run => answersOf(run).filter(a => problemsOf(run)[a.index].skill === code));
    return { code, name, total: answers.length, correct: answers.filter(a => a.correct).length };
  });
  const timings = FACTOR_STAGES.map(s => factorTimingState(timingHistory, s.stage));
  // 最早版本没有关卡字段，其有效满分仍计入总次数与最快成绩。
  const statisticsTimings = [...timings, factorTimingState(timingHistory, null)];
  const perfectChallenges = statisticsTimings.reduce((total, timing) => total + timing.perfectCount, 0);
  const bestTimes = statisticsTimings.flatMap(timing => timing.bestMs === null ? [] : [timing.bestMs]);
  const bestPerfectMs = bestTimes.length ? Math.min(...bestTimes) : null;
  const recommendedLevel = FACTOR_STAGES.find(s => !timings[s.stage - 1].passed || s.stage < 5 && timings[s.stage - 1].bestMs! > factorUnlockTarget(s.stage)!)?.stage ?? 5;
  const repeatRate = (code: string) => { const rule = repeatRules.find(r => r.code === code); return rule?.active && !rule.deletedAt ? Math.max(0, rule.rewardSeconds) : 0; };
  const stages = FACTOR_STAGES.map(s => {
    const passed = stageProgress.find(p => p.stage === s.stage), timing = timings[s.stage - 1];
    const baseRate = repeatRate(stageImprovementRule(s.stage)), config = factorRoundConfig(FACTOR_VERSION, s.stage);
    return { stage: s.stage, name: s.name, title: config.title, advanced: config.advanced, description: config.description, total: config.total, pointsPerQuestion: 100 / config.total, crossMin: config.crossMin, crossMax: config.crossMax, durationMs: factorDuration(FACTOR_VERSION, s.stage), perfectMinutes: s.perfectMinutes, nearMinutes: s.nearMinutes, encouragementMinutes: s.encouragementMinutes,
      fractions: config.fractions, passed: !!passed, passedAt: passed?.passedAt.toISOString() ?? null,
      bestMs: timing.bestMs, previousElapsedMs: timing.previousElapsedMs, unlockTargetMs: factorUnlockTarget(s.stage),
      nextStageUnlocked: s.stage < 5 && timing.bestMs !== null && timing.bestMs <= factorUnlockTarget(s.stage)!,
      repeatRewardSeconds: baseRate > 0 ? baseRate + (s.stage === 5 ? timing.stage5Boosts * repeatRate(FACTOR_REPEAT_INCREMENT) : 0) : 0,
      unlocked: FACTOR_STAGES.slice(0, s.stage - 1).every(previous => timings[previous.stage - 1].bestMs !== null && timings[previous.stage - 1].bestMs! <= factorUnlockTarget(previous.stage)!), repeatable: true };
  });
  return { curriculum, equation, fraction, stages, topics: MATH_TOPICS.map(t => ({ ...t, completed: progress.find(p => p.topicCode === t.code)?.completed ?? false, completedAt: progress.find(p => p.topicCode === t.code)?.completedAt?.toISOString() ?? null })),
    active: activeRun ? mathRunPublic(activeRun) : null,
    recent: recent.filter(r => r.status !== "active").map(r => ({ id: r.id, mode: r.mode, level: r.level, stage: r.stage, status: r.status, total: r.attemptedCount, correct: r.correctCount, points: r.correctCount * 100 / totalOf(r), questionCount: totalOf(r), elapsedMs: r.elapsedMs, startedAt: r.startedAt.toISOString(), rewardSubmissionId: r.rewardSubmissionId })),
    stats: { passedStages: stageProgress.length, rounds: totals._count._all, total: totals._sum.attemptedCount ?? 0, correct: totals._sum.correctCount ?? 0, perfectChallenges, bestPerfectMs, recommendedLevel, skills } };
}
export type MathData = Awaited<ReturnType<typeof mathSnapshot>>;
export type PublicMathRun = ReturnType<typeof mathRunPublic>;
