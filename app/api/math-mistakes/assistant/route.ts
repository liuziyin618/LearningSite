import type { NextRequest } from "next/server";
import { checkOrigin } from "@/lib/http";
import { UserError } from "@/lib/errors";
import { mathError, mathMistakeAccess } from "@/lib/math-mistake-access";
import { mathAssist } from "@/lib/math-mistake-assistant";

export async function POST(request: NextRequest) {
  try {
    checkOrigin(request, 4_000_000);
    const { actor, learner } = await mathMistakeAccess(request.nextUrl.searchParams.get("childId") ?? "", true);
    const text = await request.text();
    if (text.length > 4_000_000) throw new UserError("内容过长", 413);
    let body: unknown;
    try { body = JSON.parse(text); } catch { throw new UserError("请求格式不正确"); }
    return Response.json(await mathAssist(actor.id, learner.id, body, request.signal), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return mathError(error);
  }
}
