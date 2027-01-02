// Apply intentional changes to the fixed #478 inventory, independently of
// the profiles and files in the checkout being tested.
import {
  calls as originalCalls, external as originalExternal, local as originalLocal, disabled as previousDisabled,
  noImplicit as previousNoImplicit, explicit as previousExplicit, indirectOnly as previousIndirect,
} from "./skills-baseline.mjs";

// #430 removed the Beads profile. Both remaining providers own triage-common.
export const { beads: removedProfile, ...local } = originalLocal;
export const providers = ["github", "azure-devops"];
// #579, #582, #587, #590, #592, #594, #596, #598 and #602 retire nine pairs. Keep the earlier catalogs independent.
const reviews = ["github-issue-review", "azure-devops-work-item-review"];
for (const profile of providers) {
  local[profile] = local[profile].flatMap(n => {
    if (n.endsWith("-issue-create") || n.endsWith("-work-item-create")) return "task-create";
    if (n.endsWith("-delivery")) return "task-delivery";
    if (n.endsWith("-worktree-cleanup")) return "worktree-cleanup";
    if (n.endsWith("-pr-publish")) return "pr-publish";
    if (n.endsWith("-pr-create")) return "pr-create";
    if (n.endsWith("-pr-review")) return "pr-review";
    if (n.endsWith("-start")) return "task-start";
    if (n.endsWith("-triage")) return "task-triage";
    if (!reviews.includes(n)) return n;
    return profile === "github" ? ["github-common", "task-spec-review"] : "task-spec-review";
  });
  // #658 adds the workflow entry beside Delivery.
  local[profile].splice(local[profile].indexOf("task-delivery") + 1, 0, "agent-workflow");
}
// #655 drops these external skills, leaving the research profile empty, and follows the moved UI skills.
const removedExternal = [
  "ask-matt", "grill-me", "grill-with-docs", "implement", "karpathy-guidelines", "read-arxiv-paper",
  "to-spec", "to-tickets", "triage", "wayfinder", "webapp-testing",
];
export const external = Object.fromEntries(Object.entries(originalExternal).map(([profile, sources]) =>
  [profile, Object.fromEntries(Object.entries(sources).map(([source, skills]) =>
    [source === "ibelick/ui-skills" ? "ibelick/skills" : source, skills.filter(n => !removedExternal.includes(n))],
  ).filter(([, skills]) => skills.length))],
).filter(([, sources]) => Object.keys(sources).length));
const shared = ["pr-review", "task-triage", "task-spec-review", "agent-workflow"];
export const indirectOnly = [...previousIndirect, "github-common"];
export const disabled = [...previousDisabled, "github-common", ...shared];
export const noImplicit = [...previousNoImplicit, ...shared];
export const explicit = [...previousExplicit.filter(n => !n.endsWith("-triage") && !n.endsWith("-pr-review") && !reviews.includes(n) && !n.endsWith("-pr-create") && !n.endsWith("-pr-publish")), ...shared, "pr-create", "pr-publish", "task-delivery"];
export const triageGuides = [
  "triage-common/references/task-planning.md",
  "triage-common/references/lenses.md",
  "triage-common/references/detail-reads.md",
  "triage-common/references/parallel-work.md",
  "triage-common/references/recommendation.md",
  "triage-common/references/readiness.md",
];
export const deliveryGuides = [
  "delivery-common/references/worktree-preparation.md",
  "delivery-common/references/pr-publication.md",
  "delivery-common/references/worktree-cleanup.md",
  "delivery-common/references/completion.md",
];
const current = name => name.endsWith("-worktree-cleanup") ? "worktree-cleanup" : name.endsWith("-start") ? "task-start" : name.endsWith("-pr-create") ? "pr-create" : name.endsWith("-pr-publish") ? "pr-publish" : name;
export const calls = Object.fromEntries(Object.entries(originalCalls).map(([caller, targets]) =>
  [current(caller), targets.map(current)]));
calls["task-delivery"] = calls["azure-devops-work-item-delivery"];
calls["github-common"] = ["github-pr-codex-review-cycle"];
calls["agent-workflow"] = ["task-start", "pr-publish", "worktree-cleanup"];
delete calls["github-issue-delivery"];
delete calls["azure-devops-work-item-delivery"];
delete calls["beads-issue-worktree"];
delete calls["beads-merge-cleanup"];
