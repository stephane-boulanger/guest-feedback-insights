// Two rules on the wording of an answer, a part of the evidence check. The instructions ask for both, and the models
// still broke them. Rules on words, not meaning: a false claim in other words gets through.

/**
 * Words that stand for a count without giving it, in the four languages the pipeline works in. They are refused even in a
 * right sentence ("most complaints were in week 10"): code cannot check them, and it can check the count.
 */
const MOST = [
  String.raw`mostly|mainly|chiefly|primarily|predominantly|(?<!the )most (?:of the )?(?:guests|complaints|comments|reviews|reports|quotes)|(?:the |a )?majority`,
  "surtout|principalement|majoritairement|essentiellement|la plupart|la majorité",
  "hauptsächlich|überwiegend|meistens|mehrheitlich|vor allem|die meisten",
  "principalmente|sobre todo|mayormente|la mayoría",
  "(?:focus(?:es|ed)?|cent(?:re|er)(?:s|ed|d)?) on|konzentrieren sich auf|se concentrent sur|se centran en",
].join("|");
const MOSTLY = new RegExp(String.raw`(?<!\p{L})(?:${MOST})(?!\p{L})`, "giu");
/** Words that announce a partial list, in the same four languages; before a digit they announce a count ("including 2"). */
const PARTIAL = [
  String.raw`among (?:them|these)|for (?:example|instance)|such as|including|e\.g\.`,
  "parmi (?:eux|elles|ceux-ci|celles-ci)|par exemple|notamment|entre autres",
  String.raw`darunter|zum beispiel|beispielsweise|unter anderem|z\. ?b\.`,
  String.raw`entre (?:ellos|ellas|otros|otras)|por ejemplo|p\. ?ej\.`,
].join("|");
const SAYS_PARTIAL = new RegExp(String.raw`(?<!\p{L})(?:${PARTIAL})(?!\p{L})(?!:? ?\d)`, "iu");
/** A tag such as </answer>, left over from the model's own formatting. */
const TAG = /<\/?[a-z][a-z_-]*>/i;

/** The answer says that the reviews it names are not the whole list. `answer` comes without its quotes. */
export const saysPartial = (answer: string) => SAYS_PARTIAL.test(answer.normalize("NFKC").replace(/\p{Cf}/gu, "").replace(/\s+/g, " "));

/** Empty when the wording follows both rules. `answer` comes without its quotes: a guest's words are not judged. */
export function wordingErrors(answer: string): string[] {
  // The same words are read the same way, whatever the encoding of their accents, invisible characters or blanks.
  const own = answer.normalize("NFKC").replace(/\p{Cf}/gu, "").replace(/\s+/g, " ");
  const said = [...new Set([...own.matchAll(MOSTLY)].map((m) => m[0].toLowerCase()))];
  const tag = TAG.exec(own)?.[0];
  return [
    ...said.map((w) => `"${w}" stands for a count without giving it, so code cannot check it: give the count a tool returned, or quotes as examples`),
    ...(tag ? [`the answer contains the tag ${tag}: write plain text`] : []),
  ];
}
