import type { NextRequest } from "next/server";
import { mathError, mathMistakeAccess } from "@/lib/math-mistake-access";
import { getSavedMathVariants } from "@/lib/math-mistake-store";

export async function GET(request: NextRequest, { params }: { params: Promise<{ mistakeId: string }> }) {
  try {
    const { learner } = await mathMistakeAccess(request.nextUrl.searchParams.get("childId") ?? "", true);
    const { mistakeId } = await params;
    return Response.json(await getSavedMathVariants(learner.id, mistakeId), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return mathError(error);
  }
}
