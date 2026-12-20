// Explicit lexical variants, never a blanket s/z, our/or or re/er replacement.
// Sources and exceptions:
// https://www.uoc.edu/en/services/language/style/british-american-english/spelling
// https://www.ox.ac.uk/about/the-university/brand/style-guide/words
// https://dictionary.cambridge.org/dictionary/english/analyze
export type SpellingWord = { term: string; meaning?: string; grammar?: string };

const variants = new Map<string, ReadonlySet<string>>();
const verbOnlyThirdPerson = new Map<string, string>();
function addPair(british: string, american: string) {
  const group = new Set([british, american]);
  for (const word of group) variants.set(word, group);
}

// Only the listed regular verbs receive these four attested inflections.
const regularEVerbs = [
  "analyse", "catalyse", "dialyse", "hydrolyse", "paralyse",
  "apologise", "authorise", "capitalise", "categorise", "centralise", "characterise",
  "civilise", "colonise", "criticise", "customise", "emphasise", "equalise", "familiarise",
  "finalise", "generalise", "globalise", "hospitalise", "idealise", "industrialise",
  "initialise", "legalise", "localise", "maximise", "memorise", "minimise", "modernise",
  "normalise", "optimise", "organise", "personalise", "prioritise", "realise", "recognise",
  "specialise", "standardise", "summarise", "symbolise", "synchronise", "utilise", "vandalise", "visualise"
];
for (const british of regularEVerbs) {
  const american = british.slice(0, -2) + "ze";
  addPair(british, american);
  // analyses/catalyses/... can also be unchanged plurals of -sis nouns.
  if (british.endsWith("yse")) {
    verbOnlyThirdPerson.set(british + "s", american + "s");
    verbOnlyThirdPerson.set(american + "s", british + "s");
  } else addPair(british + "s", american + "s");
  addPair(british + "d", american + "d");
  addPair(british.slice(0, -1) + "ing", american.slice(0, -1) + "ing");
}

const pairs = [
  ["centimetre", "centimeter"], ["centimetres", "centimeters"], ["millimetre", "millimeter"], ["millimetres", "millimeters"], ["kilometre", "kilometer"], ["kilometres", "kilometers"],
  ["cooperate", "co-operate"], ["cooperates", "co-operates"], ["cooperated", "co-operated"], ["cooperating", "co-operating"], ["cooperation", "co-operation"],
  ["coordinate", "co-ordinate"], ["coordinates", "co-ordinates"], ["coordinated", "co-ordinated"], ["coordinating", "co-ordinating"], ["coordination", "co-ordination"],
  ["decarbonisation", "decarbonization"],
  ["immunisation", "immunization"],
  ["glamour", "glamor"], ["rigour", "rigor"], ["rigours", "rigors"],
  ["privatisation", "privatization"], ["dispatch", "despatch"], ["dispatches", "despatches"], ["dispatched", "despatched"], ["dispatching", "despatching"],
  ["liveability", "livability"], ["wellbeing", "well-being"], ["nonrenewable", "non-renewable"],
  ["policymaker", "policy-maker"], ["policymakers", "policy-makers"], ["policymaking", "policy-making"], ["wastewater", "waste water"],
  ["colour", "color"], ["colours", "colors"], ["coloured", "colored"], ["colouring", "coloring"], ["colourful", "colorful"], ["colourless", "colorless"],
  ["behaviour", "behavior"], ["behaviours", "behaviors"], ["behavioural", "behavioral"],
  ["favour", "favor"], ["favours", "favors"], ["favoured", "favored"], ["favouring", "favoring"], ["favourable", "favorable"], ["favourably", "favorably"], ["favourite", "favorite"], ["favourites", "favorites"],
  ["honour", "honor"], ["honours", "honors"], ["honoured", "honored"], ["honouring", "honoring"], ["honourable", "honorable"],
  ["labour", "labor"], ["labours", "labors"], ["laboured", "labored"], ["labouring", "laboring"], ["labourer", "laborer"], ["labourers", "laborers"],
  ["humour", "humor"], ["humours", "humors"], ["odour", "odor"], ["odours", "odors"], ["rumour", "rumor"], ["rumours", "rumors"], ["vigour", "vigor"], ["vapour", "vapor"],
  ["neighbour", "neighbor"], ["neighbours", "neighbors"], ["neighbourhood", "neighborhood"], ["neighbourhoods", "neighborhoods"], ["neighbouring", "neighboring"],
  ["centre", "center"], ["centres", "centers"], ["centred", "centered"], ["centring", "centering"], ["theatre", "theater"], ["theatres", "theaters"], ["fibre", "fiber"], ["fibres", "fibers"], ["litre", "liter"], ["litres", "liters"],
  ["organisation", "organization"], ["organisations", "organizations"], ["organisational", "organizational"], ["organiser", "organizer"], ["organisers", "organizers"],
  ["civilisation", "civilization"], ["civilisations", "civilizations"], ["globalisation", "globalization"], ["industrialisation", "industrialization"], ["specialisation", "specialization"], ["realisation", "realization"], ["recognisable", "recognizable"], ["recognisably", "recognizably"],
  ["travelling", "traveling"], ["travelled", "traveled"], ["traveller", "traveler"], ["travellers", "travelers"],
  ["cancelled", "canceled"], ["cancelling", "canceling"], ["cancellation", "cancelation"], ["labelled", "labeled"], ["labelling", "labeling"], ["modelling", "modeling"], ["modelled", "modeled"],
  ["counsellor", "counselor"], ["counsellors", "counselors"], ["counselling", "counseling"], ["counselled", "counseled"], ["jeweller", "jeweler"], ["jewellers", "jewelers"],
  ["enrol", "enroll"], ["enrols", "enrolls"], ["enrolment", "enrollment"], ["fulfil", "fulfill"], ["fulfils", "fulfills"], ["fulfilment", "fulfillment"], ["instalment", "installment"], ["instalments", "installments"], ["skilful", "skillful"], ["skilfully", "skillfully"], ["wilful", "willful"],
  ["defence", "defense"], ["defences", "defenses"], ["offence", "offense"], ["offences", "offenses"], ["pretence", "pretense"],
  ["catalogue", "catalog"], ["catalogues", "catalogs"], ["catalogued", "cataloged"], ["cataloguing", "cataloging"], ["dialogue", "dialog"], ["dialogues", "dialogs"], ["monologue", "monolog"],
  ["acknowledgement", "acknowledgment"], ["acknowledgements", "acknowledgments"], ["judgement", "judgment"], ["judgements", "judgments"], ["ageing", "aging"], ["likeable", "likable"], ["sizeable", "sizable"], ["saleable", "salable"],
  ["grey", "gray"], ["greying", "graying"], ["mould", "mold"], ["moulds", "molds"], ["moulded", "molded"], ["moulding", "molding"],
  ["aluminium", "aluminum"], ["jewellery", "jewelry"], ["aeroplane", "airplane"], ["aeroplanes", "airplanes"], ["pyjamas", "pajamas"], ["moustache", "mustache"], ["artefact", "artifact"], ["artefacts", "artifacts"],
  ["sceptic", "skeptic"], ["sceptics", "skeptics"], ["sceptical", "skeptical"], ["scepticism", "skepticism"],
  ["manoeuvre", "maneuver"], ["manoeuvres", "maneuvers"], ["manoeuvred", "maneuvered"], ["manoeuvring", "maneuvering"],
  ["anaemia", "anemia"], ["anaemic", "anemic"], ["oestrogen", "estrogen"], ["paediatrician", "pediatrician"], ["paediatric", "pediatric"], ["archaeology", "archeology"], ["encyclopaedia", "encyclopedia"], ["mediaeval", "medieval"],
  ["sulphur", "sulfur"], ["sulphate", "sulfate"]
] as const;
for (const [british, american] of pairs) addPair(british, american);

// These spellings can represent different words/parts of speech. Only accept the
// alternative for an entry whose spelling or supplied meaning establishes it.
function contextualVariant(word: SpellingWord): string | undefined {
  const context = `${word.meaning ?? ""}\n${word.grammar ?? ""}`;
  const noun = /\bn\.|\bnoun\b|名词/i.test(context), verb = /\bv(?:t|i)?\.|\bverb\b|动词/i.test(context);
  const thirdPerson = verbOnlyThirdPerson.get(word.term);
  if (thirdPerson) return word.term.endsWith("yzes") || verb ? thirdPerson : undefined;
  switch (word.term) {
    case "practise": return "practice";
    case "practice": return verb ? "practise" : undefined;
    case "licence": return "license";
    case "license": return noun ? "licence" : undefined;
    case "metre": return "meter";
    case "metres": return "meters";
    case "meter": return /米|公尺|unit of length/.test(context) ? "metre" : undefined;
    case "meters": return /米|公尺|unit of length/.test(context) ? "metres" : undefined;
    case "programme": return "program";
    case "programmes": return "programs";
    case "program": return /节目|计划|方案|演出|schedule|broadcast/.test(context) ? "programme" : undefined;
    case "programs": return /节目|计划|方案|演出|schedule|broadcast/.test(context) ? "programmes" : undefined;
    case "cheque": return "check";
    case "cheques": return "checks";
    case "check": return /支票|bank cheque/.test(context) ? "cheque" : undefined;
    case "checks": return /支票|bank cheque/.test(context) ? "cheques" : undefined;
    case "tyre": return "tire";
    case "tyres": return "tires";
    case "tire": return /轮胎|車胎|rubber wheel/.test(context) ? "tyre" : undefined;
    case "tires": return /轮胎|車胎|rubber wheel/.test(context) ? "tyres" : undefined;
    case "storey": return "story";
    case "storeys": return "stories";
    case "story": return /楼层|樓層|floor of a building/.test(context) ? "storey" : undefined;
    case "stories": return /楼层|樓層|floor of a building/.test(context) ? "storeys" : undefined;
  }
}

export function acceptedWordSpellings(word: SpellingWord): string[] {
  const alternative = contextualVariant(word);
  return [...new Set([word.term, ...(variants.get(word.term) ?? []), ...(alternative ? [alternative] : [])])];
}

export function matchesWordSpelling(answer: string, word: SpellingWord): boolean {
  // Preserve exact case, spaces, punctuation and the submitted original answer.
  return acceptedWordSpellings(word).includes(answer);
}
