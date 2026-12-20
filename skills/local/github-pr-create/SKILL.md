---
name: github-pr-create
description: Use only when the user explicitly requests `github-pr-create`, or when `github-pr-publish` delegates PR creation for an explicitly user-requested publication workflow. If asked to use skills to open a PR but neither condition holds, show the exact invocation and wait before any write, even after verification or interruption. Do not silently switch routes. Clarify ambiguous permission to act directly. This leaves planning for outcome-only requests and authorized direct action unchanged. Create or resolve a PR from the current branch without committing, pushing, or requesting review.
---

# GitHub PR Create

## Scope

Use this skill to create a GitHub pull request from the current branch while
respecting the repository's pull request template when one exists. Templates
are optional; if no template exists, create a minimal generic body with summary
and test sections.

Delegated calls follow
[Delegated Authorization](../delivery-common/SKILL.md#delegated-authorization);
the exact target is the branch and base, for PR creation.

This skill is not for:
- committing changes
- pushing branches
- requesting AI, Copilot, Codex, or human review
- merging pull requests
- editing implementation files

## Workflow

1. Resolve repository context.
   - Confirm the working directory is inside a git repository.
   - Resolve the current branch with `git branch --show-current`.
   - Stop and report the branch unless it is a **safe branch name** before running any command with it: run `node <script> -- '<branch>'`, where `<script>` is [`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs) resolved from this skill's directory, and continue only on exit 0. Write a name into this or any command only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running the check.
   - Resolve the remote repository with `gh repo view --json nameWithOwner,url,defaultBranchRef`. This is the PR **base repository**; `<base host>` is the host of its `url`.
   - For direct creation use the default branch unless the user specifies
     another base. For delegated creation use the base selected by
     `github-pr-publish`, including an existing PR's non-default base.
     Stop if the handoff is missing either repository or ref, the full
     pushed SHA or the prior PR lookup result (number or confirmed absence).
   - Stop and report the base branch unless it is a **safe branch name** before running any command with it: run `node <script> -- '<base>'` with the script above, and continue only on exit 0. Write a name into this or any command only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running the check.
   - Stop if the current branch is the default branch.
   - Resolve the **head repository**, the `<owner>/<repo>` the branch was pushed to. Use the push remote and `<owner>/<repo>` that `github-pr-publish` passes, as given. For direct creation use a head `<owner>/<repo>` the user names if supplied. Otherwise, when the skill is invoked directly, resolve it by the push target rule in [`github-pr-publish`](../github-pr-publish/SKILL.md#resolve-the-target): run `node <push-script> resolve --github '<base host>' '<owner>/<repo>'` with the base repository's `nameWithOwner`, writing the host into the command only when it uses solely ASCII letters, digits, `.`, and `-`, optionally followed by `:` and digits, and `<owner>/<repo>` only when it uses solely ASCII letters, digits, `.`, `_`, `-`, and one `/` (otherwise stop and report), adding `--remote '<name>'` when the user names a remote that uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`, where `<push-script>` is [`check-push-target.mjs`](../delivery-common/scripts/check-push-target.mjs) resolved from this skill's directory. On exit 0, line 2 is the head repository. Otherwise stop and ask the user to name the head `<owner>/<repo>` or the remote; do not fall back to a bare `--head <branch>`.
   - Stop and report the head owner unless it is a **safe owner name**, using only `[A-Za-z0-9-]` and not starting with `-`. Check it before any command uses it, including an owner that `github-pr-publish` passes.
   - The PR is **cross-repository** when the head repository differs from the base repository, compared case-insensitively.
   - Read the exact remote branch and its full SHA from the resolved head
     repository on the base host. If unpublished, ambiguous or unverifiable,
     stop before creation. Never accept a prompt to push. For delegated
     creation match both repositories and refs and the full pushed SHA
     against GitHub. Stop on any discrepancy before writing.
     For direct creation use only the published contents.
2. Find an optional pull request template.
   - Check these paths in order:
     - `.github/pull_request_template.md`
     - `.github/PULL_REQUEST_TEMPLATE.md`
     - `.github/PULL_REQUEST_TEMPLATE/*.md`
   - If multiple files exist under `.github/PULL_REQUEST_TEMPLATE/` and the right one is not obvious from the user request, stop and ask which template to use.
   - If no template exists, use a minimal generic body with summary and test sections.
3. Build the PR body in a temporary file.
   - Preserve the selected template headings and checklist structure.
   - Fill only facts supported by the current diff, commits, or verification logs.
   - Leave unknown template fields as clear placeholders instead of inventing details.
   - In the related issues section, use `Closes #123` when this PR fully
     satisfies the issue acceptance criteria and the issue should close when the
     PR merges.
   - Use `Refs #123` for parent trackers, umbrella issues, design/context
     issues, partial implementation, follow-up work, or related issues that are
     not fully completed by this PR.
   - Prefer `Closes` as the canonical auto-close keyword. Use `Fixes` only when
     the repo or user explicitly wants bug-fix wording. Do not use `Relates to`;
     use `Refs` for non-closing relationships.
   - For multiple completed issues, repeat the keyword for each issue, for
     example `Closes #123` and `Closes #124`, then add any parent tracker as
     `Refs #316`.
   - Do not use an auto-closing keyword for a parent tracker unless this PR
     completes the whole tracker.
4. Avoid duplicate PRs.
   - Scope all PR commands to the resolved base host and repository.
   - Check open PRs in the base repository for this source repository and
     branch across all bases. Inspect the matching PR with `gh pr view <number> --json number,url,state,headRefName,baseRefName,headRefOid,headRepository,headRepositoryOwner`.
     Require a unique match for the resolved repositories, refs and published
     SHA and any existing PR number from publication before reuse.
     Stop on failed lookup, ambiguity, conflicting evidence
     or a missing or changed PR previously identified for this request.
     After an uncertain create, reconcile the original attempt and report
     any remaining uncertainty without creating another PR.
   - If a PR exists and its head repository is the head repository (`headRepositoryOwner.login`/`headRepository.name`, compared case-insensitively), return that PR and do not create another one.
   - If a PR exists with another head repository or none, stop and report its number, URL, and head repository; do not create or reuse a PR.
5. Create the PR.
   - Only after confirmed absence, use the resolved base for this request. Check approval before writing.
   - With a [delivery screenshot selection](../github-issue-delivery/SKILL.md#verification-screenshots), follow **Create with screenshots** below in place of the ordinary command. Without one, including standalone use, never attach files.
   - Use `gh pr create --base <base> --head <branch> --body-file <tmp-file>`.
   - For a cross-repository PR, pass `--head <owner>:<branch>` with the head repository's owner instead of `--head <branch>`.
   - If a title is not provided, derive a concise title from the branch name and recent commits.
6. Verify the result.
   - Run `gh pr view <number> --json number,url,title,state,baseRefName,headRefName,headRefOid,headRepository,headRepositoryOwner` with the PR number from step 4 or the URL `gh pr create` printed.
   - Stop and report unless the PR's head repository is the head repository.
   - Verify the open PR, both repositories, refs and published SHA. Return
     its number, URL and creation or reuse. Preserve known results on any
     failure and report uncertain writes separately.

## Create with screenshots

Only accept the coordinator's separate approvals through `github-pr-publish`
for a new PR. Match the checked selection and its digest to those approvals,
the resolved repositories, refs, published SHA and verified files. Recheck
the delegation, log the intent with the selection path and digest, and run
[create-with-screenshots.mjs](scripts/create-with-screenshots.mjs) once:

```text
node <script> -- <selection.json> <selection-sha256> <title> <tmp-file>
```

Pass literal arguments. Keep the safe body from step 3 free of local image
references, even as placeholders. The helper adds an ordering key and lets
`gh pr create --attach` append Markdown using approved copies with public-safe
names and role labels. It checks the source SHA and binds the CLI's PR URL
to one GraphQL snapshot of the creator, target, unedited body and appended
references, including after a nonzero CLI exit.

- Exit 0: record the PR and each role and asset ID, then verify under step 6.
- Exit 2 with `unavailable`: no transmission (for example Enterprise Server, no `--attach`,
  insufficient push access, more than 50 images or an image over 10 MiB).
  Report the limitation. Only for optional attachments, recheck the source
  head, existing PR and prior intents before ordinary summary-only creation.
- Otherwise stop, record observed outcomes and return them to the coordinator.
  Preserve the private `.attempt` directory beside the selection. Never
  recreate the selection to bypass it or fall back after an uncertain write.

## Guardrails

- Do not commit, push, merge, or request reviews.
- Do not hardcode or print secrets while summarizing diffs or templates.
- Do not modify repository files while preparing the PR body.
- If GitHub authentication, permissions, or branch publication blocks PR creation, report the blocker and stop.
