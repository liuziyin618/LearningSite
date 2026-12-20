import { readings, pendingPhrases } from "@site/readings";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { acceptedWordSpellings } from "./word-spelling";
import { wordPronunciation, type PronunciationContext } from "./word-pronunciation";
let dictionary: Record<string, [string, string]> | undefined;
export function phonetics(term: string, context?: PronunciationContext) {
  if (pendingPhrases.includes(term.trim().toLowerCase().replaceAll("’", "'"))) return { uk: "", us: "", found: false };
  if (readings.some(w => w.term === term.trim().toLowerCase())) {
    const sounds = (accent: "UK" | "US") => {
      const readings = wordPronunciation(term, accent, context);
      return readings.choices.length > 1 ? readings.choices.map(c => `${c.label} ${c.ipa}`).join("；") : readings.preferred?.ipa ?? "";
    };
    return { uk: sounds("UK"), us: sounds("US"), found: true };
  }
  if (!dictionary) {
    try { dictionary = JSON.parse(readFileSync(join(process.cwd(), "data/pronunciation.json"), "utf8")); }
    catch { dictionary = {}; }
  }
  const key = term.trim().toLowerCase();
  const read = (word: string): [string, string] => Object.hasOwn(dictionary!, word) ? dictionary![word] : ["", ""];
  let [uk, us] = read(key);
  for (const alias of acceptedWordSpellings({term:key})) {
    const [aliasUK, aliasUS] = read(alias);
    // A spelling variant can supply the SAME accent. Never label UK as US.
    uk ||= aliasUK; us ||= aliasUS;
  }
  return { uk, us, found: Boolean(uk || us) };
}
