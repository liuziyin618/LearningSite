import { NextRequest, NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { listPool, POOL_BOOK } from "@/lib/vocabulary-pool";

export async function GET(request: NextRequest) {
  const actor = await currentUser();
  if (!actor) return NextResponse.json({ error: "请先登录" }, { status: 401 });
  if (request.nextUrl.searchParams.get("book") === POOL_BOOK) {
    const p = request.nextUrl.searchParams, value = Number(p.get("page") ?? 0);
    const result = await db.$transaction(tx => listPool(tx, actor, { q: p.get("q") ?? "", page: Number.isFinite(value) ? value : 0, status: p.get("status") ?? "pending", tier: p.get("tier") ?? "", sort: p.get("sort") ?? "priority", coverage: p.get("coverage") ?? "" }), { isolationLevel: "RepeatableRead", timeout: 20000 });
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  }
  const bookCode = request.nextUrl.searchParams.get("book") === "ielts" ? "ielts" : "grammar";
  const query = (request.nextUrl.searchParams.get("q") || "").trim().slice(0, 100);
  const page = Math.min(100, Math.max(0, Number(request.nextUrl.searchParams.get("page") || 0) || 0));
  const where = { bookCode, status: "active" as const, ...(query ? { OR: [{ term: { contains: query, mode: "insensitive" as const } }, { meaning: { contains: query, mode: "insensitive" as const } }] } : {}) };
  const [total, words] = await Promise.all([
    db.word.count({ where }),
    db.word.findMany({ where, orderBy: { term: "asc" }, skip: page * 40, take: 40, select: { id: true, term: true, meaning: true, phoneticUK: true, phoneticUS: true, example: true, phrases: true, tags: true, grammar: true, roots: true, usageNotes: true, synonyms: true, antonyms: true, collocations: true, etymology: true, sourceNotes: true, studyCard: true } })
  ]);
  return NextResponse.json({ bookCode, page, total, words }, { headers: { "Cache-Control": "private, no-store" } });
}
