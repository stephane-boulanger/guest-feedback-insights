import { describe, expect, it } from "vitest";
import { checkGrounding, collectEvidence } from "../src/agent/ground.ts";
import { wordingErrors } from "../src/agent/wording.ts";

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
    "Most guests blamed the app in week 10.",
    "Most complaints about the app were in week 10.",
    "La plupart des plaintes portent sur le bruit en semaine 9.",
    "Die meisten Beschwerden betreffen die App.",
    "La mayoría de las quejas son sobre el ruido.",
  ])("refuses what no tool counts: %s", (answer) => {
    expect(wordingErrors(answer)).toEqual([expect.stringContaining("no tool counts that")]);
  });

  it.each([
    "Staff & service gets the most complaints: 54 negative mentions.",
    "Guests praise Staff & service most.",
    "The mentions are mostly negative.",
    "Negative mentions came mainly in weeks 9 and 10.",
    "Almost no guest mentions it.",
    "Most complaints were in week 10.",
    "Most of the complaints came in weeks 9 and 10.",
    "Most mentions are negative.",
    "The majority of the mentions were negative.",
    "La plupart des plaintes datent de la semaine 10.",
    "La plupart des mentions sont négatives.",
    "Die meisten Beschwerden kamen in Woche 10.",
    "Die meisten Erwähnungen sind negativ.",
    "La mayoría de las quejas llegaron en la semana 10.",
    "La mayoría de las menciones son negativas.",
  ])("leaves the rest alone: %s", (answer) => {
    expect(wordingErrors(answer)).toEqual([]);
  });

  it.each(["Guests focus on the app.", "Les critiques se concentrent sur le bruit.", "Die Beschwerden konzentrieren sich auf Lärm.", "Las quejas se centran en el ruido."])(
    "refuses the same words whatever the blanks between them: %s",
    (answer) => {
      for (const blanks of [" ", "  ", "\n", "\u00a0"]) expect(wordingErrors(answer.replaceAll(" ", blanks)), JSON.stringify(blanks)).toHaveLength(1);
    },
  );

  it("is part of the evidence check, and leaves a guest's own words alone", () => {
    const evidence = collectEvidence([], [{ review_id: "std-0001", quote: "it was mostly fine, mainly quiet" }]);
    expect(checkGrounding('One guest wrote "it was mostly fine" [std-0001].', evidence).errors).toEqual([]);
    expect(checkGrounding('Guests were mostly happy: "mainly quiet" [std-0001].', evidence).errors).toEqual([expect.stringMatching(/^"mostly" says/)]);
  });

  it("refuses a leftover tag, once per answer", () => {
    expect(wordingErrors("It was cold.</answer>\n</answer>")).toEqual(["the answer contains the tag </answer>: write plain text"]);
    expect(wordingErrors("Fewer than 3 < 5 mentions.")).toEqual([]);
  });
});
