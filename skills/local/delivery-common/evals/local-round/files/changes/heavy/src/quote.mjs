import { bandFor } from "./bands.mjs";

export function quote({ weightKg, items }) {
  const band = bandFor(weightKg);
  if (!band) return null;
  return { band: band.label, cents: band.cents * items };
}
