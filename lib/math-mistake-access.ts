import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { UserError } from "@/lib/errors";

export async function mathMistakeAccess(childId: string, write = false) {
  const actor = await currentUser();
  if (!actor) throw new UserError("请先登录", 401);
  if (write && actor.role === "child") throw new UserError("请使用家长账号管理错题", 403);
  if (!childId || childId.length > 100) throw new UserError("请选择学习者");
  const learner = await db.user.findFirst({
    where: {
      id: childId, active: true, role: "child",
      ...(actor.role === "parent" ? { parentId: actor.id } : {})
    },
    select: { id: true, name: true }
  });
  if (!learner || (actor.role === "child" && actor.id !== learner.id)) throw new UserError("找不到该学习者", 404);
  return { actor, learner, canManage: actor.role !== "child" };
}

export function mathError(error: unknown) {
  if (error instanceof UserError) return Response.json({ error: error.message }, { status: error.status });
  console.error("Math mistake request failed", error instanceof Error ? error.name : "Unknown");
  return Response.json({ error: "暂时无法完成操作，请稍后重试" }, { status: 500 });
}
