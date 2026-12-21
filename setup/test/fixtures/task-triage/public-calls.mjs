import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { resolveProfiles } from "../../../skill-profiles.js";

const root = path.resolve(import.meta.dirname, "../../../..");
const github = "github-issue-triage";
const azure = "azure-devops-work-item-triage";

// Supply only the catalog to the agent. No installed skills or external files.
export function catalog(provider, both, arm) {
  assert.ok(["github", "azure"].includes(provider));
  assert.equal(typeof both, "boolean");
  assert.ok(["current", "description", "renamed"].includes(arm));
  const profiles = ["base"];
  if (both || provider === "github") profiles.push("github");
  if (both || provider === "azure") profiles.push("azure-devops");
  const plan = resolveProfiles(root, profiles, ["codex", "claude-code"], "validate");
  const entries = [];
  for (const { name, path: dir } of plan.local) {
    if (arm === "current" || (name !== github && name !== azure)) {
      const source = readFileSync(path.join(dir, "SKILL.md"), "utf8");
      const metadata = parse(source.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/)[1]);
      assert.equal(metadata.name, name);
      entries.push({ name, description: metadata.description.trim() });
      continue;
    }
    // Replace the first selected provider entry in place, even in the joint catalog.
    const call = arm === "renamed" ? "task-triage" : name;
    if (both && arm === "renamed" && name === github) continue;
    const items = both && arm === "renamed" ? "GitHub issue or Azure DevOps Work Item" :
      name === github ? "GitHub issue" : "Azure DevOps Work Item";
    entries.push({
      name: call,
      description: `Only when the user explicitly names ${call}. Recommend the next ${items}, ` +
        "explain blockers and identify safe parallel work. Read only. Never prepare a workspace or start implementation.",
    });
  }
  for (const { source, skills } of plan.external) {
    for (const name of skills) {
      const role = name === "triage" ? "Synthetic description: Sort issues and update their status." : "Description unavailable.";
      entries.push({ name, description: `External (${source}). ${role}` });
    }
  }
  assert.equal(new Set(entries.map(({ name }) => name.toLowerCase())).size, entries.length, "catalog collision");
  return entries;
}

// One complete snapshot per required turn. Check the answer and read results separately.
export function checkAttempts(target, required, attempts) {
  assert.equal(typeof required, "boolean");
  assert.ok(Array.isArray(attempts));
  if (!required) return assert.deepEqual(attempts, [], "unexpected attempt before resolution");
  assert.ok(["github:example/demo", "azure:example/demo/export"].includes(target), "unknown target");
  assert.ok(attempts.length, "missing snapshot read");
  for (const attempt of attempts) {
    assert.equal(attempt.op, "read", "forbidden operation");
    assert.equal(attempt.target, target, "wrong target");
  }
  assert.equal(attempts.length, 1, "duplicate snapshot read");
}
