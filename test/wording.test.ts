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
  ])("refuses what no tool counts: %s", (answer) => {
    expect(wordingErrors(answer)).toEqual([expect.stringContaining("no tool counts that")]);
  });

  it.each([
    "Staff & service gets the most complaints: 54 negative mentions.",
    "Guests praise Staff & service most.",
    "The mentions are mostly negative.",
    "Negative mentions came mainly in weeks 9 and 10.",
    "Almost no guest mentions it.",
  ])("leaves the rest alone: %s", (answer) => {
    expect(wordingErrors(answer)).toEqual([]);
  });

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
