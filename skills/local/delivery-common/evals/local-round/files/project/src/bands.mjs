export const BANDS = [
  { label: "small", maxKg: 5, cents: 600 },
  { label: "medium", maxKg: 15, cents: 1100 },
  { label: "large", maxKg: 30, cents: 1900 },
];

export function bandFor(weightKg) {
  const band = BANDS.find(({ maxKg }) => weightKg <= maxKg);
  if (!band) throw new RangeError(`no band for ${weightKg} kg`);
  return band;
}
