import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("the distributed Codex rules leave git commit approval to the shared instructions", () => {
  const rules = readFileSync(new URL("../../codex/rules/user.rules", import.meta.url), "utf8");
  const blanketCommitPrefix = /pattern\s*=\s*\[\s*["']git["']\s*,\s*["']commit["']\s*,?\s*\]/;
  assert.doesNotMatch(rules, blanketCommitPrefix);
});
