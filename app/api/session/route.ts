import { NextRequest, NextResponse } from "next/server";
import { compare, hash } from "bcryptjs";
import { z } from "zod";
import { db, transaction } from "@/lib/db";
import { COOKIE_NAME, currentUser, newToken, tokenHash } from "@/lib/auth";
import { checkOrigin } from "@/lib/http";
import { UserError } from "@/lib/service";
let dummyHash: Promise<string> | undefined;
export async function POST(request: NextRequest) {
  try {
    checkOrigin(request);
    const p = z.object({ username: z.string().trim().min(1).max(50), password: z.string().min(1).max(128), remember: z.boolean().default(false) }).parse(await request.json());
    const key = tokenHash(`login:${p.username.toLowerCase()}`);
    const attempt = await db.loginAttempt.findUnique({ where: { key } });
    if (attempt && attempt.expiresAt > new Date() && attempt.count >= 10) return NextResponse.json({ error: "尝试过于频繁，请 15 分钟后再试" }, { status: 429 });
    const user = await db.user.findUnique({ where: { username: p.username } });
    const matches = await compare(p.password, user?.passwordHash ?? await (dummyHash ??= hash(newToken(), 12)));
    if (!user?.active || !matches) {
      await transaction(async tx => {
        const latest = await tx.loginAttempt.findUnique({ where: { key } });
        await tx.loginAttempt.upsert({ where: { key }, create: { key, count: 1, expiresAt: new Date(Date.now() + 900000) }, update: latest && latest.expiresAt > new Date() ? { count: { increment: 1 } } : { count: 1, expiresAt: new Date(Date.now() + 900000) } });
      });
      return NextResponse.json({ error: "用户名或密码不正确，或账号已停用" }, { status: 401 });
    }
    await db.loginAttempt.deleteMany({ where: { key } });
    const token = newToken(), ttl = (p.remember ? 30 : 1) * 86400;
    await db.session.create({ data: { id: tokenHash(token), userId: user.id, expiresAt: new Date(Date.now() + ttl * 1000) } });
    const response = NextResponse.json({ ok: true });
    response.cookies.set(COOKIE_NAME, token, { httpOnly: true, sameSite: "lax", secure: process.env.COOKIE_SECURE === "true", path: "/", ...(p.remember ? { maxAge: ttl } : {}) });
    return response;
  } catch (error) {
    if (error instanceof UserError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof z.ZodError) return NextResponse.json({ error: "请填写用户名和密码" }, { status: 400 });
    console.error("login failed", error);
    return NextResponse.json({ error: "暂时无法登录，请检查数据库连接与初始化配置" }, { status: 503 });
  }
}
export async function DELETE(request: NextRequest) {
  try {
    checkOrigin(request);
    const token = request.cookies.get(COOKIE_NAME)?.value;
    if (token) await db.session.deleteMany({ where: { id: tokenHash(token) } });
    const response = NextResponse.json({ ok: true }); response.cookies.delete(COOKIE_NAME); return response;
  } catch { return NextResponse.json({ error: "退出失败，请重试" }, { status: 400 }); }
}
export async function GET() { const user = await currentUser(); return NextResponse.json(user ? { id: user.id, name: user.name, role: user.role } : null, { headers: { "Cache-Control": "no-store" } }); }
