export type StudyCardBlock =
  | { kind: "text" | "phonetics"; text: string }
  | { kind: "source"; text: string; url: string }
  | { kind: "example"; english: string; chinese: string }
  | { kind: "sense" | "collocation" | "derivative"; text: string; blocks: StudyCardBlock[] };
export type StudyCardSection = { title: string; blocks: StudyCardBlock[] };

// Group the existing card text without changing or guessing any vocabulary content.
export function parseStudyCard(value: string): StudyCardSection[] {
  const sections: StudyCardSection[] = [{ title: "", blocks: [] }];
  let section = sections[0];
  let derivative: Extract<StudyCardBlock, { blocks: StudyCardBlock[] }> | undefined;
  let sense: typeof derivative, collocation: typeof derivative;
  for (const raw of value.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (["词根与衍生", "依据与说明"].includes(line)) {
      section = { title: line, blocks: [] }; sections.push(section);
      derivative = sense = collocation = undefined;
      continue;
    }
    if (line.startsWith("### ")) {
      derivative = { kind: "derivative", text: line.slice(4).trim(), blocks: [] };
      section.blocks.push(derivative); sense = collocation = undefined;
      continue;
    }
    const container = derivative?.blocks ?? section.blocks;
    if (/^(?:(?:n|v|vt|vi|adj|adv|prep|pron|conj|num|art|interj)\.|习语|短语)/.test(line)) {
      sense = { kind: "sense", text: line, blocks: [] };
      container.push(sense); collocation = undefined;
      continue;
    }
    if (/^[-·•]\s+/.test(line)) {
      collocation = { kind: "collocation", text: line.replace(/^[-·•]\s+/, ""), blocks: [] };
      (sense?.blocks ?? container).push(collocation);
      continue;
    }
    const example = line.match(/^例句[：:]\s*(.*)$/);
    if (example) {
      const [english, ...translation] = example[1].split("｜");
      (collocation?.blocks ?? sense?.blocks ?? container).push({ kind: "example", english: english.trim(), chinese: translation.join("｜").trim() });
      continue;
    }
    const source = line.match(/^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/);
    if (source) { container.push({ kind: "source", text: source[1], url: source[2] }); continue; }
    if (/^(英[：:]|美[：:]|音标[：:])/.test(line)) {
      container.push({ kind: "phonetics", text: line }); continue;
    }
    // The collocation heading is still shown; it is not a new vocabulary sense.
    (sense?.blocks ?? container).push({ kind: "text", text: line });
  }
  return sections.filter(s => s.title || s.blocks.length);
}
