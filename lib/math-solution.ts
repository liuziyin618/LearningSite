import type { MathRun, Prisma } from "@prisma/client";
import type { Tx } from "./db";
import { UserError } from "./errors";
import { z } from "zod";

export type MathSolution = { index: number; question: string; steps: string[]; answer: string };
export const solutionRequest = z.object({ id: z.string().min(1).max(100), index: z.number().int().min(0).max(49) }).strict();
export function solutionVisible(run: MathRun) {
  const answers = run.answers as { index: number; revealed?: boolean }[];
  return run.status === "active" && answers[run.cursor]?.index === run.cursor && answers[run.cursor]?.revealed === true;
}
// Called only after each engine's owner/topic/role checks. The current question
// stays in place: reading a solution never counts as independently solving it.
export async function recordSolutionView(tx: Tx, run: MathRun, index: number, blank: Record<string, unknown>, now: Date) {
  if (run.status !== "active") throw new UserError("本轮已结束，解答请在复盘中查看",409);
  if (index !== run.cursor || index >= (run.problems as unknown[]).length) throw new UserError("答题进度已更新，请查看当前题的解答",409);
  const answers = [...run.answers as Record<string, unknown>[]], previous = answers[index];
  if (previous?.revealed === true) return run;
  if (previous?.correct === true || previous?.solved === true) throw new UserError("本题已完成，请继续当前题",409);
  answers[index] = { ...(previous ?? { ...blank, index, correct:false, solved:false, answeredAt:now.toISOString() }), revealed:true, revealedAt:now.toISOString() };
  return tx.mathRun.update({ where:{id:run.id}, data:{answers:answers as Prisma.InputJsonValue, attemptedCount:{increment:previous?0:1}} });
}
