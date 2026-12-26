---
name: worktree-cleanup
description: Inspect local worktrees and branches for GitHub or Azure DevOps without removing anything, preview cleanup for delivery, or clean up a merged PR branch and worktree after explicit confirmation. Return known inventory even if merge evidence is unavailable. Stop interrupted delegated cleanup.
---

# Worktree cleanup

Read [Worktree cleanup](../delivery-common/references/worktree-cleanup.md)
first. If unavailable, stop. On interruption apply its **Interruption** rules
before any other step. Return blocked for interrupted delegation or preview,
even with confirmation. Never redirect an explicit request for a retired name.

For inspection only, follow **Inspection** and return the inventory even if
merge evidence is unavailable. Never request deletion approval, stop a runtime
or remove anything during inspection. For delivery's pre-merge preview use
only the selected guide's **Caller preview**. Neither result grants approval.

## Select the provider for this target

Before any service access, including on resume or after a target change, run
`node <target-script> --guide worktree-cleanup` from the task's checkout and
wait. `<target-script>` is the absolute path of
[`resolve-task-target.mjs`](../triage-common/scripts/resolve-task-target.mjs),
resolved from this skill's installed directory without following links. Pass
only a service, repository or host the user or caller named, as `--help`
shows. Continue only on a printed verdict `resolved`, with its target and
guide alone. Otherwise stop and report the reason (see `--help`), and ask on
`ask`. Inspection still returns the known local inventory with that reason,
and marks merge and deletion eligibility unverified.

For delivery, keep the caller's PR, both repositories and refs, published
revision and worktree together. Recheck them against local and provider
evidence. Stop on conflict. On Azure DevOps read `references/context.md`
before checking PR status.

## Shared checks

Use these definitions for both guides, including inventory and preview.
Stop the affected step if a required helper is unavailable.

- Stop and report the branch unless it is a **safe branch name** before running any command with it: run `node <script> -- '<branch>'`, where `<script>` is [`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs) resolved from this skill's directory, and continue only on exit 0. Write a name into this or any command only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running the check.
- `<cleanup-script>` is
  [`check-cleanup-targets.mjs`](../delivery-common/scripts/check-cleanup-targets.mjs)
  resolved from this skill's directory.

Follow the selected guide's steps for the requested mode. For execution,
after steps 1–5 require provider merge proof and proceed to step 6 below.

6. Follow [Confirmation and execution](../delivery-common/references/worktree-cleanup.md#confirmation-and-execution)
   through step 10. Before removal, follow `../worktree-runtime-cleanup/SKILL.md`
   for the confirmed worktree only at the point step 7 specifies.

## Guardrails

- A merge approval alone does not authorize cleanup. Preserve separate remote approval.
- Clean up only the local branch, local worktree, the remote source branch
  confirmed in step 6, and confirmed runtime resources covered by
  `../worktree-runtime-cleanup/SKILL.md`.
- Treat cleanup as destructive and require explicit confirmation.
- Never delete an unmerged branch. Decide merged from the PR's merge evidence,
  never from the local default branch.
- Remove a remote branch only when step 5 proposed it and the user confirmed
  it, or when the user explicitly asks.
- Never assume the current branch is disposable just because the prompt says
  "merged" or "completed."
- If git refuses removal because the worktree is busy or dirty, stop and report
  the exact blocker.
