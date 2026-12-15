// The fictional hotel group. Every name, person, number and address below is invented.

export const GROUP_NAME = "Corvane Hotels";

export interface Hotel {
  id: string;
  name: string;
  city: string;
  currency: "EUR" | "GBP";
  /** Share of negative theme mentions, the hotel's baseline quality. */
  negativeRate: number;
}

export const HOTELS: readonly Hotel[] = [
  { id: "lis", name: "Corvane Lisbon Riverside", city: "Lisbon", currency: "EUR", negativeRate: 0.34 },
  { id: "lyo", name: "Corvane Lyon Presqu'île", city: "Lyon", currency: "EUR", negativeRate: 0.38 },
  { id: "ber", name: "Corvane Berlin Mitte", city: "Berlin", currency: "EUR", negativeRate: 0.38 },
  { id: "sev", name: "Corvane Seville Old Town", city: "Seville", currency: "EUR", negativeRate: 0.3 },
  { id: "edi", name: "Corvane Edinburgh Canongate", city: "Edinburgh", currency: "GBP", negativeRate: 0.44 },
  { id: "bdx", name: "Corvane Bordeaux Chartrons", city: "Bordeaux", currency: "EUR", negativeRate: 0.34 },
];

/** Twelve weeks, Monday 2026-09-21 to Sunday 2026-12-13. */
export const PERIOD_START = "2026-09-21";
export const WEEKS = 12;

export const CHANNELS = ["post_stay_survey", "web_form", "mobile_app"] as const;
export type Channel = (typeof CHANNELS)[number];

export const GUEST_FIRST_NAMES = [
  "Laura", "Martin", "Sophie", "Lukas", "Elena", "Pablo", "Emma", "Jonas", "Claire", "Diego",
  "Hannah", "Marco", "Inès", "Felix", "Lucía", "Oliver", "Chloé", "Tobias", "Carmen", "Noah",
] as const;

export const GUEST_LAST_NAMES = [
  "Garnier", "Weber", "Ortega", "Fischer", "Moreau", "Navarro", "Becker", "Lambert", "Romero", "Hoffmann",
  "Dubois", "Castillo", "Wagner", "Fontaine", "Iglesias", "Keller", "Marchand", "Vidal", "Brandt", "Perrin",
] as const;

/** Staff first names may appear in praise or complaints; they are not masked (see docs/guardrails). */
export const STAFF_FIRST_NAMES = [
  "Marta", "Karim", "Beatriz", "Jan", "Aurélie", "Tomás", "Greta", "Rui", "Nadia", "Ewan",
] as const;

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
