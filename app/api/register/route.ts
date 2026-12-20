import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hash } from "bcryptjs";
import { transaction } from "@/lib/db";
import { tokenHash } from "@/lib/auth";
import { checkOrigin } from "@/lib/http";
import { UserError } from "@/lib/service";
import { passwordSchema } from "@/lib/password";
export async function POST(request: NextRequest) {
  try {
    checkOrigin(request);
    const p = z.object({ token: z.string().min(20).max(100), username: z.string().trim().min(2).max(50).regex(/^[A-Za-z0-9_@.\-]+$/), name: z.string().trim().min(1).max(30), password: passwordSchema }).parse(await request.json());
    await transaction(async tx => {
      const invite = await tx.invite.findUnique({ where: { tokenHash: tokenHash(p.token) } });
      if (!invite || invite.usedById || invite.expiresAt <= new Date()) throw new UserError("邀请码无效、已使用或已过期");
      const user = await tx.user.create({ data: { username: p.username, name: p.name, role: "parent", passwordHash: await hash(p.password, 12) } });
      await tx.invite.update({ where: { id: invite.id }, data: { usedById: user.id } });
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof UserError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof z.ZodError) return NextResponse.json({ error: error.issues[0].message }, { status: 400 });
    return NextResponse.json({ error: "注册失败，用户名可能已使用，请检查后重试" }, { status: 400 });
  }
}
