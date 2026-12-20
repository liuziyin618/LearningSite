import { z } from "zod";
import { mathCategories } from "./math-mistake-categories";

export const stages = ["未分类", "初中", "高中", "其他"] as const;
export const kinds = ["未分类", "选择题", "填空题", "解答题", "证明题", "其他"] as const;
export const difficulties = ["未标注", "基础", "中等", "较难"] as const;
export const outcomes = { correct: "正确", wrong: "错误", skipped: "未作答" } as const;
export const testOutcomes = { correct: "通过", wrong: "不通过", skipped: "未作答" } as const;
export const outcomeSchema = z.enum(["correct", "wrong", "skipped"]);
export type Outcome = keyof typeof outcomes;
export const questionSchema = z.object({
  title: z.string().trim().max(100),
  statement: z.string().trim().min(1, "请填写题目").max(12000),
  statementFormat: z.literal("image").optional(),
  answer: z.string().trim().max(4000),
  solution: z.string().trim().max(12000),
  stage: z.enum(stages),
  grade: z.string().trim().max(20),
  topic: z.string().trim().max(50),
  category: z.enum(mathCategories).optional(),
  kind: z.enum(kinds),
  difficulty: z.enum(difficulties),
  tags: z.array(z.string().trim().min(1).max(30)).max(16).transform(tags => [...new Set(tags)]),
  source: z.string().trim().max(150),
  errorNote: z.string().trim().max(2000)
});

export type MathQuestion = z.infer<typeof questionSchema>;
export const emptyQuestion: MathQuestion = {
  title: "", statement: "", answer: "", solution: "", stage: "未分类", grade: "", topic: "",
  kind: "未分类", difficulty: "未标注", tags: [], source: "", errorNote: ""
};

export const mathGradingSchema = z.object({
  suggested: z.enum(["correct", "wrong", "skipped", "uncertain"]),
  summary: z.string().trim().min(1).max(1200),
  work: z.string().trim().max(3000),
  firstError: z.string().trim().max(2000),
  nextStep: z.string().trim().max(2000)
});
export type MathGrading = z.infer<typeof mathGradingSchema>;

// Remove a source-paper label only at the start. Decimal numbers, in-text
// references, numbered subquestions, and answer choices are part of the problem.
const labelledQuestionNumber = /^第[\t ]*[0-9０-９一二三四五六七八九十百]+[\t ]*(?:道题|题)(?:[\t ]*[：:、.．。—–-]+[\t ]*|[\t ]*(?:\r?\n|$)|[\t ]+(?![\t 的中与和给])|(?=[（(]|如图|已知|若|设|求|计算|证明|下列|解方程))/u;
const numericQuestionNumber = /^[0-9０-９]{1,3}(?:[．、](?=[\t ]*(?:[\r\n$（(\p{Script=Han}]|$))|\.(?=[ \t\r\n\p{Script=Han}]|$))[\t ]*/u;

export function withoutSourceQuestionNumber(text: string) {
  return text.trim().replace(labelledQuestionNumber, "").replace(numericQuestionNumber, "").trimStart();
}

export function cleanMathQuestion(question: MathQuestion): MathQuestion {
  return {
    ...question,
    title: withoutSourceQuestionNumber(question.title),
    statement: withoutSourceQuestionNumber(question.statement)
  };
}

export function variantQuestionKey(statement: string) {
  return withoutSourceQuestionNumber(statement).normalize("NFC").replace(/\s+/g, "");
}

export function hasImageStatement(question: Pick<MathQuestion, "statement" | "statementFormat">) {
  return question.statementFormat === "image" || question.statement === "完整题面见原题图。";
}

export function mistakeQuestionKey(statement: string) {
  return withoutSourceQuestionNumber(statement).normalize("NFC")
    .replace(/[！-～]/g, char => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/\\(?:left|right)\b/g, "").replace(/\\(?:tfrac|dfrac)\b/g, "\\frac")
    .replace(/−/g, "-").replace(/\$/g, "").replace(/\s+/g, " ")
    // A space between two letters or numbers can change the meaning of a formula.
    .replace(/(?<![a-z\d]) | (?![a-z\d])/gi, "").replace(/[。.]$/, "");
}

export const maxPhotoLength = 2_700_000;
export const maxPaperSize = 30;
export const saveChatCommand = /^(?:(?:请|麻烦|帮我|确认|可以|现在|直接|(?:把|将)?(?:这道错题|这道题|这题|当前错题|当前题目|当前草稿))\s*)*(?:保存|录入|入库|加入)(?:(?:到|至|这道题|当前错题|当前题目|当前草稿|这道错题|这题|错题库|题库|吧|了|\s))*[。！!]?$/;

function normalizeQuestion(text: string) {
  return withoutSourceQuestionNumber(text).normalize("NFKC").toLowerCase()
    .replace(/\\(?:left|right)\b/g, "")
    .replace(/\\(?:tfrac|dfrac)\b/g, "\\frac")
    .replace(/\\times|\\cdot|×/g, "*")
    .replace(/−/g, "-")
    .replace(/[\s$。？！?，、,;；:：]+/g, "");
}

function searchTokens(text: string) {
  const tokens = text.match(/[a-z]+|\d+(?:\.\d+)?|[=+^*/<>−√-]|[\p{Script=Han}]+/gu) ?? [];
  return new Set(tokens.flatMap(token => /^[\p{Script=Han}]{2,}$/u.test(token)
    ? Array.from({ length: token.length - 1 }, (_, index) => token.slice(index, index + 2))
    : [token]));
}

export function similarity(query: string, question: MathQuestion) {
  const target = normalizeQuestion(question.statement);
  const input = normalizeQuestion(query);
  if (!input) return 0;
  if (target === input) return 1;
  if (input.length >= 4 && target.includes(input)) return .95;
  const matchTokens = searchTokens(input);
  const questionTokens = searchTokens(target);
  const common = [...matchTokens].filter(token => questionTokens.has(token)).length;
  const metadata = searchTokens(normalizeQuestion([question.title, question.topic, ...question.tags].join(" ")));
  const hints = [...matchTokens].filter(token => metadata.has(token)).length;
  return common / Math.max(1, Math.sqrt(matchTokens.size * questionTokens.size)) * .85 + hints / Math.max(1, matchTokens.size) * .15;
}
