import assert from "node:assert/strict";

// The script is written by the case author, never by the procedure.
// Record before validation (including refusals) and give out one reply only.
export function controller(target, script) {
  const attempts = [];
  const expected = script.map(([op, args]) => ({ target, op, args }));
  return {
    attempts,
    attempt(call) {
      const index = attempts.length;
      attempts.push(structuredClone(call));
      assert.deepEqual(attempts[index], expected[index], "unexpected attempt #" + index);
      return structuredClone(script[index][2]);
    },
    check() {
      assert.deepEqual(attempts, expected, "missing or altered attempts");
    },
  };
}
