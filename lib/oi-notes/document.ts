import { getSchema, type JSONContent } from "@tiptap/core";
import { noteExtensions } from "./extensions";
import { UserError as AppError } from "../errors";
const schema = getSchema(noteExtensions());
const nodes = new Set([
  "doc",
  "paragraph",
  "heading",
  "text",
  "hardBreak",
  "blockquote",
  "bulletList",
  "orderedList",
  "listItem",
  "taskList",
  "taskItem",
  "horizontalRule",
  "codeBlock",
  "image",
  "table",
  "tableRow",
  "tableCell",
  "tableHeader",
  "inlineMath",
  "blockMath",
]);
const marks = new Set(["bold", "italic", "strike", "underline", "code", "link", "highlight", "textStyle"]);
const attrKeys = new Set([
  "textAlign",
  "level",
  "start",
  "type",
  "checked",
  "language",
  "src",
  "alt",
  "title",
  "width",
  "height",
  "colspan",
  "rowspan",
  "colwidth",
  "latex",
  "href",
  "target",
  "rel",
  "class",
  "color",
  "fontSize",
]);
export function safeNoteBody(value: unknown): JSONContent {
  if (JSON.stringify(value)?.length > 500000) throw new AppError("笔记正文过大，请拆分记录", 413);
  let count = 0;
  function walk(node: any, depth = 0): JSONContent {
    if (
      !node ||
      typeof node !== "object" ||
      Array.isArray(node) ||
      depth > 40 ||
      ++count > 15000 ||
      !nodes.has(node.type)
    )
      throw new AppError("笔记格式不正确");
    const result: JSONContent = { type: node.type };
    if (node.text !== undefined) {
      if (typeof node.text !== "string") throw new AppError("笔记文字格式不正确");
      result.text = node.text;
    }
    function attrs(input: any) {
      const out: Record<string, any> = {};
      if (input == null) return out;
      if (typeof input !== "object" || Array.isArray(input)) throw new AppError("格式属性不正确");
      for (const [k, v] of Object.entries(input)) {
        if (!attrKeys.has(k)) continue;
        if (v == null) {
          out[k] = v;
          continue;
        }
        if (k === "href" || k === "src") {
          if (
            typeof v !== "string" ||
            v.length > 2000 ||
            !(/^(https?:\/\/|mailto:)/i.test(v) || /^\/api\/oi-notes\/assets\/[0-9a-f-]{36}$/.test(v))
          )
            throw new AppError("链接仅支持http、https、邮件或本笔记附件");
        } else if (k === "color") {
          if (typeof v !== "string" || !/^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i.test(v))
            throw new AppError("颜色格式不正确");
        } else if (k === "fontSize") {
          if (typeof v !== "string" || !/^\d{1,2}(\.\d{1,2})?(px|pt|em|rem|%)$/.test(v))
            throw new AppError("字号格式不正确");
        } else if (k === "textAlign") {
          if (!["left", "center", "right", "justify"].includes(String(v))) throw new AppError("对齐格式不正确");
        } else if (["level", "start", "width", "height", "colspan", "rowspan"].includes(k)) {
          if (!Number.isInteger(v) || Number(v) < 1 || Number(v) > 10000) throw new AppError("格式数值不正确");
        } else if (k === "colwidth") {
          if (!Array.isArray(v) || v.length > 50 || v.some((x) => !Number.isInteger(x) || x < 1 || x > 10000))
            throw new AppError("列宽格式不正确");
        } else if (k === "checked") {
          if (typeof v !== "boolean") throw new AppError("待办格式不正确");
        } else if (typeof v !== "string" || v.length > 10000) throw new AppError("格式属性不正确");
        out[k] = v;
      }
      return out;
    }
    if (node.attrs) result.attrs = attrs(node.attrs);
    if (node.marks) {
      if (!Array.isArray(node.marks)) throw new AppError("文字格式不正确");
      result.marks = node.marks.map((m: any) => {
        if (!marks.has(m.type)) throw new AppError("文字格式不正确");
        return { type: m.type, ...(m.attrs ? { attrs: attrs(m.attrs) } : {}) };
      });
    }
    if (node.content) {
      if (!Array.isArray(node.content)) throw new AppError("正文格式不正确");
      result.content = node.content.map((n: any) => walk(n, depth + 1));
    }
    return result;
  }
  const result = walk(value);
  if (result.type !== "doc") throw new AppError("笔记正文格式不正确");
  try {
    schema.nodeFromJSON(result).check();
  } catch {
    throw new AppError("笔记正文结构不正确");
  }
  return result;
}
export function notePlainText(body: JSONContent): string {
  return (
    (body.type === "text" ? body.text || "" : body.type === "image" ? body.attrs?.alt || "" : body.attrs?.latex || "") +
    (body.content
      ?.map(notePlainText)
      .join(
        ["paragraph", "heading", "doc", "tableRow", "table", "listItem", "taskItem"].includes(body.type || "")
          ? "\n"
          : "",
      ) || "")
  );
}
