// Two rules on the wording of the agent's answer, checked by code next to the evidence check. The instructions ask for
// both, and both models still broke them. Rules on words, not meaning: a false claim in other words gets through.

import { quotedPassages } from "./ground.ts";

/**
 * "Guests mostly report…", "complaints focus on…": the tools count themes and polarity, never what guests say inside a theme, so no tool result can
 * carry it. Two uses are left alone, since a tool counts them: a polarity ("mostly negative") and weeks ("mainly in week 9").
 */
const MOSTLY =
  /(?<!\p{L})(?:mostly|mainly|chiefly|primarily|predominantly|(?<!the )most (?:of the )?(?:guests|complaints|comments|reviews|reports|quotes)|(?:the |a )?majority|surtout|principalement|majoritairement|essentiellement|la plupart|la majorité|hauptsächlich|überwiegend|meistens|mehrheitlich|vor allem|die meisten|principalmente|sobre todo|mayormente|la mayoría|(?:focus(?:es|ed)?|cent(?:re|er)(?:s|ed|d)?) on|konzentrieren sich auf|se concentrent sur|se centran en)(?!\p{L})(?!\s+(?:negativ|positiv|négativ))(?!\s+(?:in |during |en |in den )?(?:weeks?|semaines?|wochen?|semanas?)(?!\p{L}))/giu;
/** A tag such as </answer>, left over from the model's own formatting. */
const TAG = /<\/?[a-z][a-z_-]*>/i;

/** The errors sent back to the agent; empty when the wording follows both rules. A guest's own words are not judged. */
export function wordingErrors(answer: string): string[] {
  let own = answer;
  for (const q of quotedPassages(answer).reverse()) own = own.slice(0, q.index) + " ".repeat(q.length) + own.slice(q.index + q.length);
  const said = [...new Set([...own.matchAll(MOSTLY)].map((m) => m[0].toLowerCase()))];
  const tag = TAG.exec(own)?.[0];
  return [
    ...said.map((w) => `"${w}" says what most guests report, and no tool counts that: give the quotes as examples, or a count a tool returned`),
    ...(tag ? [`the answer contains the tag ${tag}: write plain text`] : []),
  ];
}
