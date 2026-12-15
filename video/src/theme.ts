// The console's dark roles, so the video and the product read as one system.
export const C = {
  page: "#0b0b0b",
  surface: "#191919",
  raised: "#222222",
  ink: "#efefef",
  ink2: "#a3a3a3",
  hairline: "#303030",
  accent: "#84b9f3",
  pos: "#338ced",
  neg: "#eb6263",
  neutral: "#7a7a7a",
  critical: "#ff8a80",
  criticalWash: "#3a1d1b",
  warnWash: "#33290f",
  warnInk: "#f6d58a",
} as const;

export const FONT = '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
export const MONO = '"SF Mono", Menlo, Consolas, monospace';

export const polarityColor = (p: string) => (p === "positive" ? C.pos : p === "negative" ? C.neg : C.neutral);
