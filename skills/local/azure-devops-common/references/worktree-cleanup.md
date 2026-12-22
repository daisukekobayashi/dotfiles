# Azure DevOps Worktree Cleanup

Use only under `worktree-cleanup` and its guardrails. Use the entry's
**Shared checks** for `<script>` and `<cleanup-script>`. Stop if unavailable.

Read `context.md` before checking PR status.

## Workflow

1. Resolve the cleanup target.
   - Use the original target on standalone recovery. Otherwise prefer an
     explicitly named branch.
   - Otherwise use the current feature branch.
   - If the current branch is the default branch and no target is specified,
     stop and ask for the branch.
   - Apply the entry's safe branch name check with `<script>` before any
     command with the branch. Stop unless it passes.
2. Detect whether the target checkout has an associated git worktree and record
   the path if present.
3. Verify cleanup safety from the PR's merge evidence, never from the local
   default branch, which can lag its remote: the local branch counts as merged
   only when step 5's PR lookup reports `completed` and the local branch tip
   equals its `lastMergeSourceCommit`, for any merge type. Step 6's manifest
   checks this and exits 3 with the reason otherwise.
4. If the branch is not merged, its local tip differs from the PR source
   commit, or completion is unclear, stop and explain why cleanup is unsafe.
5. Run the **remote branch deletion check**. Look up the PR for this branch
   (the PR id from the caller's merge evidence when given) with
   `az repos pr show --id <id> --query "{pullRequestId: pullRequestId, targetRefName: targetRefName, status: status, sourceRefName: sourceRefName, lastMergeSourceCommit: {commitId: lastMergeSourceCommit.commitId}, repository: {id: repository.id}, forkSource: forkSource}"`,
   the default branch with `az repos show --repository '<repo>' --query defaultBranch`,
   whether the branch has branch policies with
   `az repos policy list --repository-id <repo id> --branch refs/heads/<branch>`,
   and the other active PRs with
   `az repos pr list --source-branch <branch> --status active`; if any lookup
   fails, stop the whole cleanup. In standalone cleanup, resolve the source
   remote from the user-named remote, the exact branch upstream, or the only
   local remote before looking up the PR. Stop on an ambiguous, incomplete,
   or conflicting source. Use the accepted remote URL forms in the context
   reference to get its organization, project, and repository. Keep a final
   `.git` in the repository component as part of its name. Before
   constructing commands, require ASCII letters, digits, `.`, `_`, and `-`
   in the organization, allow those characters and spaces in project and
   repository names, require decimal digits in the PR ID, and require ASCII
   letters, digits, `/`, `.`, `_`, and `-` in the remote name or private JSON
   path. Stop on any other character. Read the source repository ID with
   `az repos show --organization 'https://dev.azure.com/<source-org>' --project '<source-project>' --repository '<source-repo>' --query id --output tsv`.
   Require the repository ID from that lookup to be a UUID before building
   the verification command. Scope the PR lookup to the resolved PR
   organization with `--organization` and `--output json`, save its response
   to a private file outside the worktree, and use the same response for all
   PR facts. Do not print the raw JSON. Before the remote check, run
   `node <cleanup-script> verify-merge --azure '<source-org>' '<source-project>' '<source-repo>' --source-repository-id '<source-id>' --branch <branch> < '<pr-json>'`,
   adding `--remote '<name>'` before the redirection only when the user
   names it. Any non-zero exit stops the whole cleanup before confirmation.
   A verified fork may establish local merge evidence; its remote branch is
   kept. A caller's verified merge evidence and Caller preview use the
   existing lookup by PR ID. Then run
   `node <cleanup-script> remote <facts>`, where `<facts>` is
   `--azure '<org>' '<project>' '<repo>' --branch <branch> --pr-state <status> --pr-head <lastMergeSourceCommit> --cross-repo <true when forkSource is set> --default-branch '<default branch>' --protected <true when any policy applies> --open-prs <other active PRs>`
   with the default branch without `refs/heads/`, plus `--remote '<name>'`
   when the user names one, writing the organization, project, and repository
   percent-decoded and only when each uses solely ASCII letters, digits, space,
   `.`, `_`, and `-`, and every other value only when it uses solely ASCII
   letters, digits, `/`, `:`, `.`, `_`, and `-` (otherwise stop and report).
   Exit 0 proposes deleting the remote
   branch or reports it absent; exit 3 keeps it, so report the reason and
   continue without it; any other status stops the whole cleanup.
6. For execution, return to step 6 of the `worktree-cleanup` entry.

## Caller preview

When a delivery caller combines the merge and cleanup confirmations, it asks for
a preview before the merge. Run steps 1-2 and step 5's lookups, then run step
6's `manifest` command with `--preview`, which checks step 5's conditions other
than the completed state with the PR source commit to be merged as the expected
remote SHA and local branch tip, and lists each process's PID, start time, and cwd as
`list-processes.sh` reports them, each Compose project with its `working_dir`
and volumes, and each temporary file path. Return the printed targets and the
manifest path; on any non-zero status return no preview, so cleanup keeps its
own confirmation. Remove and stop nothing.

After the merge, run the full workflow; step 7's compare against the preview
manifest decides whether the targets match the preview. One tolerated
difference is a previewed remote branch that no longer exists, such as a source
branch deleted on PR completion: compare drops it and reports it as already
deleted by the host. Compare also accepts a previewed local branch that no
longer exists, reporting it as already deleted, and, with `--after-stop`,
previewed runtime resources the confirmed stop removed. A combined
confirmation authorizes stopping or removing only runtime resources whose
identifiers match the preview; any new or different resource needs its own
confirmation.
