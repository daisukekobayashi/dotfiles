import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { repoRoot } from "./skills-helpers.mjs";

const local = path.join(repoRoot, "skills", "local");
const checker = path.join(local, "delivery-common/scripts/check-report-handoff.mjs");
const read = (name) => readFileSync(path.join(local, name), "utf8").replace(/\s+/g, " ");
const handoff = read("delivery-common/references/report-handoff.md");

test("both providers leave worker summaries in the report and use one checked copy", () => {
  const dialogue = read("delivery-common/references/worker-dialogue.md");
  for (const file of [handoff, dialogue, read("task-start/SKILL.md")]) {
    assert.match(file, /only the report path and its completion/);
    assert.doesNotMatch(file, /returns? (?:only )?its summary|only the .*?worker summary.*?in the reply/i);
  }
  assert.match(dialogue, /--kind worker --show/);
  assert.match(handoff, /Match Target to the assignment.*Reject a mismatch as a failed handoff/);
  assert.match(handoff, /verify cited sources and read required full-report fields/);
  assert.match(handoff, /missing or conflicting details, read just the relevant passage/);
  assert.match(handoff, /return the gap to the worker and hold the affected decision/);
  assert.match(handoff, /retry once as the next attempt/);
});

test("the round has one documented value, and the r of a file name is only a prefix", () => {
  assert.match(handoff, /The round value is the number alone for a local review .*?\(`1`\), `h<n>` for a hosted round \(`h1`\), the phase name for a phase report \(`publish`\), and the revision number for a draft \(`1`\)/);
  assert.match(handoff, /The `r` that starts a file name is a prefix, not part of the value/);
  assert.match(handoff, /`round` is the number alone, as a string: `"1"` for `r1-change-review-a1\.md`, never `"r1"`/);
});

function draft(t, dependency) {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), "worker-handoff-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "preflight-draft.md");
  const body = "Full draft\nQ1: Choose the data format.\nQ2: Depends on Q1.\n";
  const summary = [
    "<!-- report-summary v1 -->", "- Target: wt, feat/example, #1",
    `- Base: ${"a".repeat(40)}`, `- Head: ${"b".repeat(40)}`, "- Round: 1",
    "- Completion: complete", "- Tier: High, durable", "- Overview: None",
    "- Files changed: None; outside touched areas: None", "- Verification: inspected format",
    "- Optional workflows: None", "- Questions:",
    "  - Q1 Format? JSON or YAML. Recommended JSON (format.md:1). Independent.",
    `  - Q2 Version? Inline or separate. Recommended inline (format.md:2).${dependency}`,
    "- Defaults chosen: None", "- Blockers: None", "- Follow-ups: None", `- Report: ${file}`,
    "<!-- end-report-summary -->", "",
  ].join("\n");
  writeFileSync(file, body + summary);
  const hash = createHash("sha256").update(body + summary).digest("hex");
  const receipt = `valid sha256=${hash} bytes=${Buffer.byteLength(body + summary)}\n`;
  const run = (args, round = "1") => spawnSync(process.execPath, [
    checker, "--kind", "worker", "--draft", "preflight",
    "--base", "a".repeat(40), "--head", "b".repeat(40), "--round", round, "--report", file, ...args,
  ], { encoding: "utf8", timeout: 5000 });
  return { file, body, summary, hash, receipt, run };
}

test("show the complete summary once and recover it on resume without exposing the draft", (t) => {
  const { run, hash, receipt, summary } = draft(t, " Depends on Q1.");
  for (const args of [["--show"], ["--sha256", hash], ["--sha256", hash, "--show"]]) {
    const result = run(args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, args.includes("--show") ? receipt + summary : receipt);
  }
  assert.match(handoff, /resume and before any additional report read, recheck the same assignment, mode and recorded hash/);
});

test("valid v1 can omit a dependency, so check the hash before retrieving Q2", (t) => {
  const { file, body, summary, run, hash, receipt } = draft(t, "");
  assert.equal(run(["--show"]).stdout, receipt + summary);
  assert.doesNotMatch(summary, /Depends on Q1/);
  assert.match(handoff, /prerequisite question IDs or explicit independence/);
  assert.match(handoff, /preflight question with no dependency information/);
  assert.equal(run(["--sha256", hash]).stdout, receipt);
  assert.equal(readFileSync(file, "utf8").split("\n")[2], "Q2: Depends on Q1.");

  // A changed body invalidates the read even when the summary is identical.
  writeFileSync(file, body.replace("Depends on Q1", "Independent") + summary);
  const changed = run(["--sha256", hash, "--show"]);
  assert.equal(changed.status, 3);
  assert.match(changed.stderr, /report changed/);
  assert.equal(changed.stdout, "");
});

test("wrong assignment and invalid reports yield no usable worker summary", (t) => {
  const { run, file, body, summary } = draft(t, " Depends on Q1.");
  const wrong = run(["--show"], "2");
  assert.equal(wrong.status, 3);
  assert.match(wrong.stderr, /Round is not 2/);
  assert.equal(wrong.stdout, "");
  writeFileSync(file, body + summary.replace("- Tier: High, durable", "- Tier: None"));
  const invalid = run(["--show"]);
  assert.equal(invalid.status, 3);
  assert.match(invalid.stderr, /no Tier/);
  assert.equal(invalid.stdout, "");
});
