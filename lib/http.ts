import type { NextRequest } from "next/server";
import { UserError } from "./service";
export function checkOrigin(request: NextRequest, maxBytes = 100000) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || new URL(origin).host !== host) throw new UserError("请求来源验证失败，请从本站页面操作", 403);
  if (!request.headers.get("content-type")?.includes("application/json")) throw new UserError("请使用 JSON 请求", 415);
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) throw new UserError("内容过长", 413);
}
