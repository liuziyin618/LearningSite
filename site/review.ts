import { pronunciationWriteFields } from "@/lib/pronunciation-write-guard";
import type { PronunciationContent } from "@/lib/pronunciation-readiness";
import { UserError } from "@/lib/errors";

type Review = {
  term: string;
  pronunciationKey: string;
  scopeVerified: boolean;
  recordingsVerified: boolean;
  listened: boolean;
  activationApproved: boolean;
};

const reviews: Review[] = [];

export function canonicalDocumentTerm(term: string, meaning: string) {
  const value = term.trim().toLowerCase();
  return value === "pacific" && meaning.includes("太平洋") ? "Pacific" : value;
}

function approved(term: string, key?: string) {
  return reviews.some(r => r.term === term && r.scopeVerified && r.recordingsVerified &&
    r.listened && r.activationApproved && (key === undefined || key === r.pronunciationKey));
}

export function documentPronunciationBlock(term: string) {
  return approved(term) ? "" : `${term} 尚缺完整的英美发音核验记录，请先保留待核验草稿`;
}

export function assertDocumentPronunciationReady(term: string, bookCode: string, content?: PronunciationContent & { meaning: string; grammar: string }) {
  if (bookCode !== "grammar") return;
  if (content) {
    const { pronunciationKey } = pronunciationWriteFields({ ...content, term, bookCode });
    if (approved(term, pronunciationKey)) return;
  }
  throw new UserError(`${term} 的当前内容尚未核验，请先保存待录草稿并完成核验`, 409);
}
