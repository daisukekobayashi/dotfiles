---
name: github-worktree-cleanup
description: Inspect GitHub worktree cleanup targets without removing them, or clean up a merged branch and its worktree after confirmation.
---

# GitHub Worktree Cleanup

## Workflow

Read [Worktree cleanup](../delivery-common/references/worktree-cleanup.md)
first. If unavailable, stop. On interruption apply its **Interruption** rules
before any other step. For inspection only, follow **Inspection** and return
the inventory even if merge evidence is unavailable. Never stop or delete
anything on that path. For delivery's pre-merge preview use only
[Caller preview](#caller-preview). For execution use the steps below.

1. Resolve the cleanup target.
   - Use the original target on standalone recovery. Otherwise prefer an
     explicitly named branch.
   - Otherwise use the current feature branch.
   - If the current branch is the default branch and no target is specified, stop and ask for the branch to clean up.
   - Stop and report the branch unless it is a **safe branch name** before running any command with it: run `node <script> -- '<branch>'`, where `<script>` is [`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs) resolved from this skill's directory, and continue only on exit 0. Write a name into this or any command only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running the check.
2. Detect whether the target checkout has an associated git worktree and record the path if present.
3. Verify that cleanup is safe from the PR's merge evidence, never from the local default branch, which can lag its remote: the local branch counts as merged only when step 5's PR lookup reports `MERGED` and the local branch tip equals its `headRefOid`, for any merge method. Step 6's manifest checks this and exits 3 with the reason otherwise.
4. If the branch is not merged, its local tip differs from the PR head, or completion is unclear, stop and explain why cleanup is unsafe.
5. Run the **remote branch deletion check**. Look up the PR for this branch
   (the PR number from the caller's merge evidence when given) with
   `gh pr view <number> --json number,state,baseRefName,headRefName,headRefOid,isCrossRepository,headRepository,headRepositoryOwner,url`,
   the default branch with `gh repo view --json defaultBranchRef`, whether the
   branch is protected with `gh api --paginate 'repos/<owner>/<repo>/branches?protected=true' --jq '.[].name'`,
   and the other open PRs with `gh pr list --head <branch> --state open --json number`;
   if any lookup fails, stop the whole cleanup. In standalone cleanup, before
   looking up the PR, resolve its host and base repository from the current
   repository context.
   Before constructing commands, allow only ASCII letters, digits, `.` and `-`
   in the host, those characters and `_` in each repository component, and
   ASCII letters, digits, `/`, `.`, `_`, and `-` in the remote name or private
   JSON file path. Stop on any other character. Run
   `node <cleanup-script> github-source --github '<host>' '<base-owner>/<base-repo>' --branch <branch>`,
   adding `--remote '<name>'` only when the user names it. Continue only on
   exit 0 with one source `<owner>/<repo>` from the selected local remote.
   When only the branch is given, read its exact local tip and list closed
   PRs in the resolved base using the source owner returned by the check:
   `gh api --hostname '<host>' --method GET --paginate 'repos/<base-owner>/<base-repo>/pulls' -f 'head=<source-owner>:<branch>' -f state=closed --jq '.[] | select(.merged_at != null) | {number, ref: .head.ref, sha: .head.sha, repository: .head.repo.full_name}'`.
   A head filter identifies a branch even when its name is numeric. Use only
   a unique PR number whose source repository, branch and SHA match the local
   evidence. Compare the repository with case ignored and the branch and SHA
   exactly. If that does not identify one PR, stop and report that an
   explicit PR number is needed. Require a positive decimal PR number. Pass
   `--repo '<host>/<base-owner>/<base-repo>'` to the PR and open-PR lookups above.
   Read the default branch with
   `gh repo view '<host>/<base-owner>/<base-repo>' --json defaultBranchRef`.
   For the protection lookup, use that base repository in the API path and
   pass `--hostname '<host>'`.
   Save the PR response to a private file outside the worktree. Before the remote check, run
   `node <cleanup-script> verify-merge --github '<host>' '<base-owner>/<base-repo>' --branch <branch> < '<pr-json>'`,
   adding `--remote '<name>'` before the redirection only when the user names it.
   Any non-zero exit stops the whole cleanup before confirmation. The check
   binds the PR source to the user-named remote, the exact branch upstream,
   or the only local remote independently of the PR response. Use the same
   response for all PR facts without printing its raw JSON. A verified fork
   may establish local merge evidence, and its remote branch is kept. A
   caller's verified merge evidence and Caller preview use the existing
   lookup by PR number. Then run `node <cleanup-script> remote <facts>`, where
   `<facts>` is `--github '<host>' '<owner>/<repo>' --branch <branch> --pr-state <state> --pr-head <headRefOid> --cross-repo <isCrossRepository> --default-branch '<default branch>' --protected <true|false> --open-prs <other open PRs>`
   with the PR URL's host and its head repository, plus `--remote '<name>'`
   when the user names one, writing each value into the command only when it
   uses solely ASCII letters, digits, `/`, `:`, `.`, `_`, and `-` (otherwise
   stop and report), and `<cleanup-script>` is
   [`check-cleanup-targets.mjs`](../delivery-common/scripts/check-cleanup-targets.mjs)
   resolved from this skill's directory. Exit 0 proposes deleting the remote
   branch or reports it absent; exit 3 keeps it, so report the reason and
   continue without it; any other status stops the whole cleanup.
6. Follow [Confirmation and execution](../delivery-common/references/worktree-cleanup.md#confirmation-and-execution)
   through step 10. Before removal, follow `../worktree-runtime-cleanup/SKILL.md`
   for the confirmed worktree only at the point step 7 specifies.

## Caller preview

When a delivery caller combines the merge and cleanup confirmations, it asks for a preview before the merge. Run steps 1-2 and step 5's lookups, then run step 6's `manifest` command with `--preview`, which checks step 5's conditions other than the merged state with the PR head SHA to be merged as the expected remote SHA and local branch tip, and lists each process's PID, start time, and cwd as `list-processes.sh` reports them, each Compose project with its `working_dir` and volumes, and each temporary file path. Return the printed targets and the manifest path; on any non-zero status return no preview, so cleanup keeps its own confirmation. Remove and stop nothing.

After the merge, run the full workflow; step 7's compare against the preview manifest decides whether the targets match the preview. One tolerated difference is a previewed remote branch that no longer exists, such as one the host deleted on merge: compare drops it and reports it as already deleted by the host. Compare also accepts a previewed local branch that no longer exists, reporting it as already deleted, and, with `--after-stop`, previewed runtime resources the confirmed stop removed. A combined confirmation authorizes stopping or removing only runtime resources whose identifiers match the preview; any new or different resource needs its own confirmation.

## Guardrails

- Treat cleanup as destructive and require explicit confirmation.
- Never delete an unmerged branch. Decide merged from the PR's merge evidence, never from the local default branch.
- Remove a remote branch only when step 5 proposed it and the user confirmed it, or when the user explicitly asks.
- This skill cleans up only the local branch, the local worktree, the remote branch confirmed in step 6, and confirmed runtime resources covered by `../worktree-runtime-cleanup/SKILL.md`.
- Never assume the current branch is disposable just because the prompt says "merged."
- If git refuses removal because the worktree is busy or dirty, stop and report the exact blocker.
