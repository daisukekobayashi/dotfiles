import assert from "node:assert/strict";
import test from "node:test";
import { quoteBatch } from "../src/batch.mjs";

test("prices every order in a batch", () => {
  assert.deepEqual(quoteBatch([{ id: "a", weightKg: 2, items: 1 }, { id: "b", weightKg: 20, items: 2 }]), {
    quoted: [{ id: "a", cents: 600 }, { id: "b", cents: 3800 }],
    skipped: [],
  });
});
