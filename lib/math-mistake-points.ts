import type { Outcome } from "./math-mistake-content";

type ScoreAttempt = {
  id: string;
  sourceKey: string;
  title: string;
  kind: string;
  outcome: string | null;
  occurredAt: Date | null;
};

export type MathMistakePoints = {
  total: number;
  attempts: number;
  recent: {
    id: string; title: string; kind: string; outcome: Outcome; occurredAt: string; points: number; wrongNumber: number | null;
  }[];
};

// The caller supplies attempts in testing-time order, with stable tie-breaking.
export function mathMistakePoints(attempts: ScoreAttempt[]): MathMistakePoints {
  const wrongs = new Map<string, number>();
  const recent: MathMistakePoints["recent"] = [];
  let total = 0;
  let count = 0;
  for (const attempt of attempts) {
    const { id, title, kind, outcome, occurredAt, sourceKey } = attempt;
    if (!occurredAt || (outcome !== "correct" && outcome !== "wrong" && outcome !== "skipped")) continue;
    const wrongNumber = outcome === "wrong" ? (wrongs.get(sourceKey) ?? 0) + 1 : null;
    if (wrongNumber !== null) wrongs.set(sourceKey, wrongNumber);
    const points = outcome === "correct" ? 20 : wrongNumber === null ? 0 : wrongNumber >= 3 ? -80 : -40;
    total += points;
    count++;
    recent.push({ id, title, kind, outcome, occurredAt: occurredAt.toISOString(), points, wrongNumber });
  }
  return { total, attempts: count, recent: recent.slice(-50).reverse() };
}
