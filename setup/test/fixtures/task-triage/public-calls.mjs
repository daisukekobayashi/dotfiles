import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { resolveProfiles } from "../../../skill-profiles.js";

const root = path.resolve(import.meta.dirname, "../../../..");
const github = "github-issue-triage";
const azure = "azure-devops-work-item-triage";

// Keep the pre-#594 PR selection controls independent of the shipped entry.
export const previousPRCreate = {
  // Preserve pre-#602 discovery text, including indirect callers.
  "github-issue-delivery": "Coordinate GitHub issues through isolated worktrees, a shared understanding and design preflight with docs drafted by workers and asked by the coordinator, implementation, local reviews, PR Codex review and fixes, approved merge, and local cleanup. Use when the user requests this full delivery workflow for one or more issues; resume unfinished deliveries without repeating completed operations.",
  "azure-devops-work-item-delivery": "Coordinate Azure DevOps Work Items through isolated worktrees, a shared understanding and design preflight with docs drafted by workers and asked by the coordinator, implementation, local reviews, PR publication, approved merge, and local cleanup. Use when the user requests this full delivery workflow for named Work Items; resume unfinished deliveries without repeating completed operations.",
  "arena": "Use only when explicitly invoked with `$arena` to compare independent solutions to the same design or implementation problem, then synthesize and verify a result, or as the High-tier design preflight step of an explicitly user-requested `github-issue-delivery` or `azure-devops-work-item-delivery` workflow for named issues or Work Items.",
  "benchmark-checklist": "Use only when the user explicitly invokes benchmark-checklist to vet a performance measurement (limiter, tuning, limits, errors, repeatability, relevance, and whether the work happened) before reporting or acting on it, or as the implementation and fix verification step of an explicitly user-requested `github-issue-delivery` or `azure-devops-work-item-delivery` workflow for named issues or Work Items. Runs only the existing measurement of trusted code and installed, unprivileged profilers; asks before running unconfirmed code or making other changes.",
  "blast-radius": "Use only when the user explicitly invokes `blast-radius` to test the assumptions a change's safety depends on, or as the High-tier Local Review step of an explicitly user-requested `github-issue-delivery` or `azure-devops-work-item-delivery` workflow for named issues or Work Items. May create isolated verification artifacts. Never repairs the implementation.",
  "change-adversarial-review": "Use only when explicitly invoked with `$change-adversarial-review` to pressure-test a repository change, branch, worktree, commit, pull request, or issue before shipping, or as the adversarial phase of an explicitly user-requested `github-issue-delivery` or `azure-devops-work-item-delivery` workflow for named issues or Work Items. It executes the reviewed head's code in a disposable worktree to prove findings, only on the delivery's own head or when the user's request asks it to run them.",
  "change-review": "Use only when explicitly invoked with `$change-review` to review a repository change, branch, worktree, commit, pull request, or issue for material defects before shipping, or as the normal local review phase of an explicitly user-requested `github-issue-delivery` or `azure-devops-work-item-delivery` workflow for named issues or Work Items.",
  "change-security-review": "Use only when explicitly invoked with `$change-security-review` to review a repository change, branch, worktree, commit, pull request, or issue for exploitable security vulnerabilities before shipping, or as the security phase of an explicitly user-requested `github-issue-delivery` or `azure-devops-work-item-delivery` workflow when its risk tier selects it.",
  "design-preflight": "Use only when explicitly requested with $design-preflight, through design-preflight-with-docs, or through the full github-issue-delivery or azure-devops-work-item-delivery workflow before implementation, to examine hard-to-change design decisions, durable architecture, compatibility assumptions, and one-way-door risks.",
  "evaluate-skill": "Use only when explicitly invoked to compare a skill against a baseline or previous version on Codex or Claude Code, or as the Local Review smoke step of an explicitly user-requested `github-issue-delivery` or `azure-devops-work-item-delivery` workflow for named issues or Work Items.",
  "github-pr-codex-review-cycle": "Use only when the user explicitly invokes `$github-pr-codex-review-cycle`, names `github-pr-codex-review-cycle`, or requests the full `github-issue-delivery` workflow for named issues.",
  "shared-understanding": "Use only when explicitly requested with `$shared-understanding`, or through the full `github-issue-delivery` or `azure-devops-work-item-delivery` workflow before design preflight, to build a shared understanding of an existing written request, GitHub issue, or Azure DevOps Work Item with the user by reading back what it decides and settling what it leaves undecided. Frame an unsettled problem with `find-unknowns`; decide how to build in `design-preflight`.",
  "github-pr-publish": "Use only when the user explicitly requests `github-pr-publish`, or its publication phase through `github-pr-codex-review-cycle`, `github-pr-publish-and-ai-review-request`, or `github-issue-delivery`, for specified local branches or worktrees. Publish as a PR without requesting AI review in this phase.",
  "azure-devops-pr-publish": "Use only when the user explicitly requests azure-devops-pr-publish, or its publication phase through azure-devops-work-item-delivery, for specified local Azure DevOps branches or worktrees. Publish as a PR without requesting AI review.",
  "github-pr-create": "Use only when the user explicitly requests `github-pr-create`, or when `github-pr-publish` delegates PR creation for an explicitly user-requested publication workflow. If asked to use skills to open a PR but neither condition holds, show the exact invocation and wait before any write, even after verification or interruption. Do not silently switch routes. Clarify ambiguous permission to act directly. This leaves planning for outcome-only requests and authorized direct action unchanged. Create or resolve a PR from the current branch without committing, pushing, or requesting review.",
  "azure-devops-pr-create": "Use only when the user explicitly requests azure-devops-pr-create, or azure-devops-pr-publish delegates PR creation for an explicitly user-requested publication workflow. If asked to use skills to open a PR but neither condition holds, show the exact invocation and wait before any write, even after verification or interruption. Do not silently switch routes. Clarify ambiguous permission to act directly. This leaves planning for outcome-only requests and authorized direct action unchanged. Create or resolve an Azure DevOps PR without committing, pushing, or requesting review.",
  "github-common": "Internal GitHub guides for pr-review, task-create, task-spec-review, task-triage and task-start. Do not invoke directly."
};

// Frozen #578 descriptions for the earlier selection controls. Never
// resolve a retired call through the installed task-triage entry.
const previous = {
  ...previousPRCreate,
  "azure-devops-worktree-cleanup": "Inspect Azure DevOps worktree cleanup targets without removing them, or clean up a completed PR branch and its worktree after confirmation.",
  "github-worktree-cleanup": "Inspect GitHub worktree cleanup targets without removing them, or clean up a merged branch and its worktree after confirmation.",
  "github-pr-review": "Use only when the user explicitly invokes `$github-pr-review` or names `github-pr-review` to review a GitHub pull request in the current repository before merge.",
  "azure-devops-pr-review": "Use only when the user explicitly invokes `$azure-devops-pr-review` or names `azure-devops-pr-review` to review an Azure DevOps pull request in the current repository before merge.",
  "github-issue-create": "Use when the user wants to create GitHub issues from a discussion, investigation, rough idea, plan, bug report, feature request, or a conversation meant to discover the right issue breakdown.",
  "azure-devops-work-item-create": "Use when the user wants to create Azure DevOps Work Items from a discussion, investigation, rough idea, plan, bug report, or feature request.",
  "azure-devops-work-item-start": "Start implementation from one or more Azure DevOps Work Item IDs in the current repository. For readiness or test advice, workspace preparation or baseline checks alone, use only the steps through the requested result.",
  "github-issue-start": "Start implementation from one or more GitHub issue numbers in the current repository. For readiness or test advice, workspace preparation or baseline checks alone, use only the steps through the requested result.",
  "github-issue-review": "Use only when the user explicitly invokes `$github-issue-review` or names `github-issue-review` to review a GitHub issue in the current repository before implementation.",
  "azure-devops-work-item-review": "Use only when the user explicitly invokes `$azure-devops-work-item-review` or names `azure-devops-work-item-review` to review an Azure DevOps Work Item before implementation.",
  "github-issue-triage": "Use only when the user explicitly invokes $github-issue-triage or names github-issue-triage. Triage open GitHub issues in the current repository, recommend the next issue to handle, and identify safe parallel work candidates without starting implementation.",
  "azure-devops-work-item-triage": "Use only when the user explicitly invokes `$azure-devops-work-item-triage` or names `azure-devops-work-item-triage` to triage Azure DevOps Work Items in the current project."
};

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
  const selected = [github, azure].filter(key => both || key === (provider === "github" ? github : azure));
  const names = plan.local.flatMap(({ name }) => {
    if (name === "worktree-cleanup") return profiles.slice(1).map(p => p + "-worktree-cleanup");
    if (name === "pr-publish") return profiles.slice(1).map(p => p + "-pr-publish");
    if (name === "pr-create") return profiles.slice(1).map(p => p + "-pr-create");
    if (name === "pr-review") return profiles.slice(1).map(p => p + "-pr-review");
    if (name === "task-triage") return selected;
    if (name === "task-create") return selected.map(n => n.replace("-triage", "-create"));
    if (name === "task-delivery") return selected.map(n => n.replace("-triage", "-delivery"));
    if (name === "task-start") return selected.map(n => n.replace("-triage", "-start"));
    if (name === "task-spec-review") return selected.map(n => n.replace("-triage", "-review"));
    // These recorded catalogs predate agent-workflow (#658).
    return ["github-common", "agent-workflow"].includes(name) ? [] : name;
  }).sort();
  for (const name of names) {
    if (Object.hasOwn(previous, name) && (arm === "current" || !name.endsWith("-triage"))) {
      entries.push({ name, description: previous[name] });
      continue;
    }
    const dir = path.join(root, "skills/local", name);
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
