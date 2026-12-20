import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { UserError } from "@/lib/errors";
import { mathError, mathMistakeAccess } from "@/lib/math-mistake-access";

export async function GET(request: NextRequest) {
  try {
    const { learner } = await mathMistakeAccess(request.nextUrl.searchParams.get("childId") ?? "");
    const image = await db.mathMistakeImage.findFirst({
      where: { id: request.nextUrl.searchParams.get("id") ?? "", childId: learner.id }, select: { jpeg: true }
    });
    if (!image) throw new UserError("找不到配图", 404);
    return new Response(new Uint8Array(image.jpeg), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store" } });
  } catch (error) {
    return mathError(error);
  }
}
