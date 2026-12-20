import { NextRequest, NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { transaction } from "@/lib/db";
import { homeworkAccess } from "@/lib/homework";
import { UserError } from "@/lib/errors";
export const dynamic = "force-dynamic";
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await currentUser();
    if (!actor) throw new UserError("请先登录", 401);
    const { id } = await params;
    const file = await transaction(async tx => {
      const file = await tx.homeworkAttachment.findUnique({ where: { id } });
      if (!file) throw new UserError("附件不存在", 404);
      await homeworkAccess(tx, actor, file.taskId); return file;
    });
    return new Response(new Uint8Array(file.bytes), { headers: { "Content-Type": file.mime, "Content-Disposition": `${file.mime === "application/pdf" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(file.name)}`, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof UserError ? error.message : "附件暂时不可用" }, { status: error instanceof UserError ? error.status : 503 });
  }
}
