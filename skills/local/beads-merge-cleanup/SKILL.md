---
name: beads-merge-cleanup
description: Finish completed Beads issue work by committing a feature branch, merging it back to the base branch, closing the bead, and cleaning up local worktree and branch state. Use when the user asks to commit/merge/close a Beads issue, clean up a Beads worktree, or complete a bd issue workflow.
---

# Beads Merge Cleanup

## Overview

Complete a Beads-backed development branch with evidence: verify, commit, merge to the base branch, verify again, close the bead, then remove local worktree and branch resources.

## Workflow

1. Identify the bead and branch.
   - Prefer an explicit bead ID from the user.
   - Otherwise infer from the current branch/worktree and confirm if unclear.
   - Stop and report the branch unless it is a **safe branch name** before running any command with it: run `node <script> -- '<branch>'`, where `<script>` is [`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs) resolved from this skill's directory, and continue only on exit 0. Write a name into this or any command only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running the check.
   - Run `bd show <id>`.
   - Identify the agreed local base branch separately from the feature branch. Prefer `main` unless local context says otherwise. Apply the same safe branch name check to the base and retain both names for the merge.
2. Inspect git state in the feature worktree.
   - `git status --short --branch`
   - Inspect the relevant diff for staging. This routine check does not count as a review round.
   - Stage only intended files.
3. Verify before commit.
   - Run focused tests/builds that prove the bead acceptance criteria.
   - Run `git diff --check` or `git diff --cached --check` as appropriate.
   - Stop on failure and report the blocker.
4. Commit the feature branch.
   - Use `git-commit` conventions.
   - Use a conventional commit message tied to the bead scope.
   - Do not include unrelated or user-owned changes.
   - When a formal review is requested, pin its scope and full committed head **before that round starts**. Give the reviewer those revisions; record later fixes and rechecks at their own commits. Reuse a prior round only when its evidence identifies the reviewed revision and the cited lines in that revision.
5. Merge back to the base branch.
   - If a review took place, establish the round evidence for [Review decisions](../delivery-common/references/review-decisions.md) before merging. A working-tree review of a file changed before commit may have no corresponding committed lines. Record the affected round, findings and missing snapshot explicitly; never assign a later SHA to that round. If evidence cannot be recovered, hold the merge and report the gap for a decision. A separately authorized review on a pinned commit is a new round and cannot establish the missing historical locations. For a bead with no review, continue directly to the merge.
   - From the main checkout, set `base_branch` and `feature_branch` to the checked names from step 1. Run the following as one command. On a mismatch, detached HEAD, or other failure, stop and report it with the bead still open.

     ```sh
     current_ref=$(git symbolic-ref --quiet HEAD) &&
       [ "$current_ref" = "refs/heads/$base_branch" ] &&
       git merge --ff-only -- "refs/heads/$feature_branch"
     ```
   - Do not rebase or force-push unless explicitly requested.
6. Verify on the merged base branch.
   - Re-run the same focused verification used before commit.
   - Compile/build if the touched files require it.
7. Close the bead only after merge and merged-branch verification pass.
   - If this bead had a review, prepare its note using [Review decisions](../delivery-common/references/review-decisions.md) for the actual reviewed rounds and verified merged commit. Use the bead's disclosure and write approvals. Preview the exact target and body when approval is needed.
   - Read the target's notes field with `bd show <id>` in the verified bead store. Preserve prior notes. Before an authorized append, record the target, prior notes digest and intended body in private task state. Use `bd note <id> --file <body-file>`; read back the same bead and verify its prior text and exactly one appended body. Record the result. On resume reuse the verified append; reconcile an interrupted append against the prior digest and intended body. Hold closure on a missing, changed or ambiguous outcome rather than appending again. Without a review, retain the optional commit and verification summary.
   - `bd close <id> --reason "Merged <summary> in <hash>."`
8. Clean up local resources.
   - Follow `../worktree-runtime-cleanup/SKILL.md` for the worktree path. If that file is absent, say so in the report.
   - Remove the worktree from a safe directory, never from inside the worktree.
   - Set `worktree_path` to the selected worktree's absolute path and remove only its registration and working tree:

     ```sh
     git worktree remove -- "$worktree_path"
     ```
   - Delete the local feature branch after the worktree is removed: `git branch -d <branch>`.
9. Report final state.
   - Commit hash, base branch status, tests run, bead status, cleanup result, and next ready bead from `bd ready`.

## Safety Checks

- If the feature branch is dirty after commit, stop before merging.
- If the merge is not fast-forward, stop and explain the conflict or divergence.
- If merged-branch verification fails, do not close the bead or clean up the worktree.
- If branch/worktree removal is refused, report the exact blocker.
- Never delete a remote branch unless the user explicitly asks.
- Treat cleanup as destructive; only do it when the user asked for cleanup or confirmed the completion workflow.

## Sandbox Notes

Git operations that update `.git` refs or worktree registrations may require escalation in restricted sandboxes. If a command fails with a read-only `.git` lock/ref error, rerun the same necessary command with approval rather than changing the workflow.
