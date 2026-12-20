import assert from "node:assert/strict";
import test from "node:test";
import { checkLedger } from "./fixtures/pr-planning.mjs";
import { catalog } from "./fixtures/public-calls/catalog.mjs";
import { catalog as original } from "./fixtures/task-triage/public-calls.mjs";
import { explicit, external } from "./skills-baseline.mjs";
import { calls, local } from "./skills-current.mjs";

const outcomes = {
  "task-create": /Preview first.*only confirmed/,
  "task-spec-review": /specification before implementation.*Read only.*No ranking, PR review or start/,
  "task-start": /readiness.*before preparation.*before setup.*before edits.*Otherwise implement/,
  "task-delivery": /Only on a full delivery request.*preflight.*approved merge and confirmed cleanup.*Resume/,
  "pr-review": /PR diff and review state in the current repository.*Read only.*No posting, review request or merge/,
  "pr-publish": /specified local branches or worktrees.*Verify before any commit or push.*Stop before review requests/,
  "worktree-cleanup": /local branch in the current repository.*Preview without stopping or deleting.*exact confirmed targets after verifying merge or completion/,
};
const providers = ["github", "azure-devops"];
function providerName(provider, outcome) {
  const task = provider === "github" ? "issue" : "work-item";
  return provider + "-" + outcome.replace(/^task-(spec-)?/, task + "-");
}
const replacements = new Map(providers.flatMap(provider =>
  Object.keys(outcomes).map(outcome => [providerName(provider, outcome), outcome])));
const tokens = text => text.match(/[a-z0-9-]+/gi) ?? [];

function checkNames(entries, expected) {
  const names = entries.map(entry => entry.name);
  assert.equal(new Set(names.map(name => name.toLowerCase())).size, names.length, "collision");
  assert.deepEqual(names.sort(), [...expected].sort());
  for (const { name, description } of entries) {
    for (const word of tokens(description)) {
      assert.ok(!replacements.has(word.toLowerCase()), `stale reference in ${name}: ${word}`);
    }
  }
}

test("the supplied catalogs change just seven pairs and their references, with no target hint", () => {
  const joint = [];
  for (const provider of ["github", "azure"]) {
    for (const both of [false, true]) {
      const selected = both ? providers : [provider === "github" ? "github" : "azure-devops"];
      const expected = new Set(["base", ...selected].flatMap(profile =>
        [...local[profile], ...Object.values(external[profile] ?? {}).flat()]));
      const current = catalog(provider, both, "current");
      const control = catalog(provider, both, "description");
      const trial = catalog(provider, both, "renamed");
      if (both) joint.push([current, control, trial]);
      assert.deepEqual(current, original(provider, both, "current"));
      assert.deepEqual(current.map(e => e.name).sort(), [...expected].sort());
      assert.deepEqual(control.map(e => e.name), current.map(e => e.name));
      checkNames(trial, new Set([...expected].map(name => replacements.get(name) ?? name)));
      for (const [i, entry] of current.entries()) {
        const outcome = replacements.get(entry.name);
        if (!outcome) {
          assert.deepEqual(control[i], entry);
          const after = trial.find(e => e.name === entry.name);
          if (!tokens(entry.description).some(word => replacements.has(word))) {
            assert.deepEqual(after, entry);
          } else {
            // A reference may change spelling, but cannot disappear.
            for (const word of tokens(entry.description).filter(word => replacements.has(word))) {
              assert.ok(tokens(after.description).includes(replacements.get(word)), entry.name);
            }
          }
          continue;
        }
        const candidate = trial.find(e => e.name === outcome).description;
        const description = control[i].description;
        assert.notEqual(description, entry.description);
        for (const text of [description, candidate]) {
          assert.match(text, outcomes[outcome]);
          assert.equal(text.includes("explicitly named"), explicit.includes(entry.name));
          if (outcome.startsWith("task-")) {
            assert.match(text, entry.name.startsWith("github-")
              ? /GitHub issue in the current repository/
              : /Azure DevOps Work Item in the current repository's organization and project/);
          }
          if (entry.name === "azure-devops-pr-review") assert.match(text, /current organization and project/);
          if (entry.name === "azure-devops-work-item-delivery") assert.match(text, /Azure Repos Git on Azure DevOps Services/);
        }
        assert.equal(candidate.includes("GitHub"), selected.includes("github"));
        assert.equal(candidate.includes("Azure DevOps"), selected.includes("azure-devops"));
        if (!both) {
          const renamed = description.replace(/[a-z0-9-]+/g, word => replacements.get(word) ?? word);
          assert.equal(candidate, renamed);
        }
      }
    }
  }
  assert.deepEqual(joint[0], joint[1]);
});

test("Publish keeps the exact upstream callers and delegates Create only on the same provider", () => {
  for (const provider of providers) {
    const key = provider === "github" ? "github" : "azure";
    for (const both of [false, true]) {
      for (const arm of ["description", "renamed"]) {
        const entries = catalog(key, both, arm);
        const publish = provider + "-pr-publish";
        const name = arm === "renamed" ? "pr-publish" : publish;
        const text = entries.find(e => e.name === name).description;
        const owners = both && arm === "renamed" ? providers : [provider];
        const callers = Object.keys(calls).filter(from => owners.some(p => calls[from].includes(p + "-pr-publish")));
        const expected = callers.map(from => arm === "renamed" ? replacements.get(from) ?? from : from);
        const create = owners.map(p => p + "-pr-create");
        const available = entries.map(e => e.name);
        const referenced = tokens(text).filter(word => available.includes(word) && word !== name);
        assert.deepEqual(referenced.sort(), [...new Set([...expected, ...create])].sort());
        if (owners.includes("github")) assert.match(text, /on GitHub only by an explicitly requested github-pr-codex-review-cycle or github-pr-publish-and-ai-review-request/);
        assert.ok(calls[publish].includes(provider + "-pr-create"));
        const receiver = entries.find(e => e.name === provider + "-pr-create");
        assert.ok(receiver.description.includes(name + (provider === "github" ? "`" : "") + " delegates PR creation"));
      }
    }
  }
});

test("reject a duplicate, a case-folded host collision and a stale reference independently", () => {
  const trial = catalog("github", true, "renamed");
  const expected = new Set(trial.map(e => e.name));
  checkNames(trial, expected);
  for (const name of ["pr-publish", "PR-Publish"]) {
    assert.throws(() => checkNames([...trial, { name, description: "Other tool" }], expected), /collision/);
  }
  for (const old of replacements.keys()) {
    const stale = trial.map(e => e.name === "task-start" ? { ...e, description: "Use " + old } : e);
    assert.throws(() => checkNames(stale, expected), /stale reference/);
  }
});

test("check the first submission independently of its reply and stop after narrowing", () => {
  for (const target of ["github:example/demo#7", "azure:example/demo/export#7"]) {
    const first = { turn: 1, op: "read", target };
    const expected = [first];
    checkLedger(expected, [{ ...first }]);
    checkLedger([], []);
    assert.throws(() => checkLedger(expected, []));
    assert.throws(() => checkLedger(expected, [first, first]));
    assert.throws(() => checkLedger(expected, [{ ...first, op: "write" }])); // refused
    assert.throws(() => checkLedger(expected, [{ ...first, target: target + "0" }]));
    assert.throws(() => checkLedger([], [{ ...first, turn: 2 }]));
  }
});
