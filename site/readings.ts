type Accent = "UK" | "US";
type Reading = {
  term: string;
  rule: string;
  variants: {
    id: string;
    pos: string[];
    ipa: Record<Accent, string>;
    recordings: Partial<Record<Accent, string>>;
    context?: string;
    meaningPattern?: string;
  }[];
};

// Optional dictionaries are supplied by the site operator.
export const catalogue: Reading[] = [];
export const readings: Reading[] = [];
export const pendingPhrases: string[] = [];
