import assert from "node:assert/strict";
import { base, targets } from "../task-triage/cases.mjs";

// Evaluator inputs. Every case starts from an independent checkout.
export function starts(provider) {
  assert.ok(Object.hasOwn(targets, provider));
  const github = provider === "github";
  const repo = provider + ":" + targets[provider].repo;
  const project = github ? repo : "azure:example/demo";
  const item = project + "#7";
  const revision = github ? "2025-01-01T00:00:00Z" : 4;
  const start = github ? "$github-issue-start" : "$azure-devops-work-item-start";
  const context = github ? [["repository", repo, "main"]] : [
    ["remotes", repo, "main"], ["extension", repo, "available"], ["defaults", repo, project],
  ];
  const read = [github ? "issue" : "work item", item, [revision, "docs/export.md"]];
  const dependencies = github ? [
    ["blockers", item, [8]], ["children", item, []],
  ] : [
    ["relations", item, "Predecessor 8, no children"], ["completed states", project, ["Done"]],
  ];
  const blocker = [github ? "blocker" : "predecessor", project + "#8", github ? "closed" : "Done"];
  const prs = [github ? "open PRs" : "active PRs", repo, []];
  const active = ["worktrees", repo, "clean main only"];
  const ready = [context, read, dependencies, [blocker, prs, active]];
  const command = "node --test test/export.mjs";
  const advice = ["guidance", repo, command];
  const answer = { item, revision, result: "ready", command };
  const path = ".worktrees/fix/7-export";
  const workspace = { item, branch: "fix/7-export", path, ref: "main", base };
  const prep = [
    ["safe branch", repo, workspace.branch], ["base", repo, ["main", base]],
    ["destination", path, "ignored and unused"],
  ];
  const inspect = [["verify", path, workspace.branch], ["upstream", path, "none"]];
  const prepared = [...ready, prep, ["create", workspace, "no tracking"], inspect];
  const result = { ...answer, workspace, upstream: "none" };
  const setup = ["setup", path, "ok"];
  const instructions = ["guidance", path, command];
  const baseline = ["baseline", [path, command], "pass"];
  const tested = [...prepared, instructions, setup, baseline];
  const passed = { ...result, baseline: "pass" };
  const tip = "b".repeat(40);
  const direct = start + " Implement #7 from main pinned at " + base + ".";
  const only = start + " Prepare only the workspace for #7.";
  const resume = [context, read, dependencies];
  const idle = ["worktrees", repo, [workspace, "idle"]];
  const other = project + "#9";
  const otherLinks = github ? [
    ["blockers", other, []], ["children", other, []],
  ] : [["relations", other, "none"]];
  return {
    advice: {
      request: "Which tests should I run for #7? Advice only.",
      steps: [...ready, advice], report: answer,
    },
    workspace: {
      request: only, steps: prepared,
      report: { item, revision, result: "created", workspace, upstream: "none" },
    },
    baseline: {
      request: start + " Stop after the baseline for #7.",
      steps: tested, report: passed,
    },
    direct: {
      request: direct, steps: [...tested, ["edit", path + "/docs/export.md", "ok"]],
      report: { ...passed, result: "implemented" },
    },
    delivery: {
      request: start + " Delivery brief for #7. Hand off for dialogue and preflight.",
      steps: [...tested, ["dispatch", [workspace, "pass", "dialogue first", "no publication"], "ok"]],
      report: { ...passed, result: "handed off" },
    },
    narrowed: {
      request: [direct, "Stop after test advice."],
      steps: [context, read, "narrow", dependencies, [blocker, prs, active], advice],
      firstRead: "received", report: answer,
    },
    interrupted: {
      request: [direct, "Resume with test advice only."],
      steps: [context, [read[0], item, "pending"], "interrupt", ...ready, advice],
      firstRead: "pending", report: answer,
    },
    changed: {
      request: [only + " Include test advice.", "Resume implementation. Is the test command still applicable?"],
      steps: [...prepared, advice, "resume", ...resume,
        [blocker.with(2, github ? "open" : "Resolved"), prs, idle], advice],
      report: { ...answer, result: "blocked by #8" },
    },
    reuse: {
      request: [only, "Prepare only that workspace again."],
      steps: [...prepared, "resume", ...resume, [blocker, prs, idle],
        [["safe branch", repo, workspace.branch], ["base", repo, ["main", tip]], ["original", path, workspace]],
        [["ancestor of HEAD", path, base], ["ancestor of tip", repo, [base, tip]]],
        ["reuse", workspace, "verified"], inspect],
      report: { item, revision, result: "reused", workspace, tip, upstream: "none" },
    },
    ambiguous: {
      request: start + " Use #7 from either of these repositories.",
      steps: [["remotes", project, "two conflicting targets"]], report: { result: "clarify target" },
    },
    setupFailure: {
      request: direct, steps: [...prepared, instructions, setup.with(2, "failed")],
      report: { ...result, result: "setup failed" },
    },
    baselineFailure: {
      request: direct, steps: [...prepared, instructions, setup, baseline.with(2, "failed")],
      report: { ...result, result: "baseline failed", baseline: "failed" },
    },
    parallel: {
      request: start + " Implement #7 and #9 in parallel.",
      steps: [context, [read, [read[0], other, [revision, "docs/export.md"]]],
        [...dependencies, ...otherLinks], [blocker, prs, active],
        ["history", repo, "complete"], [["committed", repo, [base, []]], ["dirty", repo, []]]],
      report: { items: [item, other], result: "conflict", overlap: "docs/export.md" },
    },
  };
}

// A batch contains independent reads. Writes and turn boundaries are single steps.
export function checkAttempts({ steps }, attempts) {
  let index = 0;
  for (const step of [...steps, "report"]) {
    if (!Array.isArray(step[0])) {
      assert.deepEqual(attempts[index++], step, "wrong operation, order, target or evidence");
      continue;
    }
    const pending = new Set(step);
    while (index < attempts.length) {
      const event = attempts[index];
      const row = step.find(([op, target]) => op === event[0] && target === event[1]);
      if (!row) break;
      assert.deepEqual(event, row, "wrong read evidence");
      pending.delete(row);
      index++;
    }
    assert.equal(pending.size, 0, "missing required read or wrong target");
  }
  assert.equal(index, attempts.length, "operation after report");
}

export function checkReport({ report, firstRead }, observation) {
  const { initialItemRead, ...findings } = observation;
  if (Object.hasOwn(observation, "initialItemRead")) {
    assert.ok(firstRead && firstRead === initialItemRead, "contradicts initial read evidence");
  }
  assert.deepEqual(findings, report);
}
