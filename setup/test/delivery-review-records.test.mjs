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
  function report(round, attempt, ids, role = reviewer) {
    const head = tier.rounds[round - 1].head;
    const folder = path.join(dir, base.slice(0, 12) + "-" + head.slice(0, 12));
    mkdirSync(folder, { mode: 0o700, recursive: true });
    const name = path.join(folder, "r" + round + "-" + role + "-a" + attempt + ".md");
    const fullReview = tier.rounds[round - 1].fullReviews.includes(role);
    const block = {
      target: "demo", base: fullReview || role === "change-security-review" ? base : first, head, round: String(round),
      reviewer: role, route: "local", provider: round === 1 ? "codex" : "claude", model: "unknown",
      completion: "complete", verdict: role === reviewer ? (ids.length ? "Request changes" : "Approve") : "Needs attention",
      findings: ids.map(id => ({ id, severity: "High", tag: "introduced", title: "private title " + id,
        location: "example.js:1", proof: "not requested" })),
      deferredCandidates: [], confirmedFixes: [], unverifiedCoverage: [], report: name,
    };
    writeFileSync(name, ["Private body", "<!-- report-summary v4 -->", "```json", JSON.stringify(block),
      "```", "<!-- end-report-summary -->", ""].join("\n"));
    const result = run("check-report-handoff.mjs", [
      "--kind", "review", "--reviewer", role, "--base", block.base,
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
  assert.equal(partial.unknownCount, 1);
  assert.deepEqual(partial.unknownFindings, ["R1 CR2"]);
  assert.deepEqual(partial.unknownLines, [8]);
  assert.equal(partial.value, null);
  assert.equal(partial.result, "unknown");
  const missing = compare(lines.slice(0, -1)).openVsState;
  assert.equal(missing.confirmedOpen, 1);
  assert.equal(missing.unknownCount, 1);
  assert.deepEqual(missing.unknownFindings, ["R1 CR2"]);
  assert.deepEqual(missing.unknownLines, []);
  assert.equal(missing.result, "unknown");
  const unclear = compare([...lines.slice(0, -1), "[disposition D2] R1 CR2 unclear"]).openVsState;
  assert.equal(unclear.unknownCount, 1);
  assert.deepEqual(unclear.unknownLines, [7]);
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

test("a status alone can follow only an unambiguous finding reference", t => {
  const { report, compare } = fixture(t);
  const receipts = [report(1, 1, ["CR1", "CR2"]).receipt, report(2, 1, []).receipt];
  const replay = (...history) => compare([...receipts, ...history.map(body => "[disposition D1] " + body),
    "[disposition D2] R1 CR2 closed", "[disposition D1] reopened"]).openVsState;
  for (const history of [
    ["R1 CR1, R1 CR2"],
    ["R1 CR1 closed or open"],
    ["R1 CR1 open", "unclear", "closed"],
    ["R1 CR1", "R1 CR1 and R1 CR2"],
    ["R1 CR2", "unclear", "R1 CR1 open"],
  ]) {
    const result = replay(...history);
    assert.equal(result.result, "unknown");
    assert.equal(result.value, null);
    assert.equal(result.confirmedOpen, 0);
    assert.deepEqual(result.unknownFindings, ["R1 CR1"]);
  }
  assert.equal(replay("R1 CR1", "closed").result, "match");
  assert.equal(replay("R1 CR1: open", "unclear", "R1 CR1 closed").result, "match");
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

test("any incomplete or ambiguous count invalidates that entire summary field", () => {
  const input = { tier: { rounds: [] }, gaps: [], attempts: [], dispositions: [],
    accounting: { localRounds: { spent: 0 }, hostedRounds: { spent: 0 } } };
  for (const state of [
    "Local rounds 0. Local rounds TBD. Open dispositions 0. Open dispositions TBD.",
    "Local rounds 0 or 2. Open dispositions 0 or 1.",
    "Local rounds 0/3. Open dispositions 0.1",
    "Local/hosted rounds 0/unknown. Open dispositions 0 pending confirmation",
    "Local rounds 0, 1. Open dispositions 0, 1.",
  ]) {
    const result = project({ ...input, state });
    assert.equal(result.localVsState.result, "unknown", state);
    assert.equal(result.openVsState.result, "unknown", state);
  }
});

test("a tied or older attempt on another head cannot be hidden by attempt ordering", t => {
  const { report, compare } = fixture(t);
  const a = report(1, 1, []);
  const b = report(2, 2, []);
  const other = "[dispatch new] " + b.name.replace(second.slice(0, 12), "d".repeat(12));
  for (const entries of [[other, b.receipt], [b.receipt, other], [other.replace("a2.md", "a1.md"), b.receipt]]) {
    const result = compare([a.receipt, ...entries]);
    assert.equal(result.completedCount, 1);
    assert.match(result.issues.join(), /conflicting.*snapshot/);
    assert.equal(result.openVsState.result, "unknown");
  }
});

test("optional review evidence leaves the overall disposition total for manual reconciliation", t => {
  const { report, compare } = fixture(t);
  const a = report(1, 1, []);
  const b = report(2, 1, []);
  const result = compare([a.receipt, b.receipt, "[optional B1] blast-radius ran",
    "[handoff B1] " + a.name.replace("change-review", "blast-radius")]);
  assert.equal(result.completedCount, 2);
  assert.match(result.issues.join(), /blast-radius/);
  assert.equal(result.openVsState.value, null);
});

test("uncompleted assignments from the tier procedure keep both kinds of round incomplete", t => {
  const { report, compare, tier } = fixture(t);
  for (const kind of ["full", "focused"]) {
    tier.tiers[1] = { stage: "final", head: second, tier: "medium", taskDiffSensitive: "matched" };
    tier.rounds[1] = { head: second, kind, fullReviews: kind === "full" ? [reviewer] : [] };
    tier.current = kind === "full" ? { kind } : { kind, deltaSensitive: "none", fixesMaterialSecurityFinding: false };
    const result = compare([report(1, 1, []).receipt, report(2, 1, []).receipt]);
    assert.equal(result.completedCount, 2);
    assert.match(result.issues.join(), /change-security-review/);
    assert.equal(result.openVsState.result, "unknown");
  }
});

test("the open material security count must agree with the corresponding checked subset", () => {
  const security = "change-security-review";
  const row = { round: 1, head: first, attempt: 1 };
  const input = {
    tier: { rounds: [{ ...full, fullReviews: [reviewer, security] }], openMaterialSecurityFindings: 1 },
    accounting: { localRounds: { spent: 1 }, hostedRounds: { spent: 0 } },
    attempts: [{ ...row, reviewer, findings: ["R1 CR1"] },
      { ...row, reviewer: security, findings: ["R1 SEC1"], material: ["R1 SEC1"] }],
    gaps: [], state: "Local rounds 1. Open dispositions 1.",
    dispositions: [{ line: 1, link: "R1 CR1", status: "open" }, { line: 2, link: "R1 SEC1", status: "closed" }],
  };
  const result = project(input);
  assert.equal(result.openVsState.result, "unknown");
  assert.match(result.issues.join(), /openMaterialSecurityFindings/);
  input.tier.openMaterialSecurityFindings = 0;
  assert.equal(project(input).openVsState.result, "match");
  input.dispositions[1].status = "open";
  assert.equal(project(input).openVsState.result, "unknown");
  input.tier.openMaterialSecurityFindings = 1;
  input.accounting.current = { fullReviewers: ["change-adversarial-review"] };
  const pending = project(input);
  assert.match(pending.issues.join(), /review outstanding for change-adversarial-review/);
  assert.equal(pending.openVsState.result, "unknown");
});

test("recheck SEC findings and an owed focused review against the tier input", t => {
  const { report, compare, tier } = fixture(t);
  const security = "change-security-review";
  const roles = [reviewer, security, "change-adversarial-review"];
  tier.tiers = [first, second].map(head => ({ stage: "final", head, tier: "high", taskDiffSensitive: "matched" }));
  tier.rounds[0] = { ...full, fullReviews: roles };
  tier.current = { kind: "focused", deltaSensitive: "matched", fixesMaterialSecurityFinding: false };
  const lines = roles.map(role => report(1, 1, role === security ? ["SEC1"] : [], role).receipt);
  lines.push("[disposition D1] R1 SEC1 open", report(2, 1, []).receipt);
  const pending = compare(lines);
  assert.match(pending.issues.join(), /focused change-security-review outstanding/);
  assert.match(pending.issues.join(), /openMaterialSecurityFindings/);
  tier.openMaterialSecurityFindings = 1;
  lines.push(report(2, 1, [], security).receipt);
  assert.equal(compare(lines).openVsState.result, "match");
  const conflict = compare([...lines, "[disposition D1] closed"]);
  assert.match(conflict.issues.join(), /openMaterialSecurityFindings/);
  assert.equal(conflict.openVsState.value, null);
});
