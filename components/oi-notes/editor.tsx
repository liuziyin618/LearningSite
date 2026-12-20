"use client";
import { newRequestKey } from "../ui";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import type { JSONContent } from "@tiptap/core";
import { renderToString } from "katex";
import {
  ArrowLeft,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Highlighter,
  Code,
  Quote,
  List,
  ListOrdered,
  ListTodo,
  Link,
  Paperclip,
  Table,
  Undo2,
  Redo2,
  Save,
  Star,
  Pin,
  MoreHorizontal,
  Trash2,
  Copy,
  History,
  Download,
  Printer,
  Maximize2,
  Minimize2,
  Search,
  X,
  ListTree,
  Minus,
  SquareFunction,
  LoaderCircle,
} from "lucide-react";
import { noteExtensions } from "@/lib/oi-notes/extensions";
import type { Note, NotePage, NoteVersion, Notebook } from "@/lib/oi-notes/types";
import { Modal, download } from "./ui";
import { notesApi, noteAct, NotesError, ownerHeaders } from "./api";
import { PanelResize, panelWidth, usePanelWidths } from "./panel-resize";

type Form = { title: string; body: JSONContent; tags: string; notebookId: string | null };
const content = (note: Note): Form => ({
  title: note.title,
  body: note.body,
  tags: note.tags.join("，"),
  notebookId: note.notebookId,
});
const payload = (form: Form) => ({
  title: form.title.trim() || "无标题笔记",
  body: form.body,
  tags: [
    ...new Set(
      form.tags
        .split(/[,，\n]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ],
  notebookId: form.notebookId,
});
const encoded = (form: Form) => JSON.stringify(payload(form));
export type NoteEditorHandle = { flush: () => Promise<boolean> };
type Props = {
  onDirty?: (dirty: boolean) => void;
  page: NotePage;
  notebooks: Notebook[];
  owner: string;
  onSaved: (note: Note) => void;
  notify: (message: string) => void;
  onBack: () => void;
  focused: boolean;
  onFocus: () => void;
  onChangeMark: (name: string, enabled: boolean) => Promise<void>;
  onMove: (id: string | null) => Promise<void>;
  onDuplicate: () => void;
  onTrash: () => void;
  onRestore: () => void;
  onPurge: () => void;
};

export const NoteEditor = forwardRef<NoteEditorHandle, Props>(function NoteEditor(
  {
    onDirty,
    page,
    notebooks,
    owner,
    onSaved,
    notify,
    onBack,
    focused,
    onFocus,
    onChangeMark,
    onDuplicate,
    onTrash,
    onRestore,
    onPurge,
  },
  ref,
) {
  const panels = usePanelWidths(owner, "note-outline", ["note-outline"]);
  const doc = page.note;
  const [tabId, setTabId] = useState("");
  const key = `oi-note-draft:${owner}:${doc.id}:${tabId}`;
  const [form, setForm] = useState<Form>(() => content(doc)),
    [ready, setReady] = useState(false),
    [status, setStatus] = useState("已保存"),
    [conflict, setConflict] = useState(false),
    [recovered, setRecovered] = useState(false),
    [find, setFind] = useState(false),
    [needle, setNeedle] = useState(""),
    [replacement, setReplacement] = useState(""),
    [outline, setOutline] = useState(false),
    [history, setHistory] = useState<NoteVersion[] | null>(null),
    [version, setVersion] = useState<NoteVersion | null>(null),
    [uploading, setUploading] = useState(false),
    [assets, setAssets] = useState(page.assets),
    [epoch, setEpoch] = useState(0);
  const current = useRef(form),
    base = useRef(doc),
    saved = useRef(encoded(content(doc))),
    loaded = useRef(false),
    blocked = useRef(false),
    inFlight = useRef<Promise<boolean> | null>(null),
    uploads = useRef<Promise<void> | null>(null),
    editorRef = useRef<Editor | null>(null),
    fileInput = useRef<HTMLInputElement>(null),
    saveRef = useRef<(source?: "manual" | "autosave") => Promise<boolean>>(async () => true),
    changeRef = useRef<(change: Partial<Form>) => void>(() => {}),
    disposed = useRef(false);
  useEffect(() => {
    try {
      let tab = sessionStorage.getItem("oi-note-window");
      if (!tab) {
        tab = newRequestKey();
        sessionStorage.setItem("oi-note-window", tab);
      }
      setTabId(tab);
    } catch {
      setTabId(newRequestKey());
    }
  }, []);
  function change(change: Partial<Form>) {
    const next = { ...current.current, ...change };
    current.current = next;
    setForm(next);
    const dirty = encoded(next) !== saved.current;
    setStatus(blocked.current ? "保存冲突" : dirty ? "待保存" : "已保存");
    onDirty?.(dirty);
    try {
      if (dirty) localStorage.setItem(key, JSON.stringify({ revision: base.current.revision, form: next }));
      else localStorage.removeItem(key);
    } catch {
      notify("浏览器草稿空间不足，请及时保存到云端");
    }
  }
  changeRef.current = change;
  const editor = useEditor({
    extensions: noteExtensions((kind, latex, pos) => {
      const next = prompt("编辑 LaTeX 公式", latex);
      if (next === null) return;
      const active = editorRef.current;
      if (kind === "inline") active?.chain().focus().updateInlineMath({ latex: next, pos }).run();
      else active?.chain().focus().updateBlockMath({ latex: next, pos }).run();
    }),
    content: doc.body,
    immediatelyRender: false,
    editable: !doc.deletedAt,
    editorProps: {
      attributes: { class: "note-prose", role: "textbox", "aria-label": "笔记正文", "aria-multiline": "true" },
      handleKeyDown: (view, event) => {
        const { $from, empty } = view.state.selection;
        if (
          event.key !== "Tab" ||
          event.shiftKey ||
          event.altKey ||
          event.ctrlKey ||
          !empty ||
          $from.parent.type.name !== "codeBlock"
        )
          return false;
        view.dispatch(view.state.tr.insertText("    "));
        return true;
      },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files || []);
        if (files.length) {
          void uploadFiles(files);
          return true;
        }
        return false;
      },
      handleDrop: (_view, event) => {
        const files = Array.from(event.dataTransfer?.files || []);
        if (files.length) {
          void uploadFiles(files);
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => {
      if (loaded.current) changeRef.current({ body: editor.getJSON() });
    },
    onSelectionUpdate: () => setEpoch((n) => n + 1),
    onTransaction: () => setEpoch((n) => n + 1),
  });
  editorRef.current = editor;
  useEffect(() => {
    disposed.current = false;
    return () => {
      disposed.current = true;
    };
  }, []);
  useEffect(() => {
    if (!editor || !tabId || loaded.current) return;
    let draft: any = null;
    try {
      draft = JSON.parse(localStorage.getItem(key) || "null");
    } catch {}
    if (draft?.form && !doc.deletedAt) {
      try {
        editor.commands.setContent(draft.form.body, { emitUpdate: false, errorOnInvalidContent: true });
        current.current = draft.form;
        setForm(draft.form);
        if (encoded(draft.form) !== saved.current) {
          setRecovered(true);
          setStatus("待保存");
          if (draft.revision !== doc.revision) {
            blocked.current = true;
            setConflict(true);
            setStatus("保存冲突");
          }
        } else localStorage.removeItem(key);
      } catch {
        notify("本机草稿格式异常，请导出草稿后再恢复");
      }
    }
    loaded.current = true;
    setReady(true);
  }, [editor, key, tabId]);
  useEffect(() => {
    if (doc.revision === base.current.revision) return;
    if (encoded(current.current) !== saved.current || inFlight.current) {
      blocked.current = true;
      setConflict(true);
      setStatus("保存冲突");
      return;
    }
    base.current = doc;
    saved.current = encoded(content(doc));
    current.current = content(doc);
    setForm(current.current);
    if (editor && JSON.stringify(editor.getJSON()) !== JSON.stringify(doc.body))
      editor.commands.setContent(doc.body, { emitUpdate: false });
    editor?.setEditable(!doc.deletedAt);
    setStatus("已保存");
  }, [doc.revision]);
  const save = useCallback(
    async (source: "manual" | "autosave" = "autosave"): Promise<boolean> => {
      if (!loaded.current || base.current.deletedAt) return true;
      if (inFlight.current) {
        const ok = await inFlight.current;
        if (!ok) return false;
        return saveRef.current(source);
      }
      if (blocked.current) return false;
      const value = payload(current.current),
        snapshot = JSON.stringify(value);
      if (snapshot === saved.current) return true;
      setStatus("正在保存…");
      const job = (async () => {
        try {
          const note = await noteAct<Note>("save", {
            id: doc.id,
            revision: base.current.revision,
            content: value,
            source,
          });
          base.current = note;
          saved.current = snapshot;
          const dirty = encoded(current.current) !== snapshot;
          try {
            if (dirty) localStorage.setItem(key, JSON.stringify({ revision: note.revision, form: current.current }));
            else localStorage.removeItem(key);
          } catch {}
          if (!disposed.current) {
            setRecovered(false);
            setStatus(dirty ? "待保存" : "已保存");
            onDirty?.(dirty);
            onSaved(note);
          }
          return true;
        } catch (e) {
          if (!disposed.current) {
            if (e instanceof NotesError && e.status === 409) {
              blocked.current = true;
              setConflict(true);
              setStatus("保存冲突");
            } else setStatus("保存失败 · 本机草稿已保留");
            if (source === "manual") notify((e as Error).message);
          }
          return false;
        } finally {
          inFlight.current = null;
        }
      })();
      inFlight.current = job;
      return job;
    },
    [doc.id, key, onSaved, notify],
  );
  saveRef.current = save;
  async function flush() {
    if (uploads.current) await uploads.current;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (!(await saveRef.current("manual"))) return false;
      if (encoded(current.current) === saved.current) return true;
    }
    return false;
  }
  useImperativeHandle(ref, () => ({ flush }));
  useEffect(() => {
    if (!ready || doc.deletedAt || conflict) return;
    const timer = setTimeout(() => {
      void saveRef.current();
    }, 1200);
    return () => clearTimeout(timer);
  }, [form, ready, conflict, doc.deletedAt]);
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (encoded(current.current) !== saved.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    const online = () => {
      if (!blocked.current) void saveRef.current();
    };
    const shortcut = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || doc.deletedAt) return;
      if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveRef.current("manual");
      }
      if (["f", "h"].includes(e.key.toLowerCase())) {
        e.preventDefault();
        setFind(true);
      }
    };
    window.addEventListener("beforeunload", before);
    window.addEventListener("online", online);
    window.addEventListener("keydown", shortcut);
    return () => {
      window.removeEventListener("beforeunload", before);
      window.removeEventListener("online", online);
      window.removeEventListener("keydown", shortcut);
    };
  }, [doc.deletedAt]);
  async function discard() {
    if (!confirm("放弃本机未保存的修改，使用云端最新版本？")) return;
    try {
      const latest = await notesApi<NotePage>("/" + doc.id);
      base.current = latest.note;
      current.current = content(latest.note);
      saved.current = encoded(current.current);
      setForm(current.current);
      editor?.commands.setContent(latest.note.body, { emitUpdate: false });
      blocked.current = false;
      setConflict(false);
      setRecovered(false);
      setStatus("已保存");
      localStorage.removeItem(key);
      onSaved(latest.note);
    } catch (e) {
      notify((e as Error).message);
    }
  }
  async function uploadFiles(files: File[]) {
    if (base.current.deletedAt) return;
    const prior = uploads.current;
    const job = (async () => {
      if (prior) await prior;
      setUploading(true);
      try {
        for (const file of files) {
          const data = new FormData();
          data.append("file", file);
          data.append("noteId", doc.id);
          const response = await fetch("/api/oi-notes/upload", { method: "POST", body: data, headers: ownerHeaders() }),
            result = await response.json();
          if (!response.ok) throw new Error(result.error);
          if (result.image) editorRef.current?.chain().focus().setImage({ src: result.url, alt: result.name }).run();
          else
            editorRef.current
              ?.chain()
              .focus()
              .insertContent([
                {
                  type: "paragraph",
                  content: [
                    {
                      type: "text",
                      text: result.name,
                      marks: [
                        { type: "link", attrs: { href: result.url, target: "_blank", rel: "noopener noreferrer" } },
                      ],
                    },
                  ],
                },
              ])
              .run();
          setAssets((a) => [...a, result]);
        }
      } catch (e) {
        notify((e as Error).message);
      } finally {
        setUploading(false);
        if (fileInput.current) fileInput.current.value = "";
      }
    })();
    uploads.current = job;
    await job;
    if (uploads.current === job) uploads.current = null;
  }
  async function showHistory() {
    if (!(await flush())) return;
    try {
      const latest = await notesApi<NotePage>("/" + doc.id);
      setHistory(latest.versions);
      setVersion(latest.versions.find((v) => v.revision !== base.current.revision) || latest.versions[0]);
    } catch (e) {
      notify((e as Error).message);
    }
  }
  async function restoreVersion() {
    if (!version || !(await flush())) return;
    try {
      const note = await noteAct<Note>("restore-version", {
        id: doc.id,
        revision: base.current.revision,
        version: version.revision,
      });
      base.current = note;
      current.current = content(note);
      saved.current = encoded(current.current);
      setForm(current.current);
      editor?.commands.setContent(note.body, { emitUpdate: false });
      localStorage.removeItem(key);
      onSaved(note);
      setHistory(null);
      setStatus("已保存");
      notify("版本已恢复，恢复前的内容仍在历史中");
    } catch (e) {
      notify((e as Error).message);
    }
  }
  function exportNote(format: "json" | "md" | "txt" | "html") {
    if (!editor) return;
    const title = current.current.title || "无标题笔记",
      filename = title.replace(/[\\/:*?"<>|]/g, "_");
    if (format === "json")
      download(
        filename + ".json",
        JSON.stringify(
          { format: "personal-note-1", title, body: current.current.body, tags: payload(current.current).tags },
          null,
          2,
        ),
        "application/json;charset=utf-8",
      );
    if (format === "md") download(filename + ".md", "# " + title + "\n\n" + editor.getMarkdown());
    if (format === "txt") download(filename + ".txt", title + "\n\n" + editor.getText(), "text/plain;charset=utf-8");
    if (format === "html") {
      const escaped = title.replace(
        /[&<>"']/g,
        (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
      );
      const parsed = new DOMParser().parseFromString(editor.getHTML(), "text/html");
      parsed.querySelectorAll("[data-latex]").forEach((element) => {
        element.innerHTML = renderToString(element.getAttribute("data-latex") || "", {
          output: "mathml",
          displayMode: element.getAttribute("data-type") === "block-math",
          throwOnError: false,
          trust: false,
        });
      });
      const body = parsed.body.innerHTML
        .replaceAll('src="/api/oi-notes/', 'src="' + location.origin + "/api/oi-notes/")
        .replaceAll('href="/api/oi-notes/', 'href="' + location.origin + "/api/oi-notes/");
      download(
        filename + ".html",
        `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${escaped}</title><style>body{font:18px/1.8 system-ui;max-width:1200px;margin:32px auto;padding:0 24px;color:#24364b}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccd4df;padding:8px}img{max-width:100%}pre{white-space:pre-wrap;background:#f2f4f7;padding:16px}blockquote{border-left:3px solid #ccd4df;padding-left:16px}</style><body><h1>${escaped}</h1>${body}</body></html>`,
        "text/html;charset=utf-8",
      );
    }
  }
  function link() {
    if (!editor) return;
    const old = editor.getAttributes("link").href || "",
      href = prompt("输入链接地址；留空移除链接", old);
    if (href === null) return;
    if (!href.trim()) editor.chain().focus().extendMarkRange("link").unsetLink().run();
    else if (/^(https?:\/\/|mailto:)/i.test(href.trim()))
      editor.chain().focus().extendMarkRange("link").setLink({ href: href.trim() }).run();
    else notify("请输入http、https或mailto链接");
  }
  function formula() {
    if (!editor) return;
    const latex = prompt("输入 LaTeX 公式", "E=mc^2");
    if (latex) editor.chain().focus().insertBlockMath({ latex }).run();
  }
  function searchNext(replace = false, all = false) {
    if (!editor || !needle) return;
    const ranges = findText(editor, needle);
    if (!ranges.length) {
      notify("本页没有找到该文字");
      return;
    }
    if (all) {
      const tr = editor.state.tr;
      for (const r of [...ranges].reverse()) tr.insertText(replacement, r.from, r.to);
      editor.view.dispatch(tr);
      notify(`已替换 ${ranges.length} 处`);
      return;
    }
    const range = ranges.find((r) => r.from >= editor.state.selection.to) || ranges[0];
    editor.chain().focus().setTextSelection(range).scrollIntoView().run();
    if (replace) editor.commands.insertContent(replacement);
  }
  const headings: { title: string; pos: number; level: number }[] = [];
  editor?.state.doc.descendants((node, pos) => {
    if (node.type.name === "heading")
      headings.push({ title: node.textContent || "无标题", pos, level: node.attrs.level });
  });
  function tool(label: string, Icon: typeof Bold, run: () => void, active = false, disabled = false) {
    return (
      <button
        type="button"
        className={`note-tool ${active ? "active" : ""}`}
        title={label}
        aria-label={label}
        aria-pressed={active}
        disabled={disabled}
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={run}
      >
        <Icon size={18} />
      </button>
    );
  }
  return (
    <section style={panels.style} className="note-editor" data-revision={base.current.revision}>
      <header className="note-editor-header">
        <button className="icon-button notes-editor-back" aria-label="返回笔记列表" onClick={onBack}>
          <ArrowLeft size={19} />
        </button>
        <span className="note-save-state" data-testid="note-save-state" role="status">
          {status}
        </span>
        {!doc.deletedAt && (
          <>
            <button className="button subtle small" disabled={!ready || !!doc.deletedAt} onClick={() => save("manual")}>
              <Save size={16} />
              保存
            </button>
            {tool("收藏笔记", Star, () => onChangeMark("favorite", !doc.favorite), doc.favorite)}
            {tool("置顶笔记", Pin, () => onChangeMark("pin", !doc.pinned), doc.pinned)}
            {tool("查找与替换", Search, () => setFind(!find), find)}
            {tool("正文目录", ListTree, () => setOutline(!outline), outline)}
            {tool(focused ? "退出笔记专注" : "专注笔记", focused ? Minimize2 : Maximize2, onFocus, focused)}
          </>
        )}
        <details className="more-menu">
          <summary className="icon-button" aria-label="更多笔记操作">
            <MoreHorizontal size={20} />
          </summary>
          <div onClick={(e) => e.currentTarget.parentElement?.removeAttribute("open")}>
            {!doc.deletedAt && (
              <>
                {editor && editor.isEmpty && (
                  <button
                    onClick={() => {
                      editor
                        .chain()
                        .focus()
                        .setContent({
                          type: "doc",
                          content: [
                            "题意与约束",
                            "解题思路",
                            "时间与空间复杂度",
                            "参考代码",
                            "易错点与边界用例",
                          ].flatMap((text) => [
                            { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text }] },
                            text === "参考代码"
                              ? { type: "codeBlock", attrs: { language: "cpp" } }
                              : { type: "paragraph" },
                          ]),
                        })
                        .run();
                    }}
                  >
                    <Code size={16} />
                    插入 OI 题解模板
                  </button>
                )}
                <button onClick={showHistory}>
                  <History size={16} />
                  版本历史
                </button>
                <button onClick={onDuplicate}>
                  <Copy size={16} />
                  复制笔记
                </button>
              </>
            )}
            <button onClick={() => exportNote("md")}>
              <Download size={16} />
              导出 Markdown
            </button>
            <button onClick={() => exportNote("html")}>
              <Download size={16} />
              导出 HTML
            </button>
            <button onClick={() => exportNote("txt")}>
              <Download size={16} />
              导出纯文本
            </button>
            <button onClick={() => exportNote("json")}>
              <Download size={16} />
              导出完整笔记 JSON
            </button>
            <button onClick={() => window.print()}>
              <Printer size={16} />
              打印 / 保存 PDF
            </button>
            {!doc.deletedAt && (
              <button className="danger" onClick={onTrash}>
                <Trash2 size={16} />
                移入回收站
              </button>
            )}
          </div>
        </details>
      </header>
      {doc.deletedAt && (
        <div className="notice note-trash-notice">
          笔记已在回收站中。
          <button className="button secondary small" onClick={onRestore}>
            恢复笔记
          </button>
          <button className="button subtle danger small" onClick={onPurge}>
            永久删除
          </button>
        </div>
      )}
      {(conflict || recovered) && (
        <div className="notice note-recovery">
          {conflict ? "云端有另一份修改，已暂停自动保存。本机草稿保留。" : "已恢复本机草稿，正在自动保存。"}
          <button onClick={() => exportNote("json")}>导出本机草稿</button>
          <button onClick={discard}>查看云端版本</button>
        </div>
      )}
      <div className="note-heading">
        <input
          aria-label="笔记标题"
          value={form.title}
          maxLength={500}
          placeholder="无标题笔记"
          onFocus={(e) => {
            if (e.target.value === "无标题笔记") e.target.select();
          }}
          disabled={!!doc.deletedAt}
          onChange={(e) => change({ title: e.target.value })}
        />
        <div className="note-properties">
          {doc.pointTitle && (
            <span className="linked-point" title={doc.pointTitle}>
              知识点 · {doc.pointTitle}
            </span>
          )}
          <label>
            <span>笔记本</span>
            <select
              aria-label="所属笔记本"
              value={form.notebookId || ""}
              disabled={!!doc.deletedAt}
              onChange={(e) => change({ notebookId: e.target.value || null })}
            >
              <option value="">未分类</option>
              {notebooks.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title}
                </option>
              ))}
            </select>
          </label>
          <label className="note-tags-input">
            <span>标签</span>
            <input
              aria-label="笔记标签"
              value={form.tags}
              disabled={!!doc.deletedAt}
              placeholder="逗号分隔"
              onChange={(e) => change({ tags: e.target.value })}
            />
          </label>
        </div>
      </div>
      {editor && !doc.deletedAt && (
        <div className="note-toolbar" aria-label="笔记格式工具栏">
          {tool("撤销", Undo2, () => editor.chain().focus().undo().run(), false, !editor.can().undo())}
          {tool("重做", Redo2, () => editor.chain().focus().redo().run(), false, !editor.can().redo())}
          <select
            aria-label="段落格式"
            value={editor.isActive("heading") ? String(editor.getAttributes("heading").level) : "0"}
            onChange={(e) => {
              const level = Number(e.target.value);
              if (level)
                editor
                  .chain()
                  .focus()
                  .toggleHeading({ level: level as 1 | 2 | 3 })
                  .run();
              else editor.chain().focus().setParagraph().run();
            }}
          >
            <option value="0">正文</option>
            <option value="1">标题 1</option>
            <option value="2">标题 2</option>
            <option value="3">标题 3</option>
          </select>
          <select
            aria-label="文字字号"
            value={editor.getAttributes("textStyle").fontSize || "18px"}
            onChange={(e) => editor.chain().focus().setFontSize(e.target.value).run()}
          >
            {[14, 16, 18, 20, 24, 28, 32].map((size) => (
              <option key={size} value={size + "px"}>
                {size}
              </option>
            ))}
          </select>
          {tool("加粗", Bold, () => editor.chain().focus().toggleBold().run(), editor.isActive("bold"))}
          {tool("斜体", Italic, () => editor.chain().focus().toggleItalic().run(), editor.isActive("italic"))}
          {tool(
            "下划线",
            Underline,
            () => editor.chain().focus().toggleUnderline().run(),
            editor.isActive("underline"),
          )}
          {tool("删除线", Strikethrough, () => editor.chain().focus().toggleStrike().run(), editor.isActive("strike"))}
          {tool(
            "高亮",
            Highlighter,
            () => editor.chain().focus().toggleHighlight({ color: "#fff2ad" }).run(),
            editor.isActive("highlight"),
          )}
          <label className="note-color" title="文字颜色">
            <span>A</span>
            <input
              type="color"
              aria-label="文字颜色"
              value={
                /^#[0-9a-f]{6}$/i.test(editor.getAttributes("textStyle").color || "")
                  ? editor.getAttributes("textStyle").color
                  : "#24364b"
              }
              onChange={(e) => editor.chain().focus().setColor(e.target.value).run()}
            />
          </label>
          {tool("无序列表", List, () => editor.chain().focus().toggleBulletList().run(), editor.isActive("bulletList"))}
          {tool(
            "有序列表",
            ListOrdered,
            () => editor.chain().focus().toggleOrderedList().run(),
            editor.isActive("orderedList"),
          )}
          {tool("待办清单", ListTodo, () => editor.chain().focus().toggleTaskList().run(), editor.isActive("taskList"))}
          {tool("引用", Quote, () => editor.chain().focus().toggleBlockquote().run(), editor.isActive("blockquote"))}
          {tool("代码块", Code, () => editor.chain().focus().toggleCodeBlock().run(), editor.isActive("codeBlock"))}
          {editor.isActive("codeBlock") &&
            tool("复制当前代码块", Copy, async () => {
              try {
                await navigator.clipboard.writeText(editor.state.selection.$from.parent.textContent);
                notify("代码已复制");
              } catch {
                notify("浏览器未允许复制，请选中代码后复制");
              }
            })}
          {tool("链接", Link, link, editor.isActive("link"))}
          <details className="more-menu note-table-menu">
            <summary className="note-tool" aria-label="表格操作" title="表格操作">
              <Table size={18} />
            </summary>
            <div onClick={(e) => e.currentTarget.parentElement?.removeAttribute("open")}>
              <button
                onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
              >
                插入 3 × 3 表格
              </button>
              {editor.isActive("table") && (
                <>
                  <button onClick={() => editor.chain().focus().addRowAfter().run()}>下方添加行</button>
                  <button onClick={() => editor.chain().focus().addColumnAfter().run()}>右侧添加列</button>
                  <button onClick={() => editor.chain().focus().deleteRow().run()}>删除当前行</button>
                  <button onClick={() => editor.chain().focus().deleteColumn().run()}>删除当前列</button>
                  <button onClick={() => editor.chain().focus().mergeCells().run()}>合并单元格</button>
                  <button onClick={() => editor.chain().focus().splitCell().run()}>拆分单元格</button>
                  <button onClick={() => editor.chain().focus().deleteTable().run()}>删除表格</button>
                </>
              )}
            </div>
          </details>
          {tool("左对齐", AlignLeft, () => editor.chain().focus().setTextAlign("left").run())}
          {tool("居中", AlignCenter, () => editor.chain().focus().setTextAlign("center").run())}
          {tool("右对齐", AlignRight, () => editor.chain().focus().setTextAlign("right").run())}
          {tool("分隔线", Minus, () => editor.chain().focus().setHorizontalRule().run())}
          {tool("插入公式", SquareFunction, formula)}
          {tool(
            uploading ? "上传中" : "图片与附件",
            uploading ? LoaderCircle : Paperclip,
            () => fileInput.current?.click(),
            false,
            uploading,
          )}
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            accept=".png,.jpg,.jpeg,.webp,.pdf,.docx,.xlsx,.pptx,.zip,.txt,.md,.csv,.json,.cpp,.hpp,.cc,.h,.c,.py,.java,.in,.out"
            onChange={(e) => uploadFiles(Array.from(e.target.files || []))}
          />
        </div>
      )}
      {find && (
        <div className="note-find">
          <input
            aria-label="查找文字"
            placeholder="查找"
            value={needle}
            onChange={(e) => setNeedle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") searchNext();
            }}
            autoFocus
          />
          <input
            aria-label="替换文字"
            placeholder="替换为"
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
          />
          <button onClick={() => searchNext()}>下一个</button>
          <button onClick={() => searchNext(true)}>替换</button>
          <button onClick={() => searchNext(false, true)}>全部替换</button>
          <button className="icon-button" aria-label="关闭查找" onClick={() => setFind(false)}>
            <X size={16} />
          </button>
        </div>
      )}
      <div className={`note-writing-area ${outline ? "with-outline" : ""}`}>
        {outline && (
          <PanelResize
            label="调整笔记正文目录宽度"
            target=".note-outline"
            className="notes-outline-resize"
            value={panels.widths["note-outline"]}
            min={160}
            max={() => Math.min(400, Math.max(160, panelWidth(".note-writing-area") * 0.35))}
            direction={-1}
            onChange={(width, persist) => panels.change("note-outline", width, persist)}
          />
        )}
        <div className="note-paper">
          {!ready && <p className="muted">正在打开笔记…</p>}
          <EditorContent editor={editor} />
        </div>
        {outline && (
          <aside className="note-outline">
            <strong>正文目录</strong>
            {headings.length ? (
              headings.map((h) => (
                <button
                  key={h.pos}
                  style={{ paddingLeft: 10 + (h.level - 1) * 10 }}
                  onClick={() =>
                    editor
                      ?.chain()
                      .focus()
                      .setTextSelection(h.pos + 1)
                      .scrollIntoView()
                      .run()
                  }
                >
                  {h.title}
                </button>
              ))
            ) : (
              <p>添加标题后显示目录。</p>
            )}
          </aside>
        )}
      </div>
      <footer className="note-footer">
        <span>
          {editor?.getText().replace(/\s/g, "").length.toLocaleString() || 0} 字 ·{" "}
          {new Date(base.current.updatedAt).toLocaleString("zh-CN")} 更新
        </span>
        {!!assets.length && (
          <details>
            <summary>附件 {assets.length}</summary>
            <div>
              {assets.map((asset) => (
                <a key={asset.id} href={"/api/oi-notes/assets/" + asset.id} target="_blank" rel="noreferrer">
                  {asset.name}
                  <small>{Math.ceil(asset.size / 1024)} KB</small>
                </a>
              ))}
            </div>
          </details>
        )}
      </footer>
      {history && (
        <Modal title="笔记版本历史" wide onClose={() => setHistory(null)}>
          <div className="note-version-layout">
            <div>
              {history.map((v) => (
                <button
                  className={version?.revision === v.revision ? "active" : ""}
                  key={v.revision}
                  onClick={() => setVersion(v)}
                >
                  <strong>v{v.revision}</strong>
                  <span>{new Date(v.createdAt).toLocaleString("zh-CN")}</span>
                  <small>
                    {v.source === "autosave"
                      ? "自动保存"
                      : v.source === "restore-version"
                        ? "恢复版本"
                        : v.source === "manual"
                          ? "手动保存"
                          : ((
                              {
                                original: "原始内容",
                                create: "新建",
                                duplicate: "副本",
                                import: "导入",
                                move: "移动",
                                pin: "置顶调整",
                                favorite: "收藏调整",
                                trash: "移入回收站",
                                restore: "恢复笔记",
                              } as Record<string, string>
                            )[v.source] ?? "历史版本")}
                  </small>
                </button>
              ))}
            </div>
            {version && (
              <section>
                <h3>{version.snapshot.title}</h3>
                <NoteReadOnly key={version.revision} body={version.snapshot.body} />
                <button
                  className="button primary"
                  disabled={version.revision === base.current.revision}
                  onClick={() => {
                    if (confirm("恢复此版本？当前内容也会保留在历史中。")) void restoreVersion();
                  }}
                >
                  恢复此版本
                </button>
              </section>
            )}
          </div>
        </Modal>
      )}
    </section>
  );
});
function NoteReadOnly({ body }: { body: JSONContent }) {
  const editor = useEditor(
    {
      extensions: noteExtensions(),
      content: body,
      editable: false,
      immediatelyRender: false,
      editorProps: { attributes: { class: "note-prose note-readonly" } },
    },
    [],
  );
  useEffect(() => {
    if (editor && !editor.state.doc.eq(editor.schema.nodeFromJSON(body)))
      editor.commands.setContent(body, { emitUpdate: false });
  }, [editor, body]);
  return <EditorContent editor={editor} />;
}
function findText(editor: Editor, needle: string) {
  const found: { from: number; to: number }[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    let text = "",
      positions: number[] = [];
    node.descendants((child, offset) => {
      if (child.isText) {
        text += child.text;
        for (let i = 0; i < (child.text?.length || 0); i++) positions.push(pos + 1 + offset + i);
      }
    });
    let start = 0;
    while (start < text.length && found.length < 2000) {
      const at = text.indexOf(needle, start);
      if (at < 0) break;
      found.push({ from: positions[at], to: positions[at + needle.length - 1] + 1 });
      start = at + needle.length;
    }
    return false;
  });
  return found;
}
