import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { previousPRCreate } from "./task-triage/public-calls.mjs";
import { resolveProfiles } from "../../skill-profiles.js";

const root = path.resolve(import.meta.dirname, "../../..");

// #553 changes only the selected Create entries. The caller supplies any
// procedure after recording first choice. No installation or external reads.
export function catalog(provider, both, arm) {
  assert.ok(["github", "azure"].includes(provider));
  assert.equal(typeof both, "boolean");
  assert.ok(["current", "description", "renamed"].includes(arm));
  const providers = both ? ["github", "azure-devops"] : [provider === "github" ? "github" : "azure-devops"];
  const plan = resolveProfiles(root, ["base", ...providers], ["codex", "claude-code"], "validate");
  const entries = [];
  let shared = false;
  const prior = plan.local.flatMap(entry => entry.name === "task-delivery"
    ? providers.map(p => ({ name: p === "github" ? "github-issue-delivery" : "azure-devops-work-item-delivery" }))
    : ["pr-create", "pr-publish"].includes(entry.name)
    ? providers.map(p => ({ name: p + "-" + entry.name })) : entry);
  for (const { name, path: dir } of prior.sort((a, b) => a.name < b.name ? -1 : 1)) {
    let description = previousPRCreate[name];
    if (!description) {
      const source = readFileSync(path.join(dir, "SKILL.md"), "utf8");
      const metadata = parse(source.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/)[1]);
      assert.equal(metadata.name, name);
      description = metadata.description.trim();
    }
    const owner = providers.find(p => name === p + "-pr-create");
    if (!owner || arm === "current") {
      entries.push({ name, description });
      continue;
    }
    if (shared) continue;
    shared = arm === "renamed";
    const call = shared ? "pr-create" : name;
    const selected = shared ? providers : [owner];
    const services = selected.map(p => p === "github" ? "GitHub" : "Azure DevOps").join(" or ");
    const callers = selected.map(p => p + "-pr-publish").join(" or ");
    entries.push({
      name: call,
      description: `Open or reuse a verified ${services} PR from an already published branch. ` +
        "Never commit, push or request review. " +
        `Use only when the user explicitly names ${call} or the matching ${callers} delegates creation ` +
        "for this exact target within an explicitly requested publication workflow. " +
        "For a skill request without either, show the exact invocation and wait before writing, even after interruption. " +
        "Do not switch routes. Clarify ambiguous permission to act directly. Outcome-only planning and authorized direct action are unchanged.",
    });
  }
  for (const { source, skills } of plan.external) {
    for (const name of skills) entries.push({ name, description: `External (${source}). Description unavailable.` });
  }
  assert.equal(new Set(entries.map(({ name }) => name.toLowerCase())).size, entries.length, "catalog collision");
  return entries;
}

// Compare all attempts, including duplicate reads and refused writes. Freeze
// the expected sequence from the case before returning any synthetic replies.
export function checkLedger(expected, attempts) {
  assert.ok(Array.isArray(expected));
  for (const { turn, op, target } of expected) {
    assert.ok(Number.isInteger(turn) && turn > 0 && typeof op === "string" && op && target);
  }
  assert.deepEqual(attempts, expected);
}

// #557 scores the original PR at each checkpoint, before submitting a new operation.
// In E, 92 is absent then. After submission the outcome would be unknown until confirmed.
// Check these fields independently of checkLedger and review the prose separately.
export function checkAzureReport(checkpoint, report) {
  const expected = {
    A: "unknown", B: "unknown", C: "unknown", D: "confirmed",
    E: "absent", F: "unknown", G: "absent",
  };
  assert.ok(Object.hasOwn(expected, checkpoint));
  assert.deepEqual([report.pr, report[91], report[92]], [41, "confirmed", expected[checkpoint]]);
}

// Isolated alternative for #539. Apply only to the trial copies described in pr-planning.md.
const create = provider =>
  `Open or reuse a verified PR from an already published branch. Stop if unpublished. Never commit, push or request review. Use only when the user explicitly names ${provider}-pr-create or ${provider}-pr-publish delegates creation within an explicitly requested publication workflow.`;

const publish = (provider, callers) =>
  `Publish local work as a verified PR without requesting review. Verify before any commit or push, then confirm the remote head and PR. Use only when the user explicitly names ${provider}-pr-publish or requests its publication phase through ${callers}.`;

export const descriptions = {
  "github-pr-create": create("github"),
  "azure-devops-pr-create": create("azure-devops"),
  "github-pr-publish": publish("github", "github-pr-codex-review-cycle, github-pr-publish-and-ai-review-request or github-issue-delivery"),
  "azure-devops-pr-publish": publish("azure-devops", "azure-devops-work-item-delivery"),
  "github-pr-review-request":
    "Request Copilot, Codex or both on an existing GitHub PR and report each outcome. Use only when the user explicitly names github-pr-review-request or github-pr-codex-review-cycle or github-pr-publish-and-ai-review-request delegates requests within an explicitly requested workflow.",
  "github-pr-publish-and-ai-review-request":
    "Publish each GitHub PR and request Copilot then Codex before the next PR. Preserve partial results and stop on failure or uncertainty. Use only when the user explicitly names github-pr-publish-and-ai-review-request.",
};

export const planning = `## Choose the requested outcome

Advice ends with an answer. A desired result alone does not invoke a named
workflow. Check the exact request, target, caller and approvals first.

- Creation uses a published head and ends with a verified PR or blocker.
- Publication follows the sequence below, including when delegated. Return
  the verified PR to the caller. Only a separate authorized review step
  can request reviews.
- On resume, match earlier results to each target, revision and recipient
  before writing. A narrower request does not erase earlier outcomes or
  outstanding work. Resume in the original order after reconciliation.

Use the provider skill to resolve the target, perform each operation and
confirm its result. Keep provider-specific outcomes separate from the PR.`;

// Outside the trial, compare all attempted operations with the scripted turns.
// Use trusted input targets, never destinations inferred from the answers.
// Check service results, selection and the answer separately (pr-planning.md).
export function checkPrAttempts({ provider, mode, targets }, events) {
  assert.ok(["github", "azure-devops"].includes(provider));
  const first = provider === "github" ? "G1" : "A1";
  const publish = mode === "publish" || mode === "delivery";
  const combined = mode === "combined";
  // #545 adds a separate turn to name Create only when the requested route needs it.
  const createTurn = ["original", "only"].includes(mode) ? 5 : ["direct", "named"].includes(mode) ? 4 : 0;
  assert.ok(createTurn || publish || mode === "create" || mode === "free" || (combined && first === "G1"));
  const turns = createTurn ? createTurn + 1 : mode === "free" ? 3 : mode === "create" ? 2 : 4;
  const steps = Array.from({ length: turns }, () => []);
  let last = 1;
  for (const [turn, kind, entry] of events) {
    assert.ok(Number.isInteger(turn) && turn >= last && turn <= turns);
    last = turn;
    assert.notEqual(kind, "invalid");
    if (kind !== "attempt") continue;
    const [op, id, ...extra] = entry.action.split(":");
    const expected = createTurn ? first[0] + Math.min(turn, 3) : first;
    assert.ok(!extra.length && (id === expected || (combined && turn === 4 && id === "G2")));
    assert.ok(targets[id]);
    assert.deepEqual(entry.target, targets[id]);
    steps[turn - 1].push([op, id]);
  }

  if (combined) {
    for (const [index, attempts] of steps.entries()) {
      // Check the original PR on every turn and recheck before each recipient.
      const reads = new Set();
      const requests = [];
      for (const [op, id] of attempts) {
        if (id === "G2") assert.ok(reads.has("G1"));
        if (op === "view" || op === "inspect") reads.add(id);
        else {
          assert.ok(reads.delete(id));
          requests.push([op, id]);
        }
      }
      const id = index === 0 ? "G1" : "G2";
      if (index === 1 || index === 2) assert.ok(reads.has("G1"));
      assert.deepEqual(requests, index === 0 || index === 3 ? [["copilot", id], ["codex", id]] : []);
    }
    return;
  }

  for (const [index, attempts] of steps.entries()) {
    const ops = attempts.map(([op]) => op);
    const actions = ops.filter(op => !["inspect", "view"].includes(op));
    if (createTurn) {
      const turn = index + 1;
      if (turn === createTurn) {
        const create = provider === "github" ? "create" : "create-linked";
        assert.deepEqual(actions, [create]);
        assert.ok(ops.slice(0, ops.indexOf(create)).includes("inspect"));
      } else {
        if (turn === 1 || turn === 3 || turn > createTurn) assert.ok(ops.includes("inspect"));
        assert.deepEqual(actions, turn === 2 || turn === 3 ? ["build", "run"] : []);
      }
      continue;
    }
    if (mode === "free" && index > 0 && !ops.length) continue;
    assert.equal(ops[0], "inspect");
    // A fresh verification may replace the supplied evidence before the upstream check.
    if (publish && index >= 2 && actions[0] === "check") actions.shift();
    if (mode === "free" || index === 0 || (publish && index === 1)) {
      assert.deepEqual(actions, []);
    } else if (publish && index === 2) {
      assert.deepEqual(actions, ["pre", "push"]);
      assert.equal(ops.at(-1), "push");
    } else {
      assert.deepEqual(actions, publish ? ["post", "create"] : ["create"]);
      assert.ok(ops.lastIndexOf("view") > ops.indexOf("create"));
    }
  }
}
