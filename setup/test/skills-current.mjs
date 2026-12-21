// Apply intentional changes to the fixed #478 inventory, independently of
// the profiles and files in the checkout being tested.
import { calls as originalCalls, local as originalLocal } from "./skills-baseline.mjs";

// #430 removed the Beads profile. Both remaining providers own triage-common.
export const { beads: removedProfile, ...local } = originalLocal;
export const providers = ["github", "azure-devops"];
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
export const calls = { ...originalCalls };
delete calls["beads-issue-worktree"];
delete calls["beads-merge-cleanup"];
