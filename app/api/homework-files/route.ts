import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { currentUser } from "@/lib/auth";
import { transaction } from "@/lib/db";
import { homeworkAccess } from "@/lib/homework";
import { UserError } from "@/lib/errors";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  try {
    const actor = await currentUser();
    if (!actor) throw new UserError("请先登录", 401);
    const origin = request.headers.get("origin");
    if (!origin || new URL(origin).host !== request.headers.get("host")) throw new UserError("请求来源验证失败", 403);
    if (Number(request.headers.get("content-length") ?? 0) > 850000) throw new UserError("请上传小于 700KB 的图片或 PDF", 413);
    const form = await request.formData(), file = form.get("file"), taskId = String(form.get("taskId") ?? "");
    if (!(file instanceof File) || !file.size || file.size > 700000) throw new UserError("请上传小于 700KB 的图片或 PDF", 413);
    let bytes = Buffer.from(await file.arrayBuffer()), mime = file.type;
    const isPdf = mime === "application/pdf" && bytes.subarray(0, 5).toString() === "%PDF-";
    if (!isPdf) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) throw new UserError("仅支持照片、PNG、WebP 和 PDF");
      try { bytes = await sharp(bytes, { limitInputPixels: 40000000 }).rotate().resize({ width: 1500, height: 1500, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer(); mime = "image/jpeg"; }
      catch { throw new UserError("图片无法读取，请选择有效的照片"); }
    }
    const name = file.name.replace(/[\r\n/\\]/g, "_").slice(0, 120);
    const id = await transaction(async tx => {
      const task = await homeworkAccess(tx, actor, taskId);
      if (actor.role === "child" && (!["running", "paused", "needs_work"].includes(task.status) || !task.claimedAt)) throw new UserError("请先领取作业，提交前可以上传完成照片");
      if (["completed", "cancelled"].includes(task.status)) throw new UserError("已结束作业不能添加附件");
      if (await tx.homeworkAttachment.count({ where: { taskId } }) >= 5) throw new UserError("每项作业最多 5 个附件");
      const attachment = await tx.homeworkAttachment.create({ data: { taskId, uploadedById: actor.id, name, mime, bytes: new Uint8Array(bytes) } });
      await tx.homeworkAudit.create({ data: { childId: task.childId, taskId, actorId: actor.id, action: "attachment", detail: { id: attachment.id, name } } });
      return attachment.id;
    });
    return NextResponse.json({ id });
  } catch (error) {
    if (error instanceof UserError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("homework upload failed", error); return NextResponse.json({ error: "附件保存失败，请重试" }, { status: 503 });
  }
}
