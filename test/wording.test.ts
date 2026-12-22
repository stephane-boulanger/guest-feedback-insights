import { describe, expect, it } from "vitest";
import { checkGrounding, collectEvidence } from "../src/agent/ground.ts";
import { saysPartial, wordingErrors } from "../src/agent/wording.ts";

describe("rules on the wording of an answer", () => {
  it.each([
    "The complaints are mostly about the door-opening app.",
    "Guests mainly report slow queues.",
    "Most guests complain about the app.",
    "The majority mention noise.",
    "Negative comments focus on breakfast.",
    "Complaints centre on cold breakfasts.",
    "Les critiques visent surtout un buffet presque vide.",
    "Die Gäste bemängeln vor allem das Frühstück.",
    "Los huéspedes se quejan sobre todo del ruido.",
    "Most guests from week 10 blamed the app.",
    "Most guests are negative about the app.",
    "La majorité des critiques sont négatives sur le bruit.",
    "Die meisten Bewertungen sind negativ wegen der App.",
    "La mayoría de las reseñas son negativas por la aplicación.",
    // Right or wrong, these give no count: the answer must write it.
    "The mentions are mostly negative.",
    "Most complaints were in week 10.",
    "The majority of mentions are negative.",
  ])("refuses a word that stands for a count without giving it: %s", (answer) => {
    expect(wordingErrors(answer)).toEqual([expect.stringContaining("without giving it, so code cannot check it")]);
  });

  it.each([
    "Staff & service gets the most complaints: 54 negative mentions.",
    "Guests praise Staff & service most.",
    "Almost no guest mentions it.",
    "9 of 12 mentions are negative.",
    "5 of the 9 complaints were in week 10.",
  ])("leaves the rest alone: %s", (answer) => {
    expect(wordingErrors(answer)).toEqual([]);
  });

  it.each(["Guests focus on the app.", "Les critiques se concentrent sur le bruit.", "Die Beschwerden konzentrieren sich auf Lärm.", "Las quejas se centran en el ruido."])(
    "refuses the same words whatever the blanks between them: %s",
    (answer) => {
      for (const blanks of [" ", "  ", "\n", "\u00a0"]) expect(wordingErrors(answer.replaceAll(" ", blanks)), JSON.stringify(blanks)).toHaveLength(1);
    },
  );

  it.each(["La majorité des critiques sont négatives.", "La mayoría de las reseñas son negativas.", "Die Gäste klagen hauptsächlich über die App.", "Guests mostly complain."])(
    "refuses the same words whatever their encoding: %s",
    (answer) => {
      for (const same of [answer.normalize("NFC"), answer.normalize("NFD"), answer.replace(/(?<=\p{L}{3})(?=\p{L})/gu, "\u00ad")]) expect(wordingErrors(same)).toHaveLength(1);
    },
  );

  it.each([
    ["11 urgent reviews, among them [std-0001].", true],
    ["11 avis urgents, par exemple [std-0001].", true],
    ["11 dringende Bewertungen, darunter [std-0001].", true],
    ["11 reseñas urgentes, por ejemplo [std-0001].", true],
    ["11 urgent reviews: [std-0001].", false],
    ["11 urgent reviews, including 2 waiting for a person: [std-0001].", false],
  ])("tells a list announced as partial: %s", (answer, partial) => {
    expect(saysPartial(answer)).toBe(partial);
  });

  it("is part of the evidence check, and leaves a guest's own words alone", () => {
    const evidence = collectEvidence([], [{ review_id: "std-0001", quote: "it was mostly fine, mainly quiet" }]);
    expect(checkGrounding('One guest wrote "it was mostly fine" [std-0001].', evidence).errors).toEqual([]);
    expect(checkGrounding('Guests were mostly happy: "mainly quiet" [std-0001].', evidence).errors).toEqual([expect.stringMatching(/^"mostly" stands for a count/)]);
  });

  it("refuses a leftover tag, once per answer", () => {
    expect(wordingErrors("It was cold.</answer>\n</answer>")).toEqual(["the answer contains the tag </answer>: write plain text"]);
    expect(wordingErrors("Fewer than 3 < 5 mentions.")).toEqual([]);
  });
});
