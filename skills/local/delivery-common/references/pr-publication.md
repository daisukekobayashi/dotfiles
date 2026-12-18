# PR publication

Follow this sequence under the calling publication skill's approval model
and guardrails. Use its commands and handoffs at the matching step numbers.
Direct PR creation never enters this workflow or authorizes a commit or push.

1. Resolve the requested branches or worktrees. If none is specified, use
   the current worktree and branch. Process targets sequentially across the
   entire requested workflow and stop on the first failure.
2. Use the provider's step 2 to resolve the repository, check branch names
   and select the push remote. Stop on the default branch. Keep the resolved
   target and approvals together throughout publication.
3. Inspect `git status --short --branch`, `git diff --stat` and
   `git diff --check`. On whitespace or conflict-marker errors, stop and
   report them. Run `git log --oneline <default-branch>..HEAD` when that
   branch is available locally. Separate requested work from unrelated
   changes, including staged files. Check modified and untracked paths for
   secrets, credentials and local-only configuration. Never stage them.
4. Look up open PRs for the resolved source repository and branch
   without filtering by the requested base. Stop if the lookup fails or
   matches multiple PRs. Apply step 2's safe branch
   name check to an existing PR's base before using it in any command.
   An explicit or delegated base must match that base exactly. If the
   existing base is missing, ambiguous or different, stop before staging,
   committing or pushing and report the conflict. With no requested base,
   keep the existing PR's base. With no existing PR, use the requested
   base or the default branch. Keep this choice through steps 7–9.
   Check the commits against that base and the requested changes
   in the worktree. With no commits ahead and no requested changes, stop
   and report that there is nothing to publish.
5. Reuse a successful verification log from the current conversation only
   if it covers this target after the latest changes. Otherwise find the
   repository's required verification command in local guidance and run it,
   even on a clean branch. Ask if the command is unclear. On failure or
   missing evidence, stop before staging, committing, pushing or creating a PR
   and report the cause. Apply any provider hold in step 5 before continuing.
6. Skip the commit if there are no requested changes left to commit.
   Otherwise preserve unrelated staged changes and stop if the commit
   would include them. Use the skill named in step 6 to stage only the
   requested work. If unavailable, report the missing `git-commit`
   prerequisite from `base` and stop. Check the staged diff for scope and
   make one logical commit. Derive its message from the diff, task, branch
   and conversation.
7. Capture the full head SHA with `git rev-parse HEAD`. Stop if the target
   or code differs from what was verified. Use the provider's step 7 to push that
   head to the same branch on the resolved remote.
   Require the upstream pre-check, the explicit refspec push and the upstream
   post-check to succeed in order. On any failure stop before PR creation or
   reuse.
8. Use the provider's creation skill to create or reuse a matching PR only
   after the verified push. Pass the exact branch, PR base and provider inputs
   under [Delegated Authorization](../SKILL.md#delegated-authorization).
9. Read back the new or existing PR with step 9. Check its repository, source
   branch, base and head SHA against the publication target. Stop on missing
   or conflicting evidence. Report the branch, any new commit, push target,
   PR number and URL, creation or reuse, and verification command and result.

## Interrupted publication

On a failed, partial or uncertain action, stop and return the known outcomes
to the caller. Separate confirmed, failed, unknown and unattempted actions
for each target. On re-entry, reconcile the same request, approvals, target
and revision against local and provider evidence before proceeding. Do not
repeat a successful or uncertain write. A PR alone proves neither that every
requested attachment or link arrived nor that a review was requested.
Preserve prior outcomes and report any unresolved discrepancy.
