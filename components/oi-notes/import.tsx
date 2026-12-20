"use client";
import { useState } from "react";
import { Editor } from "@tiptap/core";
import { noteExtensions } from "@/lib/oi-notes/extensions";
import type { Notebook, Note } from "@/lib/oi-notes/types";
import { noteAct } from "./api";
export function NoteImport({
  notebooks,
  notebookId,
  notify,
  onImported,
}: {
  notebooks: Notebook[];
  notebookId: string | null;
  notify: (s: string) => void;
  onImported: (id: string) => Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null),
    [busy, setBusy] = useState(false);
  return (
    <form
      className="stack-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!file) return;
        const f = new FormData(e.currentTarget);
        setBusy(true);
        let parser: Editor | undefined;
        try {
          if (file.size > 5000000) throw Error("单次导入最多5MB，请拆分文档");
          const text = await file.text();
          let title = file.name.replace(/\.[^.]+$/, ""),
            body,
            tags: string[] = [];
          if (/\.json$/i.test(file.name)) {
            const data = JSON.parse(text);
            if (data.format === "personal-notes-1") {
              if (
                !confirm("将备份导入为新的笔记本和笔记？不会覆盖已有记录，所有笔记导入为独立笔记，附件文件需另行保留。")
              )
                return;
              const result = await noteAct("import-backup", data);
              await onImported(result.firstId || "");
              notify(`已恢复 ${result.count} 篇笔记`);
              return;
            }
            if (data.format !== "personal-note-1" || !data.body) throw Error("请选择本站导出的笔记 JSON 文件");
            title = data.title || title;
            body = data.body;
            tags = Array.isArray(data.tags) ? data.tags : [];
          } else {
            parser = new Editor({ extensions: noteExtensions(), content: "" });
            if (/\.html?$/i.test(file.name)) {
              parser.commands.setContent(text);
              title =
                new DOMParser().parseFromString(text, "text/html").querySelector("title,h1")?.textContent?.trim() ||
                title;
            } else if (/\.(md|markdown)$/i.test(file.name)) {
              title = text.match(/^#\s+(.+)$/m)?.[1] || title;
              parser.commands.setContent(text.replace(/^#\s+.+\n?/m, ""), { contentType: "markdown" });
            } else
              parser.commands.setContent({
                type: "doc",
                content: text
                  .split(/\r?\n/)
                  .map((line) => ({ type: "paragraph", ...(line ? { content: [{ type: "text", text: line }] } : {}) })),
              });
            body = parser.getJSON();
          }
          const note = await noteAct<Note>("create", {
            title: title.slice(0, 180),
            body,
            tags,
            notebookId: f.get("notebook") || null,
          });
          await onImported(note.id);
          notify("已导入为独立笔记");
        } catch (e) {
          notify((e as Error).message);
        } finally {
          parser?.destroy();
          setBusy(false);
        }
      }}
    >
      <label>
        文档文件
        <input
          type="file"
          accept=".md,.markdown,.txt,.html,.htm,.json"
          required
          onChange={(e) => setFile(e.target.files?.[0] || null)}
        />
      </label>
      <label>
        目标笔记本
        <select name="notebook" defaultValue={notebookId || ""}>
          <option value="">未分类</option>
          {notebooks.map((n) => (
            <option key={n.id} value={n.id}>
              {n.title}
            </option>
          ))}
        </select>
      </label>
      <p className="muted small-text">
        支持 Markdown、纯文本、HTML、单篇及整库 JSON（整库最多300篇）。导入创建新记录，不覆盖已有内容。JSON
        保留文字格式与笔记本层级；Markdown
        不保留颜色、字号或合并单元格。附件文件随服务器备份，导出中的附件链接仍需登录本站。
      </p>
      <button className="button primary" disabled={!file || busy}>
        {busy ? "导入中…" : "导入笔记"}
      </button>
    </form>
  );
}
