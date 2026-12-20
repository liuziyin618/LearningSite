import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import TextAlign from "@tiptap/extension-text-align";
import Highlight from "@tiptap/extension-highlight";
import { TextStyle, Color, FontSize } from "@tiptap/extension-text-style";
import { BlockMath, InlineMath } from "@tiptap/extension-mathematics";
import { Markdown } from "@tiptap/markdown";

export function noteExtensions(onMath?: (kind: "inline" | "block", latex: string, pos: number) => void) {
  return [
    StarterKit.configure({
      link: {
        openOnClick: false,
        autolink: true,
        defaultProtocol: "https",
        HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" },
      },
    }),
    Image.configure({ allowBase64: false }),
    TableKit.configure({ table: { resizable: false } }),
    TaskList,
    TaskItem.configure({
      nested: true,
      HTMLAttributes: { "data-type": "taskItem" },
      a11y: { checkboxLabel: (node) => "待办：" + (node.textContent || "空白任务") },
    }),
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    Highlight.configure({ multicolor: true }),
    TextStyle,
    Color,
    FontSize,
    // The combined extension shares one KaTeX config with both node types.
    // Configure them separately so fractions and sums in block equations use display style.
    InlineMath.configure({
      katexOptions: { displayMode: false, throwOnError: false, trust: false },
      onClick: onMath ? (node, pos) => onMath("inline", node.attrs.latex, pos) : undefined,
    }),
    BlockMath.configure({
      katexOptions: { displayMode: true, throwOnError: false, trust: false },
      onClick: onMath ? (node, pos) => onMath("block", node.attrs.latex, pos) : undefined,
    }),
    Markdown.configure({ markedOptions: { gfm: true } }),
  ];
}
