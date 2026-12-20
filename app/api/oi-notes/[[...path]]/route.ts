import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { child, UserError } from "@/lib/service";
import { checkOrigin } from "@/lib/http";
import { backup, noteAction, notePage, noteSnapshot } from "@/lib/oi-notes/store";
type Context = { params: Promise<{ path?: string[] }> };
const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
function error(e: unknown) {
  if (e instanceof UserError) return reply({ error: e.message }, e.status);
  if (e instanceof z.ZodError || e instanceof SyntaxError) return reply({ error: "笔记内容或格式有误" }, 400);
  console.error("oi-notes", e instanceof Error ? e.name : "error");
  return reply({ error: "笔记服务暂时无法完成操作，请重试" }, 503);
}
async function owner(request: NextRequest) {
  const actor = await currentUser();
  if (!actor) throw new UserError("请重新登录", 401);
  const childId = await child(db, actor);
  const expected = request.headers.get("x-oi-child") || request.nextUrl.searchParams.get("child");
  if ((request.method === "POST" || expected) && expected !== childId)
    throw new UserError("当前学习账号已切换，请先切回原账号", 409);
  return { childId, actor };
}
export async function GET(request: NextRequest, { params }: Context) {
  try {
    const { childId } = await owner(request);
    const { path = [] } = await params;
    if (!path.length) return reply(await noteSnapshot(childId, request.nextUrl.searchParams));
    if (path[0] === "export") {
      const result = reply(await backup(childId));
      result.headers.set("Content-Disposition", 'attachment; filename="oi-notes.json"');
      return result;
    }
    if (path[0] === "assets" && path.length === 2) {
      const file = await db.oiAsset.findFirst({ where: { id: path[1], note: { childId } } });
      if (!file) throw new UserError("附件不存在", 404);
      return new Response(new Uint8Array(file.bytes), {
        headers: {
          "Content-Type": file.mime,
          "Content-Disposition":
            (file.mime.startsWith("image/") ? "inline" : "attachment") +
            "; filename*=UTF-8''" +
            encodeURIComponent(file.name),
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'; sandbox",
          "Cache-Control": "private, no-store",
        },
      });
    }
    if (path.length === 1) return reply(await notePage(childId, path[0]));
    throw new UserError("地址无效", 404);
  } catch (e) {
    return error(e);
  }
}
export async function POST(request: NextRequest, { params }: Context) {
  try {
    const { path = [] } = await params;
    const { childId, actor } = await owner(request);
    if (path.length === 1 && path[0] === "upload") {
      const origin = request.headers.get("origin");
      if (!origin || new URL(origin).host !== request.headers.get("host")) throw new UserError("来源错误", 403);
      if (Number(request.headers.get("content-length") || 0) > 6 * 1024 * 1024)
        throw new UserError("附件最多 5 MB", 413);
      const form = await request.formData(),
        file = form.get("file"),
        noteId = String(form.get("noteId") || "");
      if (!(file instanceof File) || !file.size || file.size > 5 * 1024 * 1024)
        throw new UserError("请选择 5 MB 以内的附件");
      if (!(await db.oiNote.findFirst({ where: { id: noteId, childId, deletedAt: null }, select: { id: true } })))
        throw new UserError("笔记不存在", 404);
      const bytes = Buffer.from(await file.arrayBuffer()),
        name = file.name.slice(0, 180);
      let mime = "";
      if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) mime = "image/png";
      else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) mime = "image/jpeg";
      else if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP")
        mime = "image/webp";
      else if (bytes.toString("ascii", 0, 5) === "%PDF-") mime = "application/pdf";
      else if (bytes[0] === 0x50 && bytes[1] === 0x4b && /\.(docx|xlsx|pptx|zip)$/i.test(name))
        mime = "application/octet-stream";
      else if (/\.(txt|md|csv|json|cpp|hpp|cc|h|c|py|java|in|out)$/i.test(name) && !bytes.includes(0))
        mime = "text/plain;charset=utf-8";
      else throw new UserError("支持图片、代码、文本、PDF、Office 和 ZIP 附件");
      const id = randomUUID();
      await db.oiAsset.create({ data: { id, noteId, mime, name, bytes, size: file.size }, select: { id: true } });
      return reply({
        id,
        url: "/api/oi-notes/assets/" + id,
        name,
        mime,
        size: file.size,
        image: mime.startsWith("image/"),
      });
    }
    if (path.length) throw new UserError("地址无效", 404);
    checkOrigin(request, 5500000);
    const p = z.object({ action: z.string().max(60), data: z.unknown() }).parse(await request.json());
    return reply(await noteAction(childId, actor.id, p.action, p.data));
  } catch (e) {
    return error(e);
  }
}
