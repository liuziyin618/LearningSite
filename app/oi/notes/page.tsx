import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { child } from "@/lib/service";
import { noteSnapshot, notePage } from "@/lib/oi-notes/store";
import { NotesWorkspace } from "@/components/oi-notes/workspace";
import "katex/dist/katex.min.css";
import "./notes.css";
export const metadata = { title: "OI 学习笔记 · 学习时光" };
export default async function Notes({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireUser();
  const childId = await child(db, actor);
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) if (typeof v === "string") query.set(k, v);
  const id = query.get("id");
  query.delete("id");
  const [user, initial, current] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: childId }, select: { id: true, name: true } }),
    noteSnapshot(childId, query),
    id && (await db.oiNote.findFirst({ where: { id, childId }, select: { id: true } })) ? notePage(childId, id) : null,
  ]);
  return (
    <div className="oi-notes-root" data-oi-child={childId}>
      <NotesWorkspace user={user} initial={initial} current={current} initialParams={query.toString()} />
    </div>
  );
}
