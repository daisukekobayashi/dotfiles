---
name: pr-publish
description: Use only when the user explicitly requests pr-publish, or its publication phase through task-delivery for GitHub or Azure DevOps, or through github-pr-codex-review-cycle or github-pr-publish-and-ai-review-request on GitHub only. Also as a step of an `agent-workflow` workflow that the user explicitly requested. For unnamed skill requests show the exact invocation and wait. Stop if the selected provider is missing. Verify, commit if needed, push and delegate to pr-create with the prior PR lookup result. Never request review or merge.
---

# PR Publish

## Scope

Use this orchestration skill to publish one or more local branches or worktrees
as GitHub or Azure DevOps pull requests. It covers the normal path from local changes to a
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

An `agent-workflow` workflow that the user explicitly requested may also call
this skill when that workflow lists it as a step. A one-off plan that the user
agreed to counts when it names this skill. The caller names the workflow and
its source, and forwards the user's request and exact target. In its
`delivery` workflow, the limits for `task-delivery` apply. Accept no other
new caller.

Still stop and ask before any action outside that narrow scope, including:

- force push, branch deletion, reset, rebase, amend, or merge
- staging secret-like files, credentials, tokens, private keys, or local-only config
- staging unrelated files that are not part of the requested work
- staging or publishing dependency manifests or lockfiles when the user did not explicitly ask for those changes
- publishing from the default branch
- on Azure DevOps, completing PRs, enabling auto-complete, changing policies,
  voting, approving, or requesting reviewers

## Workflow

Require an explicit request for this skill or the authorized publication
phase of a listed workflow for the same service. An `agent-workflow` call is
one under Approval Model. Never redirect retired
names. For a request to use skills without naming one, show `$pr-publish`
on Codex or `/pr-publish` on Claude Code with the intended target and wait.
Outcome-only planning and separately authorized direct action stay unchanged.

For each target, before any other operation, on resume and after a target
change, run `node <target-script> --guide pr-publish` from the task's checkout
and wait. `<target-script>` is the absolute path of
[`resolve-task-target.mjs`](../triage-common/scripts/resolve-task-target.mjs),
resolved from this skill's installed directory without following links. Pass
only a service, repository or host the user or caller named, as `--help`
shows. Continue only on a printed verdict `resolved`, with its target and
guide alone. Otherwise stop and report the reason (see `--help`), and ask on
`ask`. Stop if the target conflicts with the delegation. On Azure DevOps read
`references/context.md` next.

Follow [PR publication](../delivery-common/references/pr-publication.md)
in order. Stop if the shared procedure is unavailable.

### Resolve the target

- Confirm the target is inside a git repository.
- Resolve the current branch with `git branch --show-current`. Stop and report the branch unless it is a **safe branch name** before running any command with it: run `node <script> -- '<branch>'`, where `<script>` is [`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs) resolved from this skill's directory, and continue only on exit 0. Write a name into this or any command only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running the check. The check also refuses a leading `+`, which would make the push refspec a force push.
- Resolve the default branch with the selected guide.
- Stop and report the default branch, and a base the user specifies, unless each is a **safe branch name** before running any command with it: run `node <script> -- '<default branch>'`, adding `'<base>'` when the user specifies one, with the script above, and continue only on exit 0. Write a name into this or any command only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running the check.
- The base is the target branch on Azure DevOps. Resolve the push remote
  using the selected guide, where `<push-script>` is [`check-push-target.mjs`](../delivery-common/scripts/check-push-target.mjs) resolved from this skill's directory.
  Stop if a required script is unavailable.

### Push the branch

- `<remote>` is the push remote resolved under **Resolve the target**. Use only the base selected during PR lookup.
- Before the push, run `node <push-script> pre --branch '<branch>' --remote '<remote>' --base '<base>'` with the PR base branch and the script from **Resolve the target**; stop and report an existing PR's base that does not use solely ASCII letters, digits, `/`, `.`, `_`, and `-`. Continue only on exit 0, and report the note it prints when the push replaces a PR base upstream. On exit 3, stop and report the upstream it names; it may back an existing PR.
- Push with `git push -u <remote> <branch>:refs/heads/<branch>`. Write the checked branch and remote names out in this command, and use no shell variable, with or without braces: zsh treats letters such as `:r`, `:a`, `:c` or `:e` after an unbraced variable as modifiers and changes the refspec.
- After the push, run `node <push-script> post --branch '<branch>' --remote '<remote>'`; stop and report unless it exits 0.
- Do not force push, delete remote branches, or rewrite history.

### Provider steps

Use only the selected guide for the publication hold, creation or reuse
through `pr-create` and confirmation. Keep the same service, repositories,
refs, pushed SHA, prior lookup result and approvals throughout. Stop if
`pr-create` is unavailable. Never repeat a successful or uncertain write.

## Output Format

For a confirmed publication use this structure:

```markdown
**Published**
- Source: `<host>/<head repository>@<branch>`
- Base: `<host>/<base repository>@<base>`
- Published head: `<full SHA>`
- Commit: `<sha>` or "No new commit needed"
- Push: `<remote>/<branch>`
- PR: #<number> <url> (created or reused)
- Verification: `<command>` passed

**Notes**
- <any skipped files or follow-up needed>
```

For multiple targets, repeat the same fields per target.

## Guardrails

- Do not create a PR from the default branch.
- Do not force push, merge, delete remote branches, rewrite history, or clean up worktrees.
- Do not stage dependency manifests or lockfiles, edit them, or install dependencies unless the user explicitly asks.
- Do not hardcode or print secrets while summarizing diffs, commits, or templates.
