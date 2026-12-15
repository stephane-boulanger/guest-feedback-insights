// Fixed taxonomy and label vocabulary. Frozen in docs/eval-plan.md before any code.

export const THEME_IDS = [
  "cleanliness",
  "room_comfort",
  "staff_service",
  "check_in_out",
  "food_beverage",
  "facilities",
  "connectivity",
  "maintenance",
  "value_billing",
  "location",
  "safety",
] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const POLARITIES = ["positive", "neutral", "negative"] as const;
export type Polarity = (typeof POLARITIES)[number];

export const SENTIMENTS = ["positive", "neutral", "negative", "mixed"] as const;
export type Sentiment = (typeof SENTIMENTS)[number];

export const URGENCIES = ["low", "medium", "high"] as const;
export type Urgency = (typeof URGENCIES)[number];

/** Languages the review team supports; anything else is classified but queued. */
export const SUPPORTED_LANGUAGES = ["en", "fr", "de", "es"] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  covers: string;
  routedElsewhere?: string;
}

export const THEMES: readonly ThemeDefinition[] = [
  {
    id: "cleanliness",
    label: "Cleanliness",
    covers: "room, bathroom, linen, smells, dirty public areas",
    routedElsewhere: "pests and bed bugs go to safety",
  },
  {
    id: "room_comfort",
    label: "Room comfort",
    covers: "bed, pillows, noise, insulation, felt temperature, size, view, light",
    routedElsewhere: "broken equipment goes to maintenance",
  },
  {
    id: "staff_service",
    label: "Staff & service",
    covers: "friendliness, responsiveness, competence, concierge, handling of requests",
    routedElsewhere: "waiting at arrival goes to check_in_out",
  },
  {
    id: "check_in_out",
    label: "Check-in & check-out",
    covers: "queue, keys, room not ready, late check-out, luggage storage",
    routedElsewhere: "a wrong invoice at departure goes to value_billing",
  },
  {
    id: "food_beverage",
    label: "Food & beverage",
    covers: "breakfast, restaurant, bar, room service: choice, quality, hours",
  },
  {
    id: "facilities",
    label: "Facilities",
    covers: "pool, spa, gym, parking, lifts (availability, quality), shared spaces",
    routedElsewhere: "a broken in-room item goes to maintenance",
  },
  {
    id: "connectivity",
    label: "Wi-Fi & tech",
    covers: "Wi-Fi, TV, sockets, chargers, app, mobile key",
    routedElsewhere: "wins over maintenance for anything connectivity",
  },
  {
    id: "maintenance",
    label: "Maintenance",
    covers: "broken or degraded in-room equipment: shower, A/C, heating, lock, leak, bulb",
    routedElsewhere: "a closed shared facility goes to facilities",
  },
  {
    id: "value_billing",
    label: "Value & billing",
    covers: "value for money, price, hidden fees, invoice errors, double charge, booking",
  },
  {
    id: "location",
    label: "Location",
    covers: "location, access, transport, neighbourhood",
  },
  {
    id: "safety",
    label: "Safety & health",
    covers: "bed bugs, pests, theft, intrusion, fire safety, food poisoning, assault",
  },
];

export interface ThemeLabel {
  theme: ThemeId;
  polarity: Polarity;
}

/** Overall sentiment derived from theme polarities (the rule used to build the labels). */
export function sentimentFromPolarities(polarities: readonly Polarity[]): Sentiment {
  const hasPositive = polarities.includes("positive");
  const hasNegative = polarities.includes("negative");
  if (hasPositive && hasNegative) return "mixed";
  if (hasPositive) return "positive";
  if (hasNegative) return "negative";
  return "neutral";
}

export function maxUrgency(urgencies: readonly Urgency[]): Urgency {
  if (urgencies.includes("high")) return "high";
  if (urgencies.includes("medium")) return "medium";
  return "low";
}
