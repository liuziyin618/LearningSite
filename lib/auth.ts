import { createHmac, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
export const COOKIE_NAME = "learning_session";
export const CHILD_COOKIE_NAME = "learning_child";
export function tokenHash(token: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("请配置至少 32 位的 SESSION_SECRET");
  return createHmac("sha256", secret).update(token).digest("hex");
}
export function newToken() { return randomBytes(32).toString("base64url"); }
export async function currentUser() {
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token) return null;
  const session = await db.session.findUnique({ where: { id: tokenHash(token) }, include: { user: true } });
  if (!session || session.expiresAt <= new Date() || !session.user.active) return null;
  const { passwordHash: _, ...user } = session.user;
  return { ...user, selectedChildId: (await cookies()).get(CHILD_COOKIE_NAME)?.value };
}
export const requireUser = cache(async () => {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
});
