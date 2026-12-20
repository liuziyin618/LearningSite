import { catalogue, readings as dictionaryReadings, pendingPhrases } from "@site/readings";

export type Accent = "UK" | "US";
export type PronunciationContext = { meaning?: string; grammar?: string; phoneticUK?: string; phoneticUS?: string };
export type PronunciationChoice = { id: string; label: string; ipa: string; context: string; recording?: string };
type Profile = { term: string; rule: string; variants: { id: string; pos: string[]; ipa: Record<Accent, string>; context: string; recordings: Partial<Record<Accent, string>>; meaningPattern?: string }[] };
const profiles = catalogue as Profile[];

export function cleanSpeechText(text: string) {
  return text.replace(/\*\*/g, "").trim();
}
function ipaVariant(rule: string, ipa: string): string | undefined {
  const value = ipa.replace(/[\s/.ːˌ()]/g, "");
  if (!value) return;
  if (rule === "ate") return /e[ɪi]t$/.test(value) ? "second" : /[əɪ]t$/.test(value) ? "first" : undefined;
  if (rule === "lead") return /[ɛe]d$/.test(value) ? "first" : /id$/.test(value) ? "second" : undefined;
  if (rule === "bow") return value.includes("aʊ") ? "first" : /[oə]ʊ/.test(value) ? "second" : undefined;
  if (rule === "sow") return /[oə]ʊ/.test(value) ? "first" : value.includes("aʊ") ? "second" : undefined;
  return value.startsWith("ˈ") ? "first" : value.includes("ˈ") ? "second" : undefined;
}

export function wordPronunciation(term: string, accent: Accent, word?: PronunciationContext) {
  const text = cleanSpeechText(term);
  const dictionary = dictionaryReadings.find(p => p.term === text.toLowerCase());
  const profile: Profile | undefined = profiles.find(p => p.term === text.toLowerCase()) ?? (dictionary && dictionary.variants.length > 1
    ? { term: dictionary.term, rule: dictionary.rule, variants: dictionary.variants.map(v => ({ ...v, context: text })) }
    : undefined);
  if (!profile) {
    const choices: PronunciationChoice[] = (dictionary?.variants ?? []).map(v => ({
      id: v.id, label: v.pos.map(p => p === "phrase" ? "短语" : p === "prefix" ? "前缀" : p + ".").join("/"),
      ipa: v.ipa[accent], context: text, recording: v.recordings[accent]
    }));
    return { text, choices, preferred: choices.length === 1 ? choices[0] : undefined };
  }
  // Use the actual card's parts of speech, not mentions of other words in its grammar notes.
  const pos = [...(word?.meaning || word?.grammar || "").matchAll(/\b(n|adj|v|vt|vi)\./g)].map(m => m[1] === "vt" || m[1] === "vi" ? "v" : m[1]);
  let variants = profile.variants.filter(v => !pos.length || v.pos.some(p => pos.includes(p)));
  if (!variants.length) variants = profile.variants;
  const choices: PronunciationChoice[] = variants.map(v => ({ id: v.id, label: v.pos.map(p => p + ".").join("/"), ipa: v.ipa[accent], context: v.context, recording: v.recordings[accent] ?? dictionary?.variants.find(d => d.id === v.id)?.recordings[accent] }));
  let preferred = choices.length === 1 ? choices[0] : undefined;
  if (!preferred) {
    const meaningMatches = variants.filter(v => v.meaningPattern && new RegExp(v.meaningPattern).test(word?.meaning ?? ""));
    if (meaningMatches.length === 1) preferred = choices.find(c => c.id === meaningMatches[0].id);
  }
  const ipa = (accent === "UK" ? word?.phoneticUK : word?.phoneticUS) || (accent === "UK" ? word?.phoneticUS : word?.phoneticUK) || "";
  const readings = [...new Set((ipa.match(/\/[^/]+\//g) ?? []).map(value => ipaVariant(profile.rule, value)).filter(Boolean))];
  if (!preferred && readings.length === 1) preferred = choices.find(c => c.id === readings[0]);
  if (!preferred && pos.length) {
    const firstSense = variants.filter(v => v.pos.includes(pos[0]));
    if (firstSense.length === 1) preferred = choices.find(c => c.id === firstSense[0].id);
  }
  return { text, choices, preferred };
}

export function pronunciationPlan(text: string, choice?: PronunciationChoice, wordButton = false) {
  if (!choice?.recording && pendingPhrases.includes(cleanSpeechText(text).toLowerCase().replaceAll("’", "'"))) {
    return { kind: "unavailable" as const, message: "该短语的完整英美录音尚待核验，暂不播放，请联系家长补充" };
  }
  if (wordButton && !choice?.recording) return { kind: "unavailable" as const, message: "本词对应读法的录音尚待核验，暂不播放；请联系家长补充读音资料" };
  return choice?.recording
    ? { kind: "recording" as const, source: choice.recording }
    : { kind: "synthesis" as const, text: choice?.context ?? cleanSpeechText(text) };
}

// Every Speak button uses Chrome's
// speechSynthesis, including words and complete phrases. Dictionary recordings
// remain reference/verification material; they do not decide whether text can be
// read aloud. This policy does not relax any word admission or IPA checks.
export function browserSpeechPlan(text: string) {
  return { kind: "synthesis" as const, text: cleanSpeechText(text) };
}

export function matchesSpeechAccent(language: string, accent: Accent): boolean {
  const wanted = accent === "UK" ? "en-gb" : "en-us";
  const lang = language.toLowerCase().replaceAll("_", "-");
  return lang === wanted || lang.startsWith(wanted + "-");
}

export function selectAccentVoice<T extends { lang: string; default?: boolean }>(voices: T[], accent: Accent): T | undefined {
  const matching = voices.filter(voice => matchesSpeechAccent(voice.lang, accent));
  return matching.find(v => v.default) ?? matching[0];
}
