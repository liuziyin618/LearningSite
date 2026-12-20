import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { CHILD_COOKIE_NAME, currentUser } from "@/lib/auth";
import { executeAction, UserError } from "@/lib/service";
import { checkOrigin } from "@/lib/http";
export async function POST(request: NextRequest) {
  try {
    checkOrigin(request, 500000);
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "登录已过期，请重新登录" }, { status: 401 });
    const body = await request.json();
    const result = await executeAction(user, body);
    const response = NextResponse.json({ result });
    if (body.action === "child.select" && result && typeof result === "object" && "childId" in result) response.cookies.set(CHILD_COOKIE_NAME, String(result.childId), { httpOnly: true, sameSite: "lax", secure: process.env.COOKIE_SECURE === "true", path: "/", maxAge: 60 * 60 * 24 * 365 });
    return response;
  } catch (error) {
    if (error instanceof UserError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message ?? "请检查填写内容" }, { status: 400 });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return NextResponse.json({ error: "该记录或账号已经存在，请刷新后重试" }, { status: 409 });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return NextResponse.json({ error: "记录不存在，请刷新后重试" }, { status: 404 });
    console.error("action failed", error);
    return NextResponse.json({ error: "保存暂时失败，填写内容已保留，请稍后重试" }, { status: 503 });
  }
}
