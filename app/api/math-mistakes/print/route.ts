import type { NextRequest } from "next/server";
import { z } from "zod";
import { UserError } from "@/lib/errors";
import { checkOrigin } from "@/lib/http";
import { mathMistakeAccess, mathError } from "@/lib/math-mistake-access";
import { getMathMistakeForPrint, getMathPaper } from "@/lib/math-mistake-store";
import { mathPrintAgent, sendMathPrint } from "@/lib/math-print-agent";

const payload = z.object({
  id: z.string().min(1).max(100), requestId: z.uuid(), question: z.boolean(), answers: z.boolean()
});

export async function POST(request: NextRequest) {
  try {
    checkOrigin(request, 2000);
    const { learner } = await mathMistakeAccess(request.nextUrl.searchParams.get("childId") ?? "", true);
    const parsed = payload.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new UserError("请重新打开打印预览");
    const input = parsed.data;
    const agent = await mathPrintAgent();
    if (!agent) throw new UserError("家中打印主机尚未连接", 503);
    const doc = input.question ? await getMathMistakeForPrint(learner.id, input.id, false) : await getMathPaper(learner.id, input.id, input.answers);
    if (!doc) throw new UserError("找不到这道题或试卷", 404);
    const title = "items" in doc ? doc.title : doc.question.title || "数学错题";
    const items = "items" in doc ? doc.items : [doc];
    const answers = !input.question && input.answers;
    return Response.json(await sendMathPrint(agent, learner.id, input.requestId, title + (answers ? " · 参考答案" : ""), items, answers));
  } catch (error) {
    return mathError(error);
  }
}
