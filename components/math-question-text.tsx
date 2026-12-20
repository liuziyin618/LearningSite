import katex from "katex";
import { hasImageStatement, type MathQuestion } from "@/lib/math-mistake-content";
import "katex/dist/katex.min.css";

export function MathQuestionBody({ question, image, className = "mm-diagram", compact = false }: {
  question: Pick<MathQuestion, "statement" | "statementFormat" | "title">;
  image?: string | null;
  className?: string;
  compact?: boolean;
}) {
  const imageStatement = Boolean(image && hasImageStatement(question));
  return <>
    {!imageStatement && <MathQuestionText text={question.statement} />}
    {image && (!compact || imageStatement) && <img src={image} loading={compact ? "lazy" : undefined}
      className={`${className}${imageStatement ? " mm-image-statement" : ""}`}
      alt={imageStatement ? question.title || "数学题面" : "题目配图"} />}
  </>;
}

export function MathQuestionText({ text }: { text: string }) {
  const markup = /(?<!\\)(\$\$[\s\S]+?(?<!\\)\$\$|\$[^\n$]+?(?<!\\)\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/g;
  return <div className="mq-text">{text.split(markup).map((token, index) => {
    if (index % 2 === 0) return token;
    const displayMode = token.startsWith("$$") || token.startsWith("\\[");
    const length = token.startsWith("$$") || token.startsWith("\\") ? 2 : 1;
    try {
      const html = katex.renderToString(token.slice(length, -length), {
        displayMode, output: "htmlAndMathml", throwOnError: false, trust: false, maxExpand: 300, maxSize: 12
      });
      return <span key={index} className={displayMode ? "mq-display-formula" : undefined} dangerouslySetInnerHTML={{ __html: html }} />;
    } catch {
      return token;
    }
  })}</div>;
}
