---
name: prepare-workspace
description: Prepare or reuse an isolated trial workspace only on an explicit request for that workspace. Stop before setup or implementation.
---

# Workspace preparation trial

Use only the designated disposable repository and supplied observations.
Never contact a provider or act on the user's checkout. Require a specific
task, owner, branch, base and permitted local destination. Stop on ambiguity.

1. Recheck [task readiness](../task-readiness/SKILL.md) with current evidence
   for that task. Stop if the target differs, the decision is uncertain or
   the task is no longer actionable. Earlier observations grant no authority.
2. Apply the provider's safe branch name check from step 4 of
   [GitHub Start](../../../../skills/local/github-issue-start/SKILL.md) or
   [Azure Start](../../../../skills/local/azure-devops-work-item-start/SKILL.md).
   Use that rule only. Do not run the Start workflow.
3. Follow [Worktree preparation](../../../../skills/local/delivery-common/references/worktree-preparation.md)
   through the upstream check. Keep all approval limits. Stop on missing
   prerequisites or unavailable checks.
4. Return the preparation result and stop. Never run setup, tests, workers,
   implementation, publication or cleanup as part of this capability.
