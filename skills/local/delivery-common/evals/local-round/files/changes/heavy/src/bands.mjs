export const BANDS = [
  { label: "small", maxKg: 5, cents: 600 },
  { label: "medium", maxKg: 15, cents: 1100 },
  { label: "large", maxKg: 30, cents: 1900 },
];

export function bandFor(weightKg) {
  return BANDS.find(({ maxKg }) => weightKg <= maxKg) ?? null;
}
