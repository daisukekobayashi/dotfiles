import { quote } from "./quote.mjs";

export function quoteBatch(orders) {
  const quoted = [];
  const skipped = [];
  for (const order of orders) {
    try {
      quoted.push({ id: order.id, cents: quote(order).cents });
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      skipped.push(order.id);
    }
  }
  return { quoted, skipped };
}
