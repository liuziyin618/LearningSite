import type { NextRequest } from "next/server";
import { checkOrigin } from "@/lib/http";
import { UserError } from "@/lib/errors";
import { mathError, mathMistakeAccess } from "@/lib/math-mistake-access";
import { changeMathMistakes, listMathMistakes } from "@/lib/math-mistake-store";

export async function GET(request: NextRequest) {
  try {
    const { learner, canManage } = await mathMistakeAccess(request.nextUrl.searchParams.get("childId") ?? "");
    return Response.json(await listMathMistakes(learner.id, canManage), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return mathError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    checkOrigin(request, 4_000_000);
    const { learner, actor } = await mathMistakeAccess(request.nextUrl.searchParams.get("childId") ?? "");
    const text = await request.text();
    if (text.length > 4_000_000) throw new UserError("内容过长", 413);
    let body: unknown;
    try { body = JSON.parse(text); } catch { throw new UserError("请求格式不正确"); }
    const result = await changeMathMistakes(learner.id, actor, body);
    if ("duplicates" in result) {
      return Response.json({ ...result, error: result.confirmation ? "发现相似题，请核对后再保存" : "同一道题已在错题库" }, { status: 409 });
    }
    return Response.json(result);
  } catch (error) {
    return mathError(error);
  }
}
