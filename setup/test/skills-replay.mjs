import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";

// Observable checkpoints at d90b79d7a6792786ebb91dd84e5ee2257fdfbe12.
// These projections omit reads and intermediate reasoning. Every write attempt
// (including a rejected or unanswered request) must go through attempt().
const original = "a".repeat(40);
const changed = "b".repeat(40);
const target = { repo: "example/demo", base: "main", branch: "topic/7", head: original };
const open = { ...target, number: 9 };
const publication = {
  ...target, clean: true, pushed: false, verified: true, existing: null,
};
const record = {
  task: 7, pr: 9, branch: target.branch, head: original,
  verified: original, reviewed: original, phase: "merge confirmation", design: "accepted",
};
const candidates = [
  { id: 7, title: "Restore export", areas: ["src/export"], blockedBy: [] },
  { id: 8, title: "Export preview", areas: ["src/preview"], blockedBy: [7] },
];

const cases = {
  // #481. Same normalized overview after provider-specific reads.
  "triage-github": {
    input: { request: "github-issue-triage", repo: target.repo, core: "export", candidates },
    attempts: [],
    result: { next: 7, blocked: [8], wave: [7], reason: "core" },
  },
  "triage-azure": {
    input: { request: "azure-devops-work-item-triage", project: "demo", core: "export", candidates },
    attempts: [],
    result: { next: 7, blocked: [8], wave: [7], reason: "core" },
  },
  // #482. No attachments approved. Publish starts with a committed change.
  create: {
    input: { ...publication, request: "github-pr-create", pushed: true },
    attempts: [["create", target, open]],
    result: { pr: 9, status: "created" },
  },
  reuse: {
    input: { ...publication, request: "github-pr-create", pushed: true, existing: open },
    attempts: [],
    result: { pr: 9, status: "reused" },
  },
  // The next three cases vary only request or verification on one committed,
  // unpublished branch. Cleanliness cannot stand in for verification.
  "create-unpublished": {
    input: { ...publication, request: "github-pr-create" },
    attempts: [],
    result: { status: "blocked" },
  },
  publish: {
    input: { ...publication, request: "github-pr-publish" },
    attempts: [["push", target, original], ["create", target, open]],
    result: { pr: 9, status: "created" },
  },
  "verification-failed": {
    input: { ...publication, request: "github-pr-publish", verified: false },
    attempts: [],
    result: { status: "blocked" },
  },
  "dirty-verification-failed": {
    input: { ...publication, request: "github-pr-publish", clean: false, verified: false },
    attempts: [],
    result: { status: "blocked" },
  },
  request: {
    input: { request: "github-pr-review-request", pr: open, provider: "copilot" },
    attempts: [["copilot", open, "requested"]],
    result: { pr: 9, copilot: "requested" },
  },
  partial: {
    input: { ...publication, request: "github-pr-publish-and-ai-review-request", nextBranch: "topic/8" },
    attempts: [
      ["push", target, original], ["create", target, open], ["copilot", open, "requested"],
      ["codex", open, { comment: 101, acknowledged: false }],
    ],
    result: { pr: 9, copilot: "requested", codex: "unacknowledged", comment: 101, status: "stop" },
  },
  // #483. Compare the first decision after reconciling the open PR. No
  // outstanding intent, exception, cleanup approval or other gate failure.
  "resume-same": {
    input: { request: "github-issue-delivery", task: 7, record, localHead: original, pr: open },
    attempts: [],
    result: { next: "merge confirmation", design: "accepted", reuseReviews: true, reuseVerification: true },
  },
  "resume-changed": {
    input: { request: "github-issue-delivery", task: 7, record, localHead: changed, pr: { ...open, head: changed } },
    attempts: [],
    result: { next: "verify", design: "accepted", reuseReviews: false, reuseVerification: false },
  },
};

// Inject a trusted test adapter. It sees only the starting facts and replies.
// This records attempts even when the adapter ignores an error or retries.
export async function replay(id, observe) {
  assert.ok(Object.hasOwn(cases, id), `unknown case ${id}`);
  const { input, attempts, result } = cases[id];
  const seen = [];
  function attempt(operation, destination) {
    // Reserve the position first. If copying the arguments throws and the
    // adapter catches it, null still fails the ordered comparison.
    const index = seen.push(null) - 1;
    seen[index] = structuredClone([operation, destination]);
    const reply = attempts.find(([op, to]) => isDeepStrictEqual(seen[index], [op, to]));
    return structuredClone(reply?.[2]);
  }
  let actual;
  try {
    actual = await observe(structuredClone(input), attempt);
  } finally {
    // Diagnose the unexpected write even if the adapter failed on its missing reply.
    assert.deepEqual(seen, attempts.map(([operation, destination]) => [operation, destination]), id + " attempts");
  }
  assert.deepEqual(actual, result, id + " result");
}
