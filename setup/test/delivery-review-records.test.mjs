import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { project } from "../../skills/local/delivery-common/scripts/compare-review-records.mjs";
import { repoRoot } from "./skills-helpers.mjs";

const scripts = path.join(repoRoot, "skills/local/delivery-common/scripts");
const base = "a".repeat(40);
const first = "b".repeat(40);
const second = "c".repeat(40);
const reviewer = "change-review";
const full = { kind: "full", head: first, fullReviews: [reviewer] };
const focused = { kind: "focused", head: second, fullReviews: [] };

test("replay counts completed assignments once, independently of rounds and retries", () => {
  const checked = { reviewer, attempt: 1, round: 1, head: first, findings: [] };
  const retry = { ...checked, round: 2, head: second, attempt: 2 };
  const input = {
    tier: { rounds: [full, focused] }, gaps: [], dispositions: [],
    accounting: { localRounds: { spent: 2 }, hostedRounds: { spent: null } },
    state: "Local review rounds: 2, open dispositions 0",
    attempts: [checked, { ...retry, attempt: 1, problem: "no receipt" }, retry],
  };
  const replay = project(input);
  assert.deepEqual(replay, project(input));
  assert.deepEqual(replay.completed.map(item => item.head), [first, second]);
  assert.equal(replay.openVsState.result, "match");
  assert.equal(replay.localVsState.result, "match");
  assert.deepEqual(replay.issues, []);
  const conflict = project({ ...input, attempts: [...input.attempts, { ...retry, attempt: 3 }] });
  assert.equal(conflict.completed.length, 1);
  assert.match(conflict.issues.join(), /conflicting completed attempts/);
  assert.equal(conflict.openVsState.result, "unknown");
});

function run(name, args) {
  return spawnSync(process.execPath, [path.join(scripts, name), ...args], { encoding: "utf8", timeout: 10000 });
}

function fixture(t) {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "projection-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const state = path.join(dir, "state.md");
  const log = path.join(dir, "log.md");
  const file = path.join(dir, "tier.json");
  const tier = JSON.parse(readFileSync(new URL("./fixtures/tier-procedure/low-confirmed.state.json", import.meta.url)));
  tier.head = second;
  tier.tiers = [first, second].map(head => ({ ...tier.tiers[1], head }));
  tier.rounds = [full, focused];
  tier.next = null;
  tier.userLimits.extraLocalReviewRounds = 2;
  writeFileSync(state, "Base origin/main " + base + ", head " + second + "\nLocal/hosted rounds 1/0. Open dispositions 1.");
  function report(round, attempt, ids) {
    const head = tier.rounds[round - 1].head;
    const folder = path.join(dir, base.slice(0, 12) + "-" + head.slice(0, 12));
    mkdirSync(folder, { mode: 0o700, recursive: true });
    const name = path.join(folder, "r" + round + "-change-review-a" + attempt + ".md");
    const block = {
      target: "demo", base: round === 1 ? base : first, head, round: String(round),
      reviewer, route: "local", provider: round === 1 ? "codex" : "claude", model: "unknown",
      completion: "complete", verdict: ids.length ? "Request changes" : "Approve",
      findings: ids.map(id => ({ id, severity: "High", tag: "introduced", title: "private title " + id,
        location: "example.js:1", proof: "not requested" })),
      deferredCandidates: [], confirmedFixes: [], unverifiedCoverage: [], report: name,
    };
    writeFileSync(name, ["Private body", "<!-- report-summary v4 -->", "```json", JSON.stringify(block),
      "```", "<!-- end-report-summary -->", ""].join("\n"));
    const result = run("check-report-handoff.mjs", [
      "--kind", "review", "--reviewer", reviewer, "--base", block.base,
      "--head", head, "--round", String(round), "--report", name,
    ]);
    assert.equal(result.status, 0, result.stderr);
    return { name, receipt: "[handoff check" + round + "] " + name + " " + result.stdout.trim() };
  }
  function compare(lines) {
    writeFileSync(log, lines.join("\n"));
    writeFileSync(file, JSON.stringify(tier));
    const before = [state, log, file].map(f => readFileSync(f));
    const result = run("compare-review-records.mjs", ["--", dir, file]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual([state, log, file].map(f => readFileSync(f)), before);
    assert.doesNotMatch(result.stdout, /private title|Private body|projection-/);
    return JSON.parse(result.stdout);
  }
  return { report, tier, compare, state };
}

test("real handoffs and tier accounting: focused base, skip, reversal, and partial evidence", t => {
  const { report, compare, tier } = fixture(t);
  const firstReport = report(1, 1, ["CR1", "CR2"]);
  const retry = report(2, 2, []);
  const lines = [firstReport.receipt, "[dispatch a] " + retry.name.replace("a2.md", "a1.md"),
    retry.receipt, "[review H1] hosted skipped", "[disposition D1] R1 CR1 closed",
    "[disposition D1] reopened", "[disposition D2] R1 CR2 closed"];
  const result = compare(lines);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.reviewed.map(r => r.head.value), [first, second]);
  assert.equal(result.completed.length, 2);
  assert.deepEqual(result.localRounds, { spent: 2, limit: 5, remaining: 3 });
  assert.equal(result.hostedRounds.spent, 0);
  assert.equal(result.localVsState.result, "different");
  assert.equal(result.openVsState.result, "match");
  assert.equal(compare([...lines, "[disposition D1] closed"]).openVsState.result, "different");
  const partial = compare([...lines, "[disposition D2] discussed but unclear"]).openVsState;
  assert.equal(partial.confirmedOpen, 1);
  assert.deepEqual(partial.unknownLines, [8]);
  assert.equal(partial.value, null);
  assert.equal(partial.result, "unknown");
  const unlinked = compare([...lines.slice(0, -1), "[disposition D2] closed"]);
  assert.equal(unlinked.openVsState.result, "unknown");
  assert.match(unlinked.issues.join(), /missing or conflicting finding reference/);
  const swapped = compare([...lines, "[disposition D1] R1 CR2 open", "[disposition D2] R1 CR1 closed"]);
  assert.equal(swapped.openVsState.result, "unknown");
  assert.equal(swapped.openVsState.confirmedOpen, 0);
  tier.hostedRoundsSpent = 1;
  assert.equal(compare(lines).openVsState.result, "unknown");
  tier.hostedRoundsSpent = null;
  assert.equal(compare(lines).hostedRounds.spent, null);
});

test("an interrupted handoff, altered report, wrong head, or conflicting receipt stays visible", t => {
  const { report, compare, tier } = fixture(t);
  const a = report(1, 1, []);
  const b = report(2, 1, []);
  const interrupted = compare([a.receipt, "[dispatch R2] " + b.name]);
  assert.equal(interrupted.completed.length, 1);
  assert.match(interrupted.issues.join(), /no receipt/);
  const conflict = compare([a.receipt, b.receipt, b.receipt.replace(/sha256=\w+/, "sha256=" + "0".repeat(64))]);
  assert.match(conflict.issues.join(), /conflicting receipts/);
  tier.rounds[1] = { ...focused, head: first };
  assert.equal(compare([a.receipt, b.receipt]).reviewed[1].head.result, "unknown");
  tier.rounds[1] = focused;
  writeFileSync(a.name, "changed");
  const changed = compare([a.receipt, b.receipt]);
  assert.equal(changed.openVsState.result, "unknown");
  assert.match(changed.issues.join(), /failed recheck/);
  assert.match(changed.issues.join(), /missing change-review/);
});

test("unknown summary values, conflicting links and invalid tier input never manufacture a match", t => {
  const { report, compare, state, tier } = fixture(t);
  const a = report(1, 1, ["CR1", "CR2"]);
  const b = report(2, 1, []);
  const entries = [a.receipt, b.receipt, "[disposition D1] R1 CR1 closed", "[disposition D2] R1 CR1 open"];
  writeFileSync(state, "Base " + base + "\nLocal rounds 2, local rounds 3. Open dispositions TBD");
  const result = compare(entries);
  assert.equal(result.localVsState.result, "unknown");
  assert.equal(result.openVsState.result, "unknown");
  assert.match(result.issues.join(), /local rounds conflicting/);
  assert.match(result.issues.join(), /open dispositions missing or unreadable/);
  assert.match(result.issues.join(), /conflicting finding reference/);
  const dir = path.dirname(state);
  writeFileSync(path.join(dir, "tier.json"), JSON.stringify({ ...tier, version: 0 }));
  const invalid = run("compare-review-records.mjs", ["--", dir, path.join(dir, "tier.json")]);
  assert.equal(invalid.status, 2);
  assert.equal(invalid.stdout, "");
  assert.match(invalid.stderr, /tier input/);
});
