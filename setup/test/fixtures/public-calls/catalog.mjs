import assert from "node:assert/strict";
import { catalog as inventory } from "../task-triage/public-calls.mjs";

const pairs = {
  "task-create": ["github-issue-create", "azure-devops-work-item-create"],
  "task-spec-review": ["github-issue-review", "azure-devops-work-item-review"],
  "task-start": ["github-issue-start", "azure-devops-work-item-start"],
  "task-delivery": ["github-issue-delivery", "azure-devops-work-item-delivery"],
  "pr-review": ["github-pr-review", "azure-devops-pr-review"],
  "pr-publish": ["github-pr-publish", "azure-devops-pr-publish"],
  "worktree-cleanup": ["github-worktree-cleanup", "azure-devops-worktree-cleanup"],
};

function describe(outcome, name, github, azure) {
  const service = github && azure ? "GitHub or Azure DevOps" : github ? "GitHub" : "Azure DevOps";
  const item = [
    github && "GitHub issue in the current repository",
    azure && "Azure DevOps Work Item in the current repository's organization and project",
  ].filter(Boolean).join(" or ");
  switch (outcome) {
    case "task-create":
      return `Draft one or more items from a discussion or proposal (${item}). Preview first. Create only confirmed items and links.`;
    case "task-spec-review":
      return `Only when explicitly named ${name}. Assess one specification before implementation (${item}). Read only. No ranking, PR review or start.`;
    case "task-start":
      return `Start work on one or more identified items (${item}), directly or through delivery. ` +
        "Check readiness first. For advice stop before preparation, for workspace only before setup, for baseline only before edits. Otherwise implement.";
    case "task-delivery":
      return `Only on a full delivery request for identified items (${item}). Coordinate start, preflight, implementation, reviews, publication, ` +
        "approved merge and confirmed cleanup. Resume from evidence." +
        (github ? " GitHub includes the Codex review cycle." : "") +
        (azure ? " Azure requires Azure Repos Git on Azure DevOps Services, completion and Work Item state checks." : "");
    case "pr-review":
      return `Only when explicitly named ${name}. Assess one ${service} PR diff and review state in the current repository before merge. ` +
        (azure ? "For Azure DevOps, match the current organization and project too. " : "") +
        "Read only. No posting, review request or merge.";
    case "pr-publish": {
      const delivery = name === outcome ? "task-delivery" : github ? "github-issue-delivery" : "azure-devops-work-item-delivery";
      return `Publish specified local branches or worktrees as verified ${service} PRs. Only when explicitly named ${name} or delegated for this target by an explicitly requested ${delivery}` +
        (github ? ", or on GitHub only by an explicitly requested github-pr-codex-review-cycle or github-pr-publish-and-ai-review-request" : "") +
        ". Verify before any commit or push. Delegate creation to the matching provider only." +
        (github ? " GitHub uses github-pr-create." : "") +
        (azure ? " Azure DevOps uses azure-devops-pr-create." : "") +
        " Stop before review requests.";
    }
    case "worktree-cleanup":
      return `Inspect ${service} worktree cleanup targets for a local branch in the current repository, directly or through delivery. Preview without stopping or deleting anything. ` +
        "Remove only exact confirmed targets after verifying merge or completion.";
  }
}

// Supply only these names and descriptions before recording each first choice.
// The earlier triage and PR Create advice probes use their original catalogs.
export function catalog(provider, both, arm) {
  const entries = inventory(provider, both, "current");
  if (arm === "current") return entries;
  assert.ok(["description", "renamed"].includes(arm));
  const shared = arm === "renamed";
  const result = [];
  const emitted = new Set();
  for (const { name, description } of entries) {
    const outcome = Object.keys(pairs).find(key => pairs[key].includes(name));
    if (!outcome) {
      // Update references in Create and in shared delivery guidance. Never
      // rewrite a prefix of another skill such as github-pr-review-request.
      const text = shared ? description
        .replaceAll("`github-issue-delivery` or `azure-devops-work-item-delivery`", "`task-delivery`")
        .replaceAll("github-issue-delivery or azure-devops-work-item-delivery", "task-delivery")
        .replace(/\bgithub-issue-delivery\b(?!-)/g, "task-delivery")
        .replace(/\b(?:github|azure-devops)-pr-publish\b(?!-)/g, "pr-publish") : description;
      result.push({ name, description: text });
      continue;
    }
    if (shared && emitted.has(outcome)) continue;
    emitted.add(outcome);
    const call = shared ? outcome : name;
    const joint = shared && both;
    result.push({
      name: call,
      description: describe(outcome, call, joint || name.startsWith("github-"), joint || name.startsWith("azure-")),
    });
  }
  assert.equal(new Set(result.map(({ name }) => name.toLowerCase())).size, result.length, "catalog collision");
  return result;
}
