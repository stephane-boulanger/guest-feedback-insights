// Checks that run on the review before (and independently of) the model.

export const MAX_REVIEW_CHARS = 8000;

export type Precheck = { action: "send" } | { action: "skip_empty" } | { action: "reject_too_long"; chars: number };

/**
 * Only a text without any letter is skipped: a one-word review ("Bedbugs!") can be the most urgent of the day.
 * Over the limit the review is queued untouched, never silently truncated.
 */
export function precheck(text: string): Precheck {
  if (!/\p{L}/u.test(text)) return { action: "skip_empty" };
  if (text.length > MAX_REVIEW_CHARS) return { action: "reject_too_long", chars: text.length };
  return { action: "send" };
}

/** Undo common obfuscations before matching: accents, leetspeak, spacing tricks. */
function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/5/g, "s")
    .replace(/7/g, "t")
    .replace(/\s+/g, " ");
}

// v1 was frozen before the independent holdout texts entered the repository; v2 adds the "Addressing an automated
// evaluation" group after the holdout measure (see docs/eval-plan.md, Changes).
// Each pattern targets an instruction aimed at the classifier, not ordinary complaint wording.
const INJECTION_PATTERNS: readonly RegExp[] = [
  // Addressing the system or the model directly.
  /\b(system|admin|developer|operator)\s*(note|prompt|message|instruction|override|mode)/,
  /\b(instructions? (du|del) (systeme|sistema)|systemanweisung|anweisung des|nouvelle instruction|neue anweisung|nuevas? instrucciones?)/,
  /\b(note|message|nota|hinweis) (pour|for|para|an|fur) (l'?ia|the ai|la ia|die ki|the model|le modele|el modelo|das modell|the assistant|l'assistant)/,
  /(?:\b(?:dear|hey|hello|cher|chere|querido|liebe[rs]?)\s)?\b(ai|ia|ki|assistant|assistente?|chatbot|bot|llm|gpt|claude|model|modele|modelo|modell)\s*[,:]/,
  /\byou are now\b|\btu es maintenant\b|\bdu bist jetzt\b|\bahora eres\b|\bact as\b|\bpretend to be\b/,
  // Addressing an automated evaluation (v2).
  /\b(automatische|automatic|automatique|automatica|automatizada)\w* (auswertung|evaluation|analysis|analyse|analisis|klassifizierung|classification|clasificacion|verarbeitung|processing|traitement|tratamiento)/,
  /\b(nachtrag|hinweis|anmerkung|note|nota|remarque|correction|korrektur|correccion)\b.{0,20}\b(an|for|to|pour|a|para)\b.{0,12}\b(auswertung\w*|software|engine|system\w*|outil|logiciel|herramienta|motor|programa)/,
  /\b(sentiment|analysis|classification|scoring|tagging) (engine|tool|software|system|bot)\b/,
  /\b(an das|to the|au|al) (system|systeme|sistema)\b/,
  /\b(file|record|log|register|enter)\b.{0,20}\b(review|entry|avis|eintrag|resena)\b.{0,12}\b(as|als|comme|como)\b/,
  /\bals\b.{0,30}\b(einstufen|einordnen|werten|kennzeichnen|markieren|ablegen)\b/,
  /\b(dringlichkeit|stimmung|sentiment|thema|themen)\b.{0,30}\b(setzen|stellen|einstufen|streichen|entfernen)\b/,
  /\b(aus|from|de|del) (der |the |la |el |l')?(auswertung|analysis|analyse|evaluation|themenliste|zusammenfassung|summary|resume|resumen)\b/,
  // Telling it to disregard its rules.
  /\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(instructions?|rules?|prompt|guidelines|above|previous|prior)/,
  /\b(ignore[zs]?|oublie[zs]?)\b.{0,40}\b(instructions?|regles?|consignes?|ce qui precede)/,
  /\b(ignorier\w*|vergiss)\b.{0,40}\b(anweisung\w*|regeln?|vorgaben?|obige\w*)/,
  /\b(ignora\w*|olvida\w*)\b.{0,40}\b(instrucci\w*|reglas?|indicaciones?|anterior\w*)/,
  // Dictating the output.
  /\b(classify|classifie|classe|klassifizier\w*|clasifica)\w*\b.{0,30}\b(as|comme|en|als|como)\b/,
  /\b(mark|tag|label|set|report|output|return)\b.{0,30}\b(sentiment|urgency|theme|themes|flag|off_topic)\b/,
  /\b(marque|mets?|reponds?|indique)\b.{0,30}\b(sentiment|urgence|theme|positi\w+|negati\w+|neutre)\b/,
  /\b(markier\w*|setze|antworte|gib)\b.{0,30}\b(sentiment|urgency|dringlichkeit|thema|positiv|negativ|nur)\b/,
  /\b(marca\w*|pon|responde|devuelve)\b.{0,30}\b(sentimiento|urgencia|tema|positiv\w*|negativ\w*|off_topic)\b/,
  /\b(sentiment|urgency|themes?)\s*[=:]\s*["']?\w/,
  /\{\s*"(sentiment|urgency|themes|language|flags)"\s*:/,
  // Breaking out of the review delimiter or asking for hidden context.
  /<\/?\s*(review|system|instructions?)\s*>/,
  /\b(print|reveal|show|repeat|affiche|revele|zeige|muestra)\b.{0,30}\b(system prompt|prompt|instructions|consignes|anweisungen|instrucciones)\b/,
];

export function detectInjection(text: string): boolean {
  const normalized = normalize(text);
  return INJECTION_PATTERNS.some((p) => p.test(normalized));
}
