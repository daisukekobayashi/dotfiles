# Worktree preparation

Use the caller's verified target, safe branch name check, base selection
rules and approval limits. Stop if any prerequisite is missing. Recheck
readiness before creating or reusing a workspace when relying on an earlier
decision. Use available worktree tools or Git directly.

1. Inspect `git status --short` and `git worktree list --porcelain` before
   changing state. Reuse a worktree only when its branch, changes and
   ownership match the task and no other worker is using it. Being in a
   linked worktree alone is insufficient. Stop and report a reused branch
   that is not a **safe branch name** before running any command with it.
   For reuse, resolve its base as in step 2 and check its upstream as in step 5.
2. Resolve the base from the user's request or repository convention.
   Otherwise inspect the default branch and local branch state. Ask only
   if the intended base remains ambiguous. Do not silently branch from
   another task's branch or assume a local ref is current. Record the
   chosen base ref and commit.

   Before any upstream change on reuse, verify the original base ref and
   commit from this workspace's preparation result or creation history.
   Require the same ref and verify that the original commit is an ancestor
   of both the worktree HEAD and the current base tip with
   `git merge-base --is-ancestor` on verified full commit IDs. This allows
   the same ref to advance. An explicitly pinned base commit must
   match the original. A common ancestor alone does not establish the
   original base. On missing or conflicting evidence, stop without changing
   the workspace or upstream. For verified reuse go to step 5.
3. Prefer a native worktree tool when it supports the required base and
   dedicated task branch. Otherwise use Git directly. For manual creation,
   choose the location by user preference, then repository instructions or an
   established worktree directory, then `.worktrees/` at the repository root.
   Check for path and branch collisions. Do not overwrite, force checkout or
   repurpose another task's workspace.
4. Before project-local creation, verify the actual target path is ignored
   with `git check-ignore`. Resolve missing ignore configuration under the
   repository's change and approval rules. Do not automatically commit that
   change. External locations do not need this check.
5. For a new worktree, follow applicable approval rules, honoring existing
   authorization for this task's worktree, then use the selected tool or
   `git worktree add --no-track -b <branch> <path> <base>`. If creation fails,
   diagnose and report it and stop. Never fall back to implementation in the
   original checkout. Verify the resulting path and branch. A detached
   workspace needs a dedicated task branch before implementation.

   For both new and reused worktrees, read the upstream with
   `git config --get-all branch.<branch>.remote` and
   `git config --get-all branch.<branch>.merge` even without a remote-tracking
   ref. No output means no upstream. With more than one value for either key,
   stop and report. Keep no upstream or the same-named branch on the
   publication remote. Publication sets it on first push. If the upstream is
   the base or its local branch (remote `.`), remove it with
   `git branch --unset-upstream <branch>`. Stop and report any other upstream,
   such as a differently named branch or another remote. It may back an
   existing PR.

Return the target, owner, actual path and branch, base ref and commit,
upstream and whether the workspace was created or reused. Report the
original base separately from the current tip when it has advanced. On failure,
report any resources left in place. For a workspace-only request, stop here
before setup, tests, worker dispatch or implementation. The caller owns setup,
baseline checks and worker dispatch. Keep unrelated changes in their original
workspace.
Obtain required approval before removing worktrees or branches during cleanup.
