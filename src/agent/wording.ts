// Two rules on the wording of an answer, a part of the evidence check. The instructions ask for both, and the models
// still broke them. Rules on words, not meaning: a false claim in other words gets through.

/** What says "most guests" or "most of what they say", in the four languages of the reviews the pipeline reads. */
const MOST = [
  String.raw`mostly|mainly|chiefly|primarily|predominantly|(?<!the )most (?:of the )?(?:guests|complaints|comments|reviews|reports|quotes)|(?:the |a )?majority`,
  "surtout|principalement|majoritairement|essentiellement|la plupart|la majorité",
  "hauptsächlich|überwiegend|meistens|mehrheitlich|vor allem|die meisten",
  "principalmente|sobre todo|mayormente|la mayoría",
  "(?:focus(?:es|ed)?|cent(?:re|er)(?:s|ed|d)?) on|konzentrieren sich auf|se concentrent sur|se centran en",
].join("|");
/** Words that may stand before a week or a polarity without adding a claim: "most complaints *were* in week 10". */
const LINK = [
  "of the|complaints|mentions|comments|reviews|are|were|came|come|fell|fall|occurred|happened",
  "des|les|plaintes|critiques|mentions|avis|commentaires|sont|étaient|datent|tombent|viennent",
  "der|beschwerden|erwähnungen|bewertungen|kommentare|sind|waren|kamen|kommen|fielen|fallen|liegen|lagen|stammen",
  "de las|de los|las|los|quejas|menciones|reseñas|comentarios|son|fueron|están|llegaron|cayeron",
].join("|");
const WEEK = String.raw`(?:in |during |from |en |de |pendant |in den |in der |aus |durante )?(?:la |las |les |el |den |der )?(?:weeks?|semaines?|(?:kalender)?wochen?|semanas?)(?!\p{L})`;
/**
 * "Guests mostly report…", "complaints focus on…": the tools count themes, polarity and weeks, never what guests say inside a
 * theme, so no tool result can carry it. What a tool counts is left alone: "mostly negative", "most complaints were in week 10".
 */
const MOSTLY = new RegExp(String.raw`(?<!\p{L})(?:${MOST})(?!\p{L})(?!(?:\s+(?:${LINK})(?!\p{L})){0,4}\s+(?:(?:negativ|positiv|négativ)|${WEEK}))`, "giu");
/** A tag such as </answer>, left over from the model's own formatting. */
const TAG = /<\/?[a-z][a-z_-]*>/i;

/** Empty when the wording follows both rules. `answer` comes without its quotes: a guest's words are not judged. */
export function wordingErrors(answer: string): string[] {
  const own = answer.replace(/\s+/g, " ");
  const said = [...new Set([...own.matchAll(MOSTLY)].map((m) => m[0].toLowerCase()))];
  const tag = TAG.exec(own)?.[0];
  return [
    ...said.map((w) => `"${w}" says what most guests report, and no tool counts that: give the quotes as examples, or a count a tool returned`),
    ...(tag ? [`the answer contains the tag ${tag}: write plain text`] : []),
  ];
}
