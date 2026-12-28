import { bandFor } from "./bands.mjs";

export function quote({ weightKg, items }) {
  const band = bandFor(weightKg);
  return { band: band.label, cents: band.cents * items };
}
