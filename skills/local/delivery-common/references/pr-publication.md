# PR publication

Follow this sequence under the calling publication skill's approval model
and guardrails. Use the named sections of that skill
and the selected provider guide for provider actions. Resolve and check
the branch, then the default and requested base, before selecting the
push remote. Use only the guide for the confirmed service.
Direct PR creation never enters this workflow or authorizes a commit or push.

## Targets

Resolve the requested branches or worktrees. If none is specified, use
the current worktree and branch. Process targets sequentially across the
entire requested workflow and stop on the first failure or uncertain result.
Before resuming any target, including one previously run on its own, apply
[Interrupted publication](#interrupted-publication).

## Publish each target

1. Use **Resolve the target** to resolve the repository, check branch names
   and select the push remote. Stop on the default branch. Keep the resolved
   target and approvals together throughout publication.
2. Inspect `git status --short --branch`, `git diff --stat` and
   `git diff --check`. On whitespace or conflict-marker errors, stop and
   report them. Run `git log --oneline <default-branch>..HEAD` when that
   branch is available locally. Separate requested work from unrelated
   changes, including staged files. Check modified and untracked paths for
   secrets, credentials and local-only configuration. Never stage them.
3. Look up open PRs for the resolved source repository and branch
   without filtering by the requested base. Stop if the lookup fails or
   matches multiple PRs. Before any write confirm the identity of a match,
   including its source repository and branch. Keep its number for the
   creation skill.
   Apply the same safe branch name check to an existing PR's base before using it in any command.
   An explicit or delegated base must match that base exactly. If the
   existing base is missing, ambiguous or different, stop before staging,
   committing or pushing and report the conflict. With no requested base,
   keep the existing PR's base. With no existing PR, use the requested
   base or the default branch. Keep this choice through PR verification.
   Check the commits against that base and the requested changes
   in the worktree. With no commits ahead and no requested changes, stop
   and report that there is nothing to publish.
4. Reuse a successful verification log from the current conversation only
   if it covers this target after the latest changes. Match the tested
   contents, including staged, unstaged and new task files, even at the
   same HEAD. For delivery use the checked input and coverage under
   [Reusable evidence](completion.md#reusable-evidence). Without reusable
   evidence, find the required verification command in local guidance and run it,
   even on a clean branch. Ask if the command is unclear. On failure or
   missing evidence, stop before staging, committing, pushing or creating a PR
   and report the cause. Apply **Publication hold** if the provider defines
   one. Confirm authority for the exact target before any write.
5. Skip the commit if there are no requested changes left to commit.
   Otherwise preserve unrelated staged changes and stop if the commit
   would include them. Check that the requested inputs still match what
   passed verification before staging and again before committing.
   Use the `git-commit` skill to stage only the
   requested work. If unavailable, report the missing `git-commit`
   prerequisite from `base` and stop. Check the staged diff for scope and
   make one logical commit. Derive its message from the diff, task, branch
   and conversation.
6. Capture the full head SHA with `git rev-parse HEAD`. Stop if the target
   or code differs from what was verified. Use **Push the branch** to push that
   head to the same branch on the resolved remote.
   Require the upstream pre-check, the explicit refspec push and the upstream
   post-check to succeed in order. On any failure stop before PR creation or
   reuse.
7. Use **Create or reuse the PR** to create or reuse a matching PR only
   after the verified push. Pass the source and base repositories and refs,
   full pushed SHA, any existing PR number or explicit absence from the
   lookup, prior outcomes and provider inputs
   under [Delegated Authorization](../SKILL.md#delegated-authorization).
8. Read back the new or existing PR with **Confirm the PR**. Check its open
   state, repositories, source branch, base and head SHA against the publication target. Check the PR
   number against any existing match. Stop on missing or conflicting
   evidence. Report both repositories and refs, full pushed SHA, any new
   commit, push target, PR number and URL, creation or reuse, and verification
   command and result.

## Interrupted publication

Keep each outcome with its target, revision and any returned identifier as
it arrives. On a failed, partial or uncertain action, stop and return the
known outcomes to the caller, including a push or PR that succeeded before
a later check failed. Separate confirmed, failed, unknown and unattempted
actions for each target.

On re-entry reconcile the same request, approvals, target and revision
against local and provider evidence before proceeding. In delivery also
apply [Reconcile writes before proceeding](completion.md#reconcile-writes-before-proceeding).
Verify the remote branch tip after an interrupted push and the matching
PR after an interrupted create. Resume at the first outstanding action
only when the earlier results and required checks are confirmed. Do not
repeat a successful or uncertain write. A PR alone proves neither that every
requested attachment or link arrived nor that a review was requested.
Preserve prior outcomes and stop on any unresolved discrepancy.
