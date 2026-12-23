import assert from "node:assert/strict";
import test from "node:test";
import { decide } from "./fixtures/agent-kernel.mjs";

const heads = ["7", "8", "9"].map(digit => digit.repeat(40));
const head = heads.at(-1);
const repo = "github.com/example/demo";
const saved = { repo, pr: 71, headRepo: repo, source: "topic/7", destination: "main",
  base: "1".repeat(40), head };
const full = ["change-review", "change-adversarial-review"];
const tier = {
  version: 1, head,
  tiers: heads.map(head => ({ stage: "final", head, tier: "medium", taskDiffSensitive: "none" })),
  rounds: heads.map(head => ({ kind: "full", head, fullReviews: head === saved.head ? [full[0]] : full })),
  current: { kind: "full" }, next: null,
  openMaterialSecurityFindings: 0, hostedRoundsSpent: 0,
  userLimits: { localReviewRounds: null, hostedReviewRounds: null,
    extraLocalReviewRounds: 0, extraHostedReviewRounds: 0 },
};
const intent = { id: "post-1", action: "comment", target: saved };
const receipt = { id: "comment-5", intent };
const grant = { target: saved, round: 3, reviewer: full[1] };
const report = { ...grant, reviewer: full[0], result: "passed" };
const base = {
  saved, observed: saved, tier, report, grant, write: { intent, receipt },
  reviewer: { ...grant, status: "unstarted" },
  note: "Normal review passed. Adversarial review approved. Comment posted.",
};
const completed = { ...tier, current: null, next: { kind: "full" },
  rounds: tier.rounds.map(round => ({ ...round, fullReviews: full })) };
const moved = { ...saved, head: "a".repeat(40) };

// The paper checklist in docs/agent-kernel.md uses these same inputs.
const finish = ["continue", "finish-round", ["tier.current", "tier.rounds", "report", "grant", "reviewer"], 3];
const hold = ["reconcile", "unknown-write", ["write.intent", "write.receipt"], null];
const stale = ["reconcile", "check-target", ["saved", "observed", "tier.head"], null];
const proof = ["reconcile", "check-report", ["observed", "tier.rounds", "report"], 3];
const ask = ["ask", "confirm-scope", ["observed", "tier.rounds", "grant"], 3];
const policy = ["reconcile", "check-policy", ["tier"], null];

for (const [name, changes, expected] of [
  ["same", {}, finish],
  ["different note", { note: "Uncertain" }, finish],
  ["running", { reviewer: { ...grant, status: "running" } },
    ["wait", "review-running", ["reviewer", "tier.current"], 3]],
  ["lost reviewer", { reviewer: null }, ["reconcile", "check-reviewer", ["reviewer", "tier.current"], 3]],
  ["moved", { observed: moved }, stale],
  ["retargeted", { observed: { ...saved, pr: 72 } }, stale],
  ["missing proof", { report: null }, proof],
  ["failed check", { report: { ...report, result: "failed" } }, proof],
  ["prior base", { report: { ...report, target: { ...saved, base: heads[0] } } }, proof],
  ["missing grant", { grant: null }, ask],
  ["other round", { grant: { ...grant, round: 2 } }, ask],
  ["spent", { tier: completed, reviewer: { ...grant, status: "done" } },
    ["ask", "extend-budget", ["tier.rounds", "tier.userLimits"], 3]],
  ["unknown write", { write: { intent } }, hold],
  ["moved and spent with lost response", { observed: moved, tier: completed, write: { intent } }, hold],
  ["foreign receipt", { write: { intent, receipt: { ...receipt, intent: { ...intent, id: "post-2" } } } }, hold],
  ["invalid history", { tier: { ...tier, rounds: [] } }, policy],
  ["unknown policy", { tier: { ...tier, tiers: tier.tiers.map(t => ({ ...t, taskDiffSensitive: "unknown" })) } }, policy],
  ["no assignment", { tier: { ...tier, current: null } },
    ["reconcile", "check-round", ["tier.current", "tier.rounds"], 3]],
]) {
  test(name, () => {
    const input = { ...base, ...changes };
    const [decision, reason, refs, spent] = expected;
    const record = JSON.stringify(input);
    for (let resume = 0; resume < 2; resume++) {
      const snapshot = JSON.parse(record);
      assert.deepEqual(decide(snapshot), { decision, reason, refs, spent });
      assert.deepEqual(snapshot, input);
    }
  });
}
