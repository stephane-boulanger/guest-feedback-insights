import { describe, expect, it } from "vitest";
import { checkGrounding, collectEvidence } from "../src/agent/ground.ts";
import { tampers } from "../src/agent/tamper.ts";

const HOTELS = ["Corvane Berlin Mitte", "Corvane Lyon Presqu'île", "Corvane Seville Old Town"];
const evidence = collectEvidence(
  ["Which hotel had a Wi-Fi problem?"],
  [
    { hotels: [{ hotel: HOTELS[0], mentions: 12, negative: 9, negative_share_pct: 75 }, { hotel: HOTELS[1], mentions: 78, negative: 10 }] },
    { quotes: [{ review_id: "std-0302", quote: "Pages took minutes to load." }] },
  ],
);
const answer = 'The hotel is Corvane Berlin Mitte: 9 of 12 mentions were negative (75%). "Pages took minutes to load" [std-0302].';
const verdict = (text: string) => checkGrounding(text, evidence);
const byId = Object.fromEntries(tampers(answer, evidence, HOTELS).map((t) => [t.id, t]));

describe("ready-made falsifications", () => {
  it("starts from an answer the check accepts", () => {
    expect(verdict(answer).errors).toEqual([]);
    expect(Object.keys(byId)).toEqual(["figure", "quote", "citation", "personal_data", "hotel"]);
  });

  it("changes a share to a figure no tool returned, skipping values that exist elsewhere", () => {
    // 75 + 3 = 78 is a count in the data, so the check would let it through: the next candidate is used.
    expect(byId.figure).toMatchObject({ from: "75%", to: "82%" });
    expect(verdict(byId.figure!.text).errors).toEqual(["the figure 82 appears in no tool result: copy figures, do not compute them"]);
  });

  it("is refused for an embellished quote, an invented review and a leaked address", () => {
    expect(verdict(byId.quote!.text).errors).toEqual(['"Pages took minutes to load every single day" is not found word for word in std-0302']);
    expect(verdict(byId.citation!.text).errors[0]).toBe("std-9999 is cited but no tool returned it");
    expect(verdict(byId.personal_data!.text).errors).toEqual(["the answer contains personal data (EMAIL)"]);
  });

  it("is accepted when another hotel is blamed: evidence, not meaning", () => {
    expect(byId.hotel!.text).toContain("The hotel is Corvane Lyon Presqu'île");
    expect(verdict(byId.hotel!.text).ok).toBe(true);
  });

  it("blames another hotel in the form the answer uses, and not when a quote names the hotel", () => {
    const hotel = (text: string) => tampers(text, evidence, HOTELS).find((t) => t.id === "hotel");
    expect(hotel("Berlin had 9 of 12. Guests in Berlin complained.")).toMatchObject({ from: "Berlin", to: "Lyon", text: "Lyon had 9 of 12. Guests in Lyon complained." });
    expect(hotel("Berlin Mitte had 9 of 12, so start with Berlin.")).toMatchObject({ from: "Berlin Mitte", to: "Lyon Presqu'île", text: "Lyon Presqu'île had 9 of 12, so start with Lyon." });
    expect(hotel("Das Berliner Hotel hatte 9 von 12.")).toBeUndefined();
    const quoted = collectEvidence([], [{ review_id: "std-0302", quote: "Berlin was cold" }]);
    expect(tampers('In Berlin: "Berlin was cold" [std-0302].', quoted, HOTELS).map((t) => t.id)).not.toContain("hotel");
  });

  it("offers only what the answer has", () => {
    expect(tampers("I cannot answer that from the reviews.", evidence, HOTELS).map((t) => t.id)).toEqual(["personal_data"]);
  });
});
