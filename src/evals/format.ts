// Check values at a readable precision: counts and milliseconds whole, small costs with two significant digits.
export function formatCheckValue(v: number | null, none = "n/a", threshold = ""): string {
  if (v === null) return none;
  // A value reads in the unit of the threshold it is held to.
  if (threshold.endsWith("%")) return `${Math.round(v * 1000) / 10}%`;
  if (Number.isInteger(v)) return String(v);
  if (Math.abs(v) < 0.01) return v.toPrecision(2);
  return v.toFixed(3);
}
