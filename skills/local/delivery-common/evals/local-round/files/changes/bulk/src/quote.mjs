import { bandFor } from "./bands.mjs";

const BULK_ITEMS = 10;
const BULK_PERCENT = 90;

export function quote({ weightKg, items }) {
  const band = bandFor(weightKg);
  const cents = band.cents * items;
  return { band: band.label, cents: items >= BULK_ITEMS ? (cents * BULK_PERCENT) / 100 : cents };
}
