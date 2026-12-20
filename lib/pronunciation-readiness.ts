import { wordPronunciation, type PronunciationContext } from "./word-pronunciation";

export type PronunciationContent = PronunciationContext & { term: string; bookCode?: string };
export function pronunciationReadiness(word: PronunciationContent) {
  const issues: string[] = [];
  for (const accent of ["UK", "US"] as const) {
    const label = accent === "UK" ? "英式" : "美式";
    const field = accent === "UK" ? word.phoneticUK : word.phoneticUS;
    const readings = wordPronunciation(word.term, accent, word);
    if (!field?.trim()) issues.push(`缺${label}音标`);
    if (!readings.choices.length || readings.choices.some(c => !c.recording || !c.ipa)) issues.push(`缺对应词条的${label}录音`);
    if (readings.choices.length && !readings.preferred) issues.push(`${label}读法与当前词性或释义不明确`);
    if (field?.trim() && readings.preferred && !field.includes(readings.preferred.ipa)) issues.push(`${label}音标与当前读法不匹配`);
    const printed = field?.match(/\/[^/]+\//g) ?? [];
    if (field?.trim() && (!printed.length || printed.some(ipa => !readings.choices.some(c => c.ipa === ipa)))) issues.push(`${label}音标不在对应核验资料中`);
  }
  return { ready: issues.length === 0, issues };
}
