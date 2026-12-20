import type { MathGrading, MathQuestion, Outcome } from "./math-mistake-content";

import type { MathMistakePoints } from "./math-mistake-points";

export type MistakeEvent = {
  id: string;
  occurredAt: string;
  outcome: Outcome;
  note: string;
  paperId?: string;
  paperTitle?: string;
  variant?: boolean;
};

export type MathMistakeRecord = {
  id: string;
  question: MathQuestion;
  imageId: string | null;
  masteredAt: string | null;
  childConfirmedAt: string | null;
  wrongCountAdjustment?: number;
  createdAt: string;
  updatedAt: string;
  events: MistakeEvent[];
};

export type MathPaperItem = {
  id: string;
  mistakeId: string | null;
  question: MathQuestion;
  imageId: string | null;
  variant: boolean;
  outcome: Outcome | null;
  note: string;
  review: { analysis: MathGrading; reviewedAt: string } | null;
};

export type MathPaperRecord = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  testedAt: string | null;
  note: string;
  items: MathPaperItem[];
};

export type MathMistakeData = { mistakes: MathMistakeRecord[]; papers: MathPaperRecord[]; points: MathMistakePoints };
export type MathSavedVariant = { id: string; question: MathQuestion; updatedAt: string };
export type MathMistakeDuplicate = {
  id: string; title: string; statement: string; statementFormat?: MathQuestion["statementFormat"]; imageId: string | null; createdAt: string; exact: boolean;
};
export type MathMistakeSave = { id: string } | { duplicates: MathMistakeDuplicate[]; confirmation: string | null };
export type PaperSelection = { key: string; mistakeId: string; variant?: MathQuestion; variantId?: string; title: string };

export function wrongCount(record: MathMistakeRecord) {
  return Math.max(0, 1 + (record.wrongCountAdjustment ?? 0) + record.events.filter(event => event.outcome === "wrong" && !event.variant).length);
}

export function mistakeGroupResult(record: MathMistakeRecord) {
  let variantErrors = 0;
  let correct = 0;
  for (const event of record.events) {
    if (event.outcome === "wrong" && event.variant) variantErrors++;
    if (event.outcome === "correct") correct++;
  }
  return { errors: wrongCount(record) + variantErrors, correct, tested: record.events.length };
}

export function mathImageUrl(childId: string, imageId: string) {
  return `/api/math-mistakes/image?childId=${encodeURIComponent(childId)}&id=${encodeURIComponent(imageId)}`;
}
