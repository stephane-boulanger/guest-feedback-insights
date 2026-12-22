// Personal-data masking, applied before any model call.
//
// The model client only accepts a MaskedText, and the only way to obtain one is mask(): sending raw text is a
// type error, not a convention. Originals are never kept: the result carries counts per kind only.
//
// Scope and limits (documented in docs/design.md): e-mails, phone numbers, payment cards (Luhn), IBANs (mod 97),
// booking references (known prefixes or after a booking cue) and full names introduced by a cue (self-introduction,
// "in the name of", honorific, sign-off, or next to contact details). A bare full name with no cue is not
// detected. Measured recall on unseen formats is reported in docs/eval-plan.md (Changes), not assumed. Staff first names
// on their own are kept on purpose: they carry the praise or the complaint.

export type MaskedText = string & { readonly __brand: "MaskedText" };

export type PiiKind = "EMAIL" | "PHONE" | "CARD" | "IBAN" | "BOOKING_REF" | "NAME";

export interface MaskResult {
  text: MaskedText;
  counts: Partial<Record<PiiKind, number>>;
}

const token = (kind: PiiKind) => `[${kind}]`;

// Latin letters only, accents included: Chinese or Japanese is written with no space around an address.
const EMAIL = /[\p{Script=Latin}0-9._%+-]+@[\p{Script=Latin}0-9-]+(?:\.[\p{Script=Latin}0-9-]+)*\.\p{Script=Latin}{2,}/gu;

// Each number format is searched twice: grouped with ordinary spaces first, then with the no-break spaces (U+00A0, U+202F)
// that a web page or a bank letter puts in. In that order, the wider search only adds to what the first one hides.
const SPACE = " ";
const ANY_SPACE = " \\u00a0\\u202f";
// IBAN: country code, two check digits, then 11 to 30 alphanumerics, optionally grouped by four.
const iban = (space: string) => new RegExp(String.raw`\b[A-Z]{2}\d{2}(?:[${space}]?[A-Z0-9]){11,30}\b`, "g");
// Payment card: 13 to 19 digits, optionally grouped by spaces or dashes.
const card = (space: string) => new RegExp(String.raw`\b\d(?:[${space}-]?\d){12,18}\b`, "g");
// Phones: international (+ or 00), or national numbers starting with 0; 9 to 15 digits in total.
const phone = (space: string) =>
  new RegExp(String.raw`(?:\+|\b00)\d{1,3}(?:[${space}.\-/]?\(?\d{1,4}\)?){2,6}|\b0\d(?:[${space}.\-/]?\d{2,4}){2,5}\b`, "g");
// An area code of three digits or more, then the number whole or in two groups: 030 12345678, (020) 7946 0958. Two
// ranges of hours (0800-1200 1400-1800) are not one.
const AREA_PHONE = new RegExp(String.raw`(?:\(0\d{2,4}\)[${ANY_SPACE}]?|\b0\d{2,4}[${ANY_SPACE}.\-/])(?:\d{6,8}|\d{3,4}[${ANY_SPACE}]\d{3,4}(?!-\d{4}\b))\b`, "g");
const IBANS = [iban(SPACE), iban(ANY_SPACE)];
const CARDS = [card(SPACE), card(ANY_SPACE)];
const PHONES = [phone(SPACE), phone(ANY_SPACE), AREA_PHONE];
// One date in figures, or two: 01/10/26-31/10/26 has the shape of a phone number.
const ONE_DATE = String.raw`(?:0[1-9]|[12]\d|3[01])([-./])(?:0[1-9]|1[0-2])\1(?:19|20)?\d{2}`;
const ONLY_DATES = new RegExp(`^${ONE_DATE}(?:[ -]${ONE_DATE.replaceAll("\\1", "\\2")})?$`);

// A known prefix and a separator, or a prefix glued to a code containing a digit ("RESPONSE" is not a booking).
const BOOKING_PREFIXED =
  /\b(?:(?:BK|RSV|BKG|CNF|PNR)[-#:][A-Z0-9]{5,12}|(?:BK|RSV|RES|REF|BKG|CNF|PNR)[-#:]?(?=[A-Z]*\d)[A-Z0-9]{5,12})\b/g;
// A cue word, a few short words at most ("Mi reserva era la", "localizador por si sirve,"), then a code. v2 after the
// holdout measure: more cues, "n.º" and "réf.", codes with inner hyphens (Z8R-4610-K), filler words. v3 after the
// second blind set: dots and slashes inside codes (MX.804.13, HTR/26/00481), and a code must hold a digit in the
// pattern itself, so a filler word ("lautet") is never taken for the code and the real code after it is still seen.
const BOOKING_CUE = new RegExp(
  String.raw`\b(booking|reservation|confirmation|réservation|reservierung|buchung(?:snummer|scode)?|vorgangsnummer|reserva|referencia|localizador|dossier|référence|réf|ref(?:erence)?)` +
    String.raw`(\s*(?:ref(?:erence)?|number|no\.?|n\.?\s?º|nº|n°|nr\.?|num(?:ber|éro|ero)?|#|:|-|\.)?(?:\s+\p{L}{1,8}(?![\p{L}\p{N}]),?){0,4}\s*[:#]?\s*)` +
    String.raw`(?=[A-Z0-9./-]*\d)([A-Z0-9](?:[A-Z0-9]|[-./](?=[A-Z0-9])){4,15})\b`,
  "giu",
);
// Month names and abbreviations in the four languages, for dates written "15/Dec/2026" or "18/mai/2026".
const MONTH =
  "jan(?:uary|vier|uar)?|feb(?:ruary|ruar)?|f[eé]v(?:rier)?|m[aä]r(?:ch|s|z)?|apr(?:il)?|avr(?:il)?|abr(?:il)?|ma[iy]|mayo|" +
  "jun(?:e|i)?|juin|juil(?:let)?|jul(?:y|i)?|aug(?:ust)?|ao[uû]t?|ago(?:sto)?|sep(?:t(?:ember|embre)?)?|oct(?:ober|obre)?|" +
  "okt(?:ober)?|nov(?:ember|embre|iembre)?|dec(?:ember)?|d[eé]c(?:embre)?|dez(?:ember)?|dic(?:iembre)?|ene(?:ro)?|" +
  "febrero|marzo|junio|julio|septiembre|octubre|janv|sept";
const DATE_LIKE = new RegExp(String.raw`^\d{1,4}[-./](?:\d{1,2}|(?:${MONTH})\.?)[-./]\d{1,4}$`, "iu");
/** A booking code holds a digit, and a letter unless it is a long number; a date (15/12/2026, 15/Dec/2026) is not a code. */
const looksLikeCode = (ref: string) => /\d/.test(ref) && (/\p{L}/u.test(ref) || /^\d{6,}$/.test(ref)) && !DATE_LIKE.test(ref);

// A capitalised word, accents and hyphenated or particle names allowed.
const CAP = "\\p{Lu}[\\p{Ll}'’-]+";
const FULL_NAME = `${CAP}(?:\\s+(?:de|da|del|van|von|di|le|la)?\\s*${CAP}){1,2}`;

// Cues that introduce a full name, as regex sources (matched case-insensitively; the name itself is not).
const NAME_CUES = [
  // Self-introductions.
  "my name is", "i am", "i'm", "hello from", "greetings from", "je m['’]appelle", "je suis", "mon nom est",
  "moi,(?: c['’]est)?", "c['’]est", "les escribe", "de parte de",
  "ich bin", "ich hei(?:ß|ss)e", "mein name ist", "ich,", "me llamo", "soy", "mi nombre es", "yo,",
  // Whose name a booking or an account is in (v3).
  "in the name of", "under the name(?: of)?", "au nom de", "sous le nom(?: de)?", "auf den namen", "unter dem namen",
  "a nombre de", "al nombre de",
  // Honorifics.
  "mr\\.?", "mrs\\.?", "ms\\.?", "dr\\.?", "m\\.", "mme", "mlle", "herr", "frau", "sr\\.", "sra\\.", "señora?", "doña",
  // Labels and sign-offs.
  "guest\\s*:", "client\\s*:", "gast\\s*:", "huésped\\s*:", "name\\s*:", "nom\\s*:", "signé\\s*:", "signed\\s*:",
  "firmado\\s*:", "(?:best |kind )?regards,", "best,", "cheers,", "thanks,", "thank you,", "sincerely,",
  "(?:bien )?cordialement,", "salutations,", "merci,", "bien à vous,",
  "(?:viele |beste |liebe )?grüße,", "mit freundlichen grüßen,", "lg,", "danke,",
  "(?:un )?saludos?,", "atentamente,", "gracias,", "—", "–",
];

const CUE_PATTERN = new RegExp(`(^|[\\s(,.;:!?"«])((?i:${NAME_CUES.join("|")}))(\\s*)(${FULL_NAME})`, "gu");
// Capitalised words that open a noun phrase or a set phrase, not a name: German nouns are capitalised ("Das
// Zimmer", "Gute Lage"), and reviews end on "Vielen Dank!" or "Tolles Hotel!".
const NOT_A_NAME =
  "(?!(?:The|Our|My|This|Great|Good|Nice|Lovely|Very|Bad|Poor|Many|Thanks|" +
  "Le|La|Les|Notre|Mon|Ma|Très|Bon|Bonne|Belle|Super|Merci|Excellent|Excellente|" +
  "Der|Die|Das|Den|Dem|Des|Ein|Eine|Unser|Unsere|Mein|Meine|Gute|Guter|Gutes|Schöne|Schöner|Schönes|Tolle|Toller|Tolles|Kein|Keine|Vielen|Sehr|Leider|Alles|" +
  "El|Los|Las|Un|Una|Nuestro|Nuestra|Mi|Muy|Buen|Buena|Gran|Muchas)\\b)";
// A full name signing off the review: "…, Marco Fischer" or "… de antemano. Jonas Keller" at the very end.
const SIGNATURE_AT_END = new RegExp(`(?<=(?:^|[.!?,;:\\n])\\s*)${NOT_A_NAME}(${FULL_NAME})(?=\\s*[.!]?\\s*$)`, "u");
// A full name followed by "here" ("Chloé Castillo here, writing after…"), or by a comma and a self-introduction
// ("Nevia Wolkenried, hier meine Rückmeldung"); a comma alone is not enough ("Gute Lage, hier gibt es…").
const NAME_HERE = new RegExp(
  `${NOT_A_NAME}(${FULL_NAME})(?=\\s+(?:here|ici|hier|aquí)\\b|\\s*,\\s+(?:here(?:'s|\\s+is)?\\s+(?:my|our)|hier\\s+(?:ist\\s+|sind\\s+)?(?:mein|meine|unser|unsere)|ici\\s+(?:mon|ma|mes|notre|nos)|aquí\\s+(?:mi|mis|nuestr[ao]s?))\\b)`,
  "gu",
);
// A full name right before or after masked contact details: "Oliver Keller, [EMAIL]" or "[EMAIL] Oliver Keller",
// never across the end of a sentence.
const NEXT_TO_CONTACT_BEFORE = new RegExp(`${NOT_A_NAME}(${FULL_NAME})(?=\\s*[,(]?\\s*\\[(?:EMAIL|PHONE)\\])`, "gu");
const NEXT_TO_CONTACT_AFTER = new RegExp(`(?<=\\[(?:EMAIL|PHONE|BOOKING_REF|IBAN)\\][,)]?\\s*)${NOT_A_NAME}(${FULL_NAME})`, "gu");

function luhnValid(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

function ibanValid(raw: string): boolean {
  const iban = raw.replace(/\s+/g, "").toUpperCase();
  if (iban.length < 15 || iban.length > 34) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const value = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const digit of value) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

const digitCount = (s: string) => (s.match(/\d/g) ?? []).length;

/**
 * The card or IBAN inside a match that also took what stands next to it, an expiry date or a BIC: its start and end, the
 * longest first. It starts the match, or, for a card in groups of four, follows a short number (a room).
 */
function numberIn(match: string, valid: (candidate: string) => boolean, shape: RegExp): [number, number] | null {
  if (valid(match)) return [0, match.length];
  const groups = [...match.matchAll(/[A-Z0-9]+/g)].map((g) => ({ from: g.index, to: g.index + g[0].length }));
  for (let n = groups.length - 1; n > 0; n--) {
    for (let i = 0; i + n <= groups.length; i++) {
      const span = groups.slice(i, i + n);
      if (i > 0 && !span.every((g) => g.to - g.from === 4)) continue;
      const [from, to] = [span[0]!.from, span[n - 1]!.to];
      const part = match.slice(from, to);
      if (shape.test(part) && valid(part)) return [from, to];
    }
  }
  return null;
}
// Part of a match must also be written like a number of its kind: one booking number in ten, followed by the start of a
// phone number, passes the check digit of a card.
const IBAN_SHAPE = /^[A-Z]{2}\d{2}/;
const CARD_SHAPE = /^(?=[3-6]|2[2-7])(?:\d{13,19}|\d{4}(?:\D\d{4}){2}\D\d{3,4}|\d{2}(?:\D\d{2}){7}|\d{4}\D\d{6}\D\d{4,5})$/;
const cardValid = (candidate: string) => digitCount(candidate) >= 13 && luhnValid(candidate.replace(/\D/g, ""));

/** What a question or an answer about the reviews names, and that is not personal data. */
export interface AboutReviews {
  hotels: readonly string[];
  reviewIds: Iterable<string>;
}

/**
 * With `about`, for a question or an answer, three things stay readable: a hotel's own name ("one hotel: Corvane Berlin
 * Mitte" has the shape of a signature), the id of an existing review ("the booking review std-0185") and dates in
 * figures. Reviews are masked without it.
 */
export function mask(raw: string, about?: AboutReviews): MaskResult {
  const counts: Partial<Record<PiiKind, number>> = {};
  const hit = (kind: PiiKind) => {
    counts[kind] = (counts[kind] ?? 0) + 1;
    return token(kind);
  };
  const hotels = (about?.hotels ?? []).map((n) => n.split(/\s+/));
  const reviewIds = new Set(about?.reviewIds);
  /** Words that follow each other in one hotel's name; after a cue such as "my name is", from its first word only. */
  const isHotel = (found: string, fromFirst: boolean) => {
    const words = found.replaceAll("’", "'").replace(/'s$/, "").split(/\s+/);
    return hotels.some((h) => h.some((_, at) => (at === 0 || !fromFirst) && words.every((w, i) => h[at + i] === w)));
  };
  let text = raw;
  text = text.replace(EMAIL, () => hit("EMAIL"));
  for (const [kind, patterns, valid, shape] of [["IBAN", IBANS, ibanValid, IBAN_SHAPE], ["CARD", CARDS, cardValid, CARD_SHAPE]] as const) {
    for (const pattern of patterns) {
      text = text.replace(pattern, (m) => {
        const at = numberIn(m, valid, shape);
        return at ? m.slice(0, at[0]) + hit(kind) + m.slice(at[1]) : m;
      });
    }
  }
  for (const pattern of PHONES) {
    text = text.replace(pattern, (m) => {
      const n = digitCount(m);
      if (n < 9 || (about && ONLY_DATES.test(m))) return m;
      // Too long for one number: two written side by side.
      if (n > 15) return m.replace(/(?<!\d)\d{9,15}(?!\d)/g, () => hit("PHONE"));
      // Give back a closing parenthesis that belongs to the surrounding text: "(…, +34 600 000 017)".
      const unbalanced = (m.match(/\)/g) ?? []).length > (m.match(/\(/g) ?? []).length && m.endsWith(")");
      return hit("PHONE") + (unbalanced ? ")" : "");
    });
  }
  text = text.replace(BOOKING_PREFIXED, () => hit("BOOKING_REF"));
  text = text.replace(BOOKING_CUE, (m, cue: string, sep: string, ref: string) =>
    looksLikeCode(ref) && !reviewIds.has(ref.toLowerCase()) ? `${cue}${sep}${hit("BOOKING_REF")}` : m,
  );
  text = text.replace(
    CUE_PATTERN,
    (_m, lead: string, cue: string, space: string, name: string) => `${lead}${cue}${space}${isHotel(name, true) ? name : hit("NAME")}`,
  );
  for (const pattern of [SIGNATURE_AT_END, NAME_HERE, NEXT_TO_CONTACT_BEFORE, NEXT_TO_CONTACT_AFTER]) {
    text = text.replace(pattern, (name) => (isHotel(name, false) ? name : hit("NAME")));
  }
  return { text: text as MaskedText, counts };
}

/** Detectors reused after the model call: a quote or summary must not carry personal data back. */
export function containsDetectablePii(text: string): boolean {
  const probe = mask(text);
  return Object.keys(probe.counts).some((k) => k !== "NAME");
}
