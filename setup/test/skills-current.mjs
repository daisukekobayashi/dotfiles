// Apply intentional changes to the fixed #478 inventory, independently of
// the profiles and files in the checkout being tested.
import { calls as originalCalls, local as originalLocal } from "./skills-baseline.mjs";

// #430 removed the Beads profile. Both remaining providers own triage-common.
export const { beads: removedProfile, ...local } = originalLocal;
export const providers = ["github", "azure-devops"];
export const calls = { ...originalCalls };
delete calls["beads-issue-worktree"];
delete calls["beads-merge-cleanup"];
