import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { getSnapshot } from "@/lib/service";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "请先登录" }, { status: 401 });
    return NextResponse.json(await getSnapshot(user), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { console.error("data failed", error); return NextResponse.json({ error: "数据库暂时不可用，请稍后刷新" }, { status: 503 }); }
}
