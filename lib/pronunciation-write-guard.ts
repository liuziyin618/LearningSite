import { createHash } from "node:crypto";
import { pronunciationReadiness, type PronunciationContent } from "./pronunciation-readiness";
import { UserError } from "./errors";

export function pronunciationContentKey(word: PronunciationContent & { bookCode: string; meaning: string; grammar: string }) {
  return createHash("sha256").update([word.term, word.bookCode, word.meaning, word.grammar, word.phoneticUK ?? "", word.phoneticUS ?? ""].join("\x1f")).digest("hex");
}
// Physical completeness is separate from permission to activate (including the
// listening/source review). Both checks are required, never a term-only whitelist.
export function pronunciationWriteFields<T extends PronunciationContent & { bookCode: string; meaning: string; grammar: string }>(word: T) {
  const result = pronunciationReadiness(word);
  if (!result.ready) throw new UserError(`${word.term}：${result.issues.join("；")}；请先保存待核验词条，不能启用学习`, 409);
  return { pronunciationKey: pronunciationContentKey(word) };
}
