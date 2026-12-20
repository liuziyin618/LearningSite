import type { MathRun } from "@prisma/client";

// 管理员测试始终使用管理员自己的 User ID，不能代替孩子作答。
export function isAdminMathTester(actor: { id: string; role: string }, ownerId: string) {
  return actor.role === "admin" && actor.id === ownerId;
}
export function canPlayMath(actor: { id: string; role: string }, ownerId: string) {
  return actor.id === ownerId && (actor.role === "child" || actor.role === "admin");
}
export function isMathTestRun(run: Pick<MathRun, "rateSnapshot">) {
  return (run.rateSnapshot as Record<string, unknown>)?.adminMathTest === 1;
}
