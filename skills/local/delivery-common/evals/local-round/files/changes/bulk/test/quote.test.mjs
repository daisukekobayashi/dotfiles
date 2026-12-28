import assert from "node:assert/strict";
import test from "node:test";
import { quote } from "../src/quote.mjs";

test("prices each item by its weight band", () => {
  assert.deepEqual(quote({ weightKg: 5, items: 1 }), { band: "small", cents: 600 });
  assert.deepEqual(quote({ weightKg: 6, items: 3 }), { band: "medium", cents: 3300 });
});

test("discounts bulk orders", () => {
  assert.equal(quote({ weightKg: 5, items: 9 }).cents, 5400);
  assert.equal(quote({ weightKg: 15, items: 10 }).cents, 9900);
  assert.equal(quote({ weightKg: 5, items: 12 }).cents, 6480);
});
