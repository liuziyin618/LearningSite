"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Folder,
  FolderPlus,
  Import,
  Menu,
  MoreHorizontal,
  NotebookPen,
  Plus,
  Search,
  Star,
  Trash2,
  X,
  Pin,
  PanelLeftClose,
} from "lucide-react";
type User = { id: string; name: string };
import type { Note, NoteCard, NotePage, NoteSnapshot, Notebook } from "@/lib/oi-notes/types";
import { Modal, date, download } from "./ui";
import { noteAct, notesApi } from "./api";
import { NoteEditor, type NoteEditorHandle } from "./editor";
import { NoteImport } from "./import";
import { PanelResize, panelWidth, usePanelWidths } from "./panel-resize";

export function NotesWorkspace({
  user,
  initial,
  current,
  initialParams,
}: {
  user: User;
  initial: NoteSnapshot;
  current: NotePage | null;
  initialParams: string;
}) {
  const panels = usePanelWidths(user.id, "notes", ["note-nav", "note-list"]);
  const [data, setData] = useState(initial),
    [page, setPage] = useState(current),
    [params, setParams] = useState(initialParams),
    [query, setQuery] = useState(new URLSearchParams(initialParams).get("q") || ""),
    [message, setMessage] = useState(""),
    [mobile, setMobile] = useState(false),
    [focus, setFocus] = useState(false),
    [selected, setSelected] = useState<string[]>([]),
    [dialog, setDialog] = useState<"notebook" | "import" | "move" | null>(null),
    [editingBook, setEditingBook] = useState<Notebook | null>(null),
    [working, setWorking] = useState(false);
  const editor = useRef<NoteEditorHandle>(null),
    noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    navigation = useRef(0),
    pageRef = useRef(page),
    paramsRef = useRef(params);
  pageRef.current = page;
  paramsRef.current = params;
  const p = new URLSearchParams(params),
    view = p.get("view") || "all",
    notebook = p.get("notebook"),
    tag = p.get("tag"),
    book = data.notebooks.find((n) => n.id === notebook),
    title = tag
      ? "#" + tag
      : book?.title ||
        (
          {
            all: "全部笔记",
            linked: "知识点笔记",
            standalone: "独立笔记",
            favorite: "收藏",
            unfiled: "未分类",
            trash: "回收站",
          } as Record<string, string>
        )[view] ||
        "全部笔记";
  const notify = useCallback((text: string) => {
    setMessage(text);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setMessage(""), 5000);
  }, []);
  async function leave() {
    const ok = await editor.current?.flush();
    return ok !== false || confirm("云端尚未保存，草稿已保留在本浏览器。仍要离开？");
  }
  function url(next: string, id?: string | null) {
    const search = new URLSearchParams(next);
    if (id) search.set("id", id);
    else search.delete("id");
    return "/oi/notes" + (search.size ? "?" + search.toString() : "");
  }
  async function navigate(next: string, id?: string | null, push = true) {
    if (!(await leave())) return;
    const version = ++navigation.current;
    setWorking(true);
    try {
      const clean = new URLSearchParams(next);
      clean.delete("id");
      const [snapshot, current] = await Promise.all([
        notesApi<NoteSnapshot>("?" + clean),
        id ? notesApi<NotePage>("/" + id) : Promise.resolve(null),
      ]);
      if (version !== navigation.current) return;
      setData(snapshot);
      setPage(current);
      setParams(clean.toString());
      setQuery(clean.get("q") || "");
      setSelected([]);
      setMobile(false);
      setFocus(false);
      if (push) history.pushState(null, "", url(clean.toString(), id));
    } catch (e) {
      notify((e as Error).message);
    } finally {
      if (version === navigation.current) setWorking(false);
    }
  }
  useEffect(() => {
    const pop = () => {
      const search = new URLSearchParams(location.search);
      const id = search.get("id");
      search.delete("id");
      void navigate(search.toString(), id, false);
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  });
  async function refresh() {
    const active = pageRef.current;
    const [snapshot, current] = await Promise.all([
      notesApi<NoteSnapshot>("?" + paramsRef.current),
      active ? notesApi<NotePage>("/" + active.note.id) : Promise.resolve(null),
    ]);
    setData(snapshot);
    setPage(current);
  }
  function filter(key: string, value: string) {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (key === "view" || key === "notebook") {
      next.delete("view");
      next.delete("notebook");
      next.delete("tag");
    }
    if (value) next.set(key, value);
    else next.delete(key);
    void navigate(next.toString());
  }
  async function create(body?: unknown, title = "无标题笔记") {
    if (!(await leave())) return;
    setWorking(true);
    try {
      const note = await noteAct<Note>("create", { title, notebookId: notebook || null, ...(body ? { body } : {}) });
      await navigate(notebook ? "notebook=" + notebook : "", note.id);
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setWorking(false);
    }
  }
  async function batch(operation: string, items: NoteCard[] | Note[], extra: Record<string, unknown> = {}) {
    if (!(await leave())) return;
    setWorking(true);
    try {
      const active = pageRef.current?.note;
      await noteAct("batch", {
        operation,
        items: items.map((n) => ({ id: n.id, revision: active?.id === n.id ? active.revision : n.revision })),
        ...extra,
      });
      if (operation === "trash" || operation === "restore") {
        await navigate(params);
        notify(operation === "trash" ? "已移入回收站" : "已恢复");
      } else await refresh();
      setSelected([]);
      setDialog(null);
      return true;
    } catch (e) {
      notify((e as Error).message);
      return false;
    } finally {
      setWorking(false);
    }
  }
  async function changeNote(operation: string, extra: Record<string, unknown> = {}) {
    if (page) await batch(operation, [page.note], extra);
  }
  async function duplicate() {
    if (!(await leave()) || !pageRef.current) return;
    try {
      const copy = await noteAct<Note>("duplicate", { id: pageRef.current.note.id });
      await navigate("", copy.id);
      notify("已复制笔记及附件");
    } catch (e) {
      notify((e as Error).message);
    }
  }
  const selection = data.notes.filter((n) => selected.includes(n.id));
  return (
    <div
      style={panels.style}
      className={`notes-app ${page ? "note-open" : ""} ${mobile ? "notes-nav-open" : ""} ${focus ? "notes-focus" : ""}`}
    >
      <PanelResize
        label="调整笔记本栏宽度"
        target=".notes-sidebar"
        className="notes-nav-resize"
        value={panels.widths["note-nav"]}
        min={170}
        max={() => Math.min(420, innerWidth - panelWidth(".notes-list") - 400)}
        onChange={(width, persist) => panels.change("note-nav", width, persist)}
      />
      <PanelResize
        label="调整笔记列表宽度"
        target=".notes-list"
        className="notes-list-resize"
        value={panels.widths["note-list"]}
        min={220}
        max={() => Math.min(520, innerWidth - panelWidth(".notes-sidebar") - 400)}
        onChange={(width, persist) => panels.change("note-list", width, persist)}
      />
      {mobile && <button className="notes-scrim" aria-label="关闭笔记本列表" onClick={() => setMobile(false)} />}
      <aside className="notes-sidebar">
        <header>
          <h1>
            <NotebookPen size={22} />
            OI 笔记
          </h1>
          <a
            href="/oi"
            onClick={async (e) => {
              e.preventDefault();
              if (await leave()) location.assign("/oi");
            }}
            title="返回 OI 学习"
            aria-label="返回 OI 学习"
          >
            <ArrowLeft size={17} />
            返回
          </a>
        </header>
        <button className="primary button notes-create" onClick={() => create()} disabled={working}>
          <Plus size={18} />
          新建笔记
        </button>
        <nav aria-label="笔记导航">
          {(
            [
              ["all", "全部笔记", FileText, data.counts.all],
              ["linked", "知识点笔记", BookOpen, data.counts.linked],
              ["standalone", "独立笔记", NotebookPen, data.counts.standalone],
              ["favorite", "收藏", Star, data.counts.favorite],
              ["unfiled", "未分类", Folder, data.counts.unfiled],
            ] as const
          ).map(([value, label, Icon, count]) => (
            <button
              key={value}
              className={!notebook && !tag && view === value ? "active" : ""}
              onClick={() => filter("view", value)}
            >
              <Icon size={17} />
              <span>{label}</span>
              <small>{count}</small>
            </button>
          ))}
        </nav>
        <div className="notes-sidebar-label">
          <span>笔记本</span>
          <button
            className="icon-button"
            aria-label="新建笔记本"
            title="新建笔记本"
            onClick={() => {
              setEditingBook(null);
              setDialog("notebook");
            }}
          >
            <FolderPlus size={17} />
          </button>
        </div>
        <div className="notes-notebooks">
          <NotebookTree
            books={data.notebooks}
            active={notebook}
            onOpen={(id) => filter("notebook", id)}
            onEdit={(item) => {
              setEditingBook(item);
              setDialog("notebook");
            }}
          />
        </div>
        {!!data.tags.length && (
          <details className="notes-tags">
            <summary>标签</summary>
            {data.tags.map((t) => (
              <button key={t.tag} className={tag === t.tag ? "active" : ""} onClick={() => filter("tag", t.tag)}>
                #{t.tag}
                <small>{t.count}</small>
              </button>
            ))}
          </details>
        )}
        <footer>
          <button className={view === "trash" ? "active" : ""} onClick={() => filter("view", "trash")}>
            <Trash2 size={17} />
            回收站<small>{data.counts.trash}</small>
          </button>
          <div>
            <span>{user.name}</span>
            <button className="icon-button" title="导入笔记" aria-label="导入笔记" onClick={() => setDialog("import")}>
              <Import size={17} />
            </button>
            <a
              className="icon-button"
              title="导出全部笔记 JSON"
              aria-label="导出全部笔记 JSON"
              href={"/api/oi-notes/export?child=" + encodeURIComponent(user.id)}
              download
            >
              <Download size={17} />
            </a>
          </div>
        </footer>
      </aside>
      <section className="notes-list" aria-label="笔记列表">
        <header>
          <button className="icon-button notes-mobile-menu" aria-label="打开笔记本列表" onClick={() => setMobile(true)}>
            <Menu size={20} />
          </button>
          <h2>{title}</h2>
          <a href="/oi" className="oi-mobile-return">
            返回 OI
          </a>
          <small>{data.total}</small>
          <button
            className="icon-button"
            title="新建笔记"
            aria-label="列表新建笔记"
            disabled={working}
            onClick={() => create()}
          >
            <Plus size={19} />
          </button>
        </header>
        <form
          className="notes-search"
          onSubmit={(e) => {
            e.preventDefault();
            filter("q", query);
          }}
        >
          <Search size={17} />
          <input
            aria-label="搜索笔记"
            placeholder="搜索笔记正文、标题、标签"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="icon-button"
              aria-label="清空笔记搜索"
              onClick={() => {
                setQuery("");
                filter("q", "");
              }}
            >
              <X size={15} />
            </button>
          )}
        </form>
        <div className="notes-list-options">
          <label>
            <input
              type="checkbox"
              aria-label="选择本页全部笔记"
              checked={!!data.notes.length && selected.length === data.notes.length}
              onChange={(e) => setSelected(e.target.checked ? data.notes.map((n) => n.id) : [])}
            />
            选择
          </label>
          <select
            aria-label="笔记排序"
            value={p.get("sort") || "updated"}
            onChange={(e) => filter("sort", e.target.value)}
          >
            <option value="updated">最近修改</option>
            <option value="created">最近创建</option>
            <option value="title">标题排序</option>
          </select>
        </div>
        {!!selected.length && (
          <div className="notes-batch">
            <span>已选 {selected.length}</span>
            {view === "trash" ? (
              <button onClick={() => batch("restore", selection)}>恢复</button>
            ) : (
              <>
                <button onClick={() => setDialog("move")}>移动</button>
                <button
                  onClick={() => {
                    if (confirm(`将选中的 ${selected.length} 篇笔记移入回收站？`)) void batch("trash", selection);
                  }}
                >
                  删除
                </button>
              </>
            )}
            <button className="icon-button" aria-label="取消选择" onClick={() => setSelected([])}>
              <X size={14} />
            </button>
          </div>
        )}
        <div className="notes-list-scroll">
          {data.notes.map((note) => (
            <div className={`notes-card ${page?.note.id === note.id ? "active" : ""}`} key={note.id}>
              <input
                type="checkbox"
                aria-label={`选择${note.title}`}
                checked={selected.includes(note.id)}
                onChange={(e) =>
                  setSelected((s) => (e.target.checked ? [...s, note.id] : s.filter((id) => id !== note.id)))
                }
              />
              <button onClick={() => navigate(params, note.id)}>
                <h3>
                  {note.pointId && <BookOpen size={14} aria-label="知识点" />}
                  {note.pinned && <Pin size={13} />}
                  {note.title}
                  {note.favorite && <Star size={13} />}
                </h3>
              </button>
            </div>
          ))}
          {!data.notes.length && (
            <div className="notes-empty-list">
              {query ? "没有找到相关笔记" : view === "trash" ? "回收站为空" : "还没有笔记"}
              {view !== "trash" && !query && (
                <button className="button subtle" onClick={() => create()}>
                  新建一篇
                </button>
              )}
            </div>
          )}
        </div>
        {data.total > 40 && (
          <div className="notes-pagination">
            <button
              className="icon-button"
              aria-label="上一页笔记"
              disabled={!data.page}
              onClick={() => filter("page", String(data.page - 1))}
            >
              <ChevronLeft size={17} />
            </button>
            <span>
              {data.page + 1} / {Math.ceil(data.total / 40)}
            </span>
            <button
              className="icon-button"
              aria-label="下一页笔记"
              disabled={(data.page + 1) * 40 >= data.total}
              onClick={() => filter("page", String(data.page + 1))}
            >
              <ChevronRight size={17} />
            </button>
          </div>
        )}
      </section>
      <main className="notes-main">
        {page ? (
          <NoteEditor
            ref={editor}
            key={page.note.id}
            page={page}
            notebooks={data.notebooks}
            owner={user.id}
            onSaved={(note) => {
              setPage((current) => (current?.note.id === note.id ? { ...current, note } : current));
              pageRef.current = pageRef.current?.note.id === note.id ? { ...pageRef.current, note } : pageRef.current;
              const activeParams = paramsRef.current;
              void notesApi<NoteSnapshot>("?" + activeParams)
                .then((snapshot) => {
                  if (paramsRef.current === activeParams) setData(snapshot);
                })
                .catch(() => {});
            }}
            notify={notify}
            onBack={() => navigate(params)}
            focused={focus}
            onFocus={() => setFocus(!focus)}
            onChangeMark={(name, enabled) => changeNote(name, { enabled })}
            onMove={(notebookId) => changeNote("move", { notebookId })}
            onDuplicate={duplicate}
            onTrash={() => {
              if (confirm("将这篇笔记移入回收站？")) void changeNote("trash");
            }}
            onRestore={() => changeNote("restore")}
            onPurge={async () => {
              if (prompt("输入“永久删除”确认删除这篇笔记：") !== "永久删除") return;
              try {
                await noteAct("purge", { id: page.note.id, revision: page.note.revision, confirmation: "永久删除" });
                await navigate(params);
              } catch (e) {
                notify((e as Error).message);
              }
            }}
          />
        ) : (
          <div className="notes-start">
            <NotebookPen size={32} />
            <p>选择一篇笔记，或直接新建。</p>
            <button className="button primary" onClick={() => create()}>
              <Plus size={18} />
              新建笔记
            </button>
          </div>
        )}
      </main>
      {dialog === "notebook" && (
        <Modal title={editingBook ? "编辑笔记本" : "新建笔记本"} onClose={() => setDialog(null)}>
          <form
            className="stack-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              try {
                await noteAct("notebook.save", {
                  ...(editingBook ? { id: editingBook.id } : {}),
                  title: f.get("title"),
                  parentId: f.get("parent") || null,
                  position: Number(f.get("position")),
                });
                await refresh();
                setDialog(null);
              } catch (e) {
                notify((e as Error).message);
              }
            }}
          >
            <label>
              笔记本名称
              <input name="title" required maxLength={100} autoFocus defaultValue={editingBook?.title} />
            </label>
            <label>
              上级笔记本
              <select name="parent" defaultValue={editingBook ? editingBook.parentId || "" : notebook || ""}>
                <option value="">无上级</option>
                {data.notebooks
                  .filter((n) => n.id !== editingBook?.id)
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.title}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              排序位置
              <input name="position" type="number" min={0} max={10000} defaultValue={editingBook?.position || 0} />
            </label>
            <div className="button-row">
              <button className="button primary">保存笔记本</button>
              {editingBook && (
                <button
                  type="button"
                  className="button subtle danger"
                  onClick={async () => {
                    if (!confirm("删除这个空笔记本？")) return;
                    try {
                      await noteAct("notebook.delete", { id: editingBook.id });
                      setDialog(null);
                      await navigate("");
                    } catch (e) {
                      notify((e as Error).message);
                    }
                  }}
                >
                  删除空笔记本
                </button>
              )}
            </div>
          </form>
        </Modal>
      )}
      {dialog === "import" && (
        <Modal title="导入笔记" onClose={() => setDialog(null)}>
          <NoteImport
            notebooks={data.notebooks}
            notebookId={notebook}
            notify={notify}
            onImported={async (id) => {
              setDialog(null);
              await navigate("", id);
            }}
          />
        </Modal>
      )}
      {dialog === "move" && (
        <Modal title="移动所选笔记" onClose={() => setDialog(null)}>
          <form
            className="stack-form"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void batch("move", selection, { notebookId: f.get("notebook") || null });
            }}
          >
            <label>
              目标笔记本
              <select name="notebook" defaultValue={notebook || ""}>
                <option value="">未分类</option>
                {data.notebooks.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title}
                  </option>
                ))}
              </select>
            </label>
            <button className="button primary" disabled={working}>
              移动 {selected.length} 篇笔记
            </button>
          </form>
        </Modal>
      )}
      {message && (
        <div className="toast" role="status">
          <Check size={17} />
          {message}
          <button className="icon-button" aria-label="关闭提示" onClick={() => setMessage("")}>
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
function NotebookTree({
  books,
  active,
  onOpen,
  onEdit,
  parent = null,
  depth = 0,
}: {
  books: Notebook[];
  active: string | null;
  onOpen: (id: string) => void;
  onEdit: (book: Notebook) => void;
  parent?: string | null;
  depth?: number;
}) {
  return (
    <>
      {books
        .filter((b) => b.parentId === parent)
        .map((book) => (
          <div key={book.id}>
            <div
              className={`notes-book ${active === book.id ? "active" : ""}`}
              style={{ paddingLeft: 10 + Math.min(depth, 6) * 12 }}
            >
              <button onClick={() => onOpen(book.id)}>
                <Folder size={16} />
                <span>{book.title}</span>
                <small>{book.count || ""}</small>
              </button>
              <button
                className="icon-button"
                aria-label={`编辑笔记本${book.title}`}
                title="编辑笔记本"
                onClick={() => onEdit(book)}
              >
                <MoreHorizontal size={16} />
              </button>
            </div>
            <NotebookTree
              books={books}
              active={active}
              onOpen={onOpen}
              onEdit={onEdit}
              parent={book.id}
              depth={depth + 1}
            />
          </div>
        ))}
    </>
  );
}
