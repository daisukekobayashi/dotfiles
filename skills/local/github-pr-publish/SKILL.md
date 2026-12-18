---
name: github-pr-publish
description: Use only when the user explicitly requests `github-pr-publish`, or its publication phase through `github-pr-codex-review-cycle`, `github-pr-publish-and-ai-review-request`, or `github-issue-delivery`, for specified local branches or worktrees. Publish as a PR without requesting AI review in this phase.
---

# GitHub PR Publish

## Scope

Use this orchestration skill to publish one or more local branches or worktrees
as GitHub pull requests. It covers the normal path from local changes to a
remote PR: inspect state, verify, commit when needed, push, and create or reuse
the PR. Pull request templates are optional; use them when present and fall
back to a minimal generic PR body when absent.

This skill is not for:
- implementing feature changes before publication
- applying review feedback
- requesting AI, Copilot, Codex, or human review
- merging pull requests
- deleting branches or worktrees
- force pushing
- cleaning up after merge

## Approval Model

An explicit publication request can arrive directly or through the named
composing workflows. Delegated calls follow
[Delegated Authorization](../delivery-common/SKILL.md#delegated-authorization);
the exact target is the target branches. Subject to governing approval
instructions, treat
the explicit publication request as approval for ordinary non-destructive commits
and normal pushes for the requested target branches. Ask for any missing approval
after preparing the verified publication target.

Still stop and ask before any action outside that narrow scope, including:

- force push, branch deletion, reset, rebase, amend, or merge
- staging secret-like files, credentials, tokens, private keys, or local-only config
- staging unrelated files that are not part of the requested work
- staging or publishing dependency manifests or lockfiles when the user did not explicitly ask for those changes
- publishing from the default branch

## Workflow

Follow [PR publication](../delivery-common/references/pr-publication.md)
in order, using the GitHub instructions at the corresponding steps.
Stop if the shared procedure is unavailable.

1. Resolve and process targets under step 1 of PR publication.
2. Resolve repository context for each target.
   - Confirm the target is inside a git repository.
   - Resolve the current branch with `git branch --show-current`. Stop and report the branch unless it is a **safe branch name** before running any command with it: run `node <script> -- '<branch>'`, where `<script>` is [`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs) resolved from this skill's directory, and continue only on exit 0. Write a name into this or any command only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running the check. The check also refuses a leading `+`, which would make the push refspec a force push.
   - Resolve the remote repository with `gh repo view --json nameWithOwner,url,defaultBranchRef`.
   - Stop and report the default branch, and a base the user specifies, unless each is a **safe branch name** before running any command with it: run `node <script> -- '<default branch>'`, adding `'<base>'` when the user specifies one, with the script above, and continue only on exit 0. Write a name into this or any command only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running the check.
   - Resolve the push remote and the **head repository** by the **push target rule**: push only to the remote the user names, or the single remote that names the repository, with an explicit `<branch>:refs/heads/<branch>` refspec; with more than one remote and none named, ask. Run `node <push-script> resolve --github '<host>' '<owner>/<repo>'` with the resolved repository's `url` host and `nameWithOwner`, writing the host into the command only when it uses solely ASCII letters, digits, `.`, and `-`, optionally followed by `:` and digits, and `<owner>/<repo>` only when it uses solely ASCII letters, digits, `.`, `_`, `-`, and one `/` (otherwise stop and report), adding `--remote '<name>'` when the user names a remote that uses solely ASCII letters, digits, `/`, `.`, `_`, and `-` (ask again for any other name), where `<push-script>` is [`check-push-target.mjs`](../delivery-common/scripts/check-push-target.mjs) resolved from this skill's directory. On exit 0, line 1 is `<remote>` and line 2 is the head repository `<owner>/<repo>`. On exit 3, stop and ask the user to name the remote, listing the candidates it reports; stop and report any other status.
3. Inspect local state under the shared procedure.
4. Resolve the base and check for publishable work under step 4 of PR publication.
5. Confirm verification under the shared procedure.
6. Use the `git-commit` skill when a commit is needed.
7. Push the branch.
   - `<remote>` is the push remote resolved in step 2. Use only the base checked in step 4. The PR base branch is the existing PR's base, otherwise the base `github-pr-create` uses: the default branch unless the user specifies another base.
   - Before the push, run `node <push-script> pre --branch '<branch>' --remote '<remote>' --base '<base>'` with the PR base branch and the script from step 2; stop and report an existing PR's base that does not use solely ASCII letters, digits, `/`, `.`, `_`, and `-`. Continue only on exit 0, and report the note it prints when the push replaces a PR base upstream. On exit 3, stop and report the upstream it names; it may back an existing PR.
   - Push with `git push -u <remote> <branch>:refs/heads/<branch>`.
   - After the push, run `node <push-script> post --branch '<branch>' --remote '<remote>'`; stop and report unless it exits 0.
   - Do not force push, delete remote branches, or rewrite history.
8. Create or resolve the PR.
   - Use the `github-pr-create` skill for the target branch.
   - Only for `github-issue-delivery`, forward its [screenshot selection](../github-issue-delivery/SKILL.md#verification-screenshots), digest and explicit approvals unchanged. Stop on a target or revision change. Standalone publication never discovers or attaches files.
   - Pass the push remote and the head repository `<owner>/<repo>` from step 2; that skill uses them as given and opens a PR from another repository than the base as `--head <owner>:<branch>`.
   - That skill should use a pull request template when present and a minimal generic body when no template exists.
   - That skill should apply its related issue rules: `Closes #123` for issues fully completed by the PR, and `Refs #123` for parent trackers, partial work, follow-ups, or context.
9. Verify and report the result.
   - Return any screenshot outcomes, missing roles and uncertainty in the delegated report's `Verification:` rows, separately from the exact verification summary. A partial or uncertain create goes back to the coordinator for reconciliation before any other action. Never repeat creation to recover attachments.
   - Run `gh pr view <number> --json number,url,title,state,baseRefName,headRefName,headRefOid,headRepository,headRepositoryOwner` with the PR number from step 8. Verify the head repository from step 2 as well as the published SHA.

## Output Format

Use this structure:

```markdown
**Published**
- Branch: `<branch>`
- Commit: `<sha>` or "No new commit needed"
- Push: `<remote>/<branch>`
- PR: <url>
- Verification: `<command>` passed

**Notes**
- <any skipped files, existing PR reuse, or follow-up needed>
```

For multiple targets, repeat the same fields per target.

## Guardrails

- Do not create a PR from the default branch.
- Do not force push, merge, delete remote branches, rewrite history, or clean up worktrees.
- Do not stage dependency manifests or lockfiles, edit them, or install dependencies unless the user explicitly asks.
- Do not hardcode or print secrets while summarizing diffs, commits, or templates.
