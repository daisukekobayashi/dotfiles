import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const script = fileURLToPath(new URL("../../skills/local/delivery-common/scripts/resolve-tier-procedure.mjs", import.meta.url));
const fixtures = fileURLToPath(new URL("./fixtures/tier-procedure/", import.meta.url));
const run = (args, input) => spawnSync(process.execPath, [script, ...args], {
  cwd: tmpdir(),
  encoding: "utf8",
  input,
  timeout: 5000,
});

// Each fixture is replayable by hand:
//   node skills/local/delivery-common/scripts/resolve-tier-procedure.mjs -- setup/test/fixtures/tier-procedure/<case>.state.json
// <case>.expect.json holds the exit status and, for a printed result, the
// output members the case pins; members it leaves out are not compared. For
// exit 2 it may pin the exact stderr, to prove the reason.
const cases = readdirSync(fixtures)
  .filter((name) => name.endsWith(".state.json"))
  .map((name) => name.slice(0, -".state.json".length))
  .sort();

function assertSubset(actual, expected, where) {
  if (expected === null || typeof expected !== "object" || Array.isArray(expected)) {
    assert.deepEqual(actual, expected, where);
    return;
  }
  assert.ok(actual !== null && typeof actual === "object", `${where}: expected an object`);
  for (const [key, value] of Object.entries(expected)) assertSubset(actual[key], value, `${where}.${key}`);
}

test("the tier procedure fixtures cover the required behaviors", () => {
  for (const prefix of [
    "tier-rise-mid-round", "never-lighten", "rounds-carry-into-heavier-column",
    "security-persists", "security-focus-", "user-limit-", "malformed-", "unknown-",
  ]) {
    assert.ok(cases.some((name) => name.startsWith(prefix)), prefix);
  }
});

for (const name of cases) {
  test(`tier procedure fixture: ${name}`, () => {
    const file = path.join(fixtures, `${name}.state.json`);
    const expected = JSON.parse(readFileSync(path.join(fixtures, `${name}.expect.json`), "utf8"));
    const fromFile = run(["--", file]);
    const fromStdin = run(["--", "-"], readFileSync(file, "utf8"));
    for (const result of [fromFile, fromStdin]) {
      assert.equal(result.status, expected.status, result.stderr);
      if (expected.status === 2) {
        assert.equal(result.stdout, "");
        assert.match(result.stderr, /^resolve-tier-procedure: /);
        if (expected.stderr !== undefined) assert.equal(result.stderr, expected.stderr);
        continue;
      }
      const output = JSON.parse(result.stdout);
      assert.equal(output.version, 1);
      assert.equal(output.outcome, expected.status === 3 ? "unknown" : "resolved");
      assert.equal(output.unknown.length > 0, expected.status === 3);
      assertSubset(output, expected.output, name);
    }
    assert.equal(fromFile.stdout, fromStdin.stdout);
  });
}

test("tier procedure usage errors exit 2 without output", () => {
  for (const args of [[], ["state.json"], ["--"], ["--", "a.json", "b.json"]]) {
    const result = run(args);
    assert.equal(result.status, 2, JSON.stringify(args));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^usage: resolve-tier-procedure\.mjs/);
  }
  const missing = run(["--", path.join(fixtures, "no-such-case.state.json")]);
  assert.equal(missing.status, 2);
  assert.equal(missing.stdout, "");
});
