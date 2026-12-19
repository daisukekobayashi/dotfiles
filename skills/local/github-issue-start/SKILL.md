---
name: github-issue-start
description: Use when the user wants to start implementation from one or more GitHub issue numbers in the current repository, especially requests involving multiple issue IDs, separate workstreams, parallel issue work, or isolated issue worktrees.
---

# GitHub Issue Start

## Overview

Start GitHub issue work from the current repository by creating isolated
worktrees. A single issue gets one branch/worktree. Multiple issues are treated
as separate work items: create one branch/worktree per issue and run them in
parallel only after confirming the issues are independent enough to work safely.

When `github-issue-delivery` supplies an implementation brief, prepare the
workspace and baseline first, then dispatch one worker per issue under
**Parallel Worker Rules**, also for a single issue when delegation is available.
Follow the brief's dialogue, preflight, review, and publication order rather
than starting implementation immediately. Pass the user's request, exact target,
and existing approvals to the worker; a brief alone grants none.

## Workflow

1. Resolve the current repo and its host from local git context and parse every `#<issue>` in the prompt. Stop before fetching if the requested target conflicts with that context.
2. Fetch each issue once from the repository resolved in step 1, with the GitHub plugin or `gh issue view <number> --repo <host>/<owner>/<repo> --json number,title,body,state,url,updatedAt`. Hand off the URL, update time, dependencies and touched areas so later phases need not fetch an unchanged body again.
   - Collect dependencies from `Blocked by #<n>` lines in each body and from `gh api --hostname <host> --paginate repos/<owner>/<repo>/issues/<number>/dependencies/blocked_by`. If the blocker API fails, use the body lines and report the gap.
   - Separately read children with `gh api --hostname <host> --paginate repos/<owner>/<repo>/issues/<number>/sub_issues`. Hand off each relationship's kind, repository, number and state. Keep successful reads if another source fails.
   - Collect each issue's `Touched Areas` section when present. When it is absent, infer likely areas from the body and repository, and label them as inferred.
   - Resolve each text blocker's current state with `gh issue view <n> --repo <host>/<owner>/<repo> --json number,state` unless already known from this read.
   - Even for one issue, check active work with `git worktree list --porcelain` and fresh PR data.
   - List open PRs with `gh pr list --repo <host>/<owner>/<repo> --state open --limit 100 --json number,title,headRefName,body,url,closingIssuesReferences`.
     Check implementation claims and linked issues against the resolved repository.
     If the limit is reached, increase it until coverage is complete or report the gap.
   - For potential overlaps, compare `gh pr view <number> --repo <host>/<owner>/<repo> --json files,changedFiles` and flag incomplete file lists.
3. Summarize each issue in 1-2 lines and classify it:
   - directly actionable implementation work
   - parent/tracking issue
   - blocked or dependent on another issue/PR, including any issue with an open blocking issue
   - ambiguous and needing user clarification

   Apply [Readiness](../triage-common/references/readiness.md) to each issue.
   Use the intended base for local comparisons. For multiple issues assess
   the group as well. Report active work, unresolved checks and reuse candidates.
   Stop before step 4 if any is not directly actionable or the check
   is unavailable, even for one issue. Report the reasons and any safe subset.

4. For each directly actionable issue, choose a branch name:
   - format: `type/<id>-<slug>`
   - use a conventional-commit-style branch prefix such as `fix`, `feat`, or `chore`
   - use `fix` for bug fixes, `feat` for new user-facing behavior, and `chore` for maintenance or internal cleanup
   - Derive `<slug>` from the issue title using only lowercase ASCII letters, digits, and hyphens (`[a-z0-9-]`); drop or replace every other character. If no characters remain, write a short English slug from the issue content in the same character set.
   - A **safe branch name** passes `node <script> -- '<name>'` with exit 0, where `<script>` is [`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs) resolved from this skill's directory. Write a name into this or any command only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running the check. Use a branch name supplied by the user or reused from an existing worktree as-is only when it is a safe branch name; otherwise, including when the check cannot run, stop and report it before running any command with it.
5. If exactly one issue was provided:
   - Prepare the issue workspace using **Worktree Preparation** below.
   - Continue implementation in that worktree, or in its worker when a delivery brief dispatches one.
   - Report the issue summary, branch name, worktree path, baseline check result, and next implementation step.
6. If multiple issues were provided:
   - Require a verified, conflict-free Readiness result for the entire requested
     set before creating any worktree. On conflict or uncertainty, stop, report
     overlapping areas or missing comparisons and recommend a sequential order
     or a smaller verified group.
   - For every safe issue, follow **Worktree Preparation** separately, keeping one branch/worktree per issue.
   - Dispatch one worker per issue/worktree. Each worker owns only its assigned worktree and issue scope.
   - Continue coordinating the workers in parallel, then review and integrate their results when they finish.
   - Report the parallelization decision, each issue summary, branch name, worktree path, baseline check result, worker assignment, and expected next checkpoint.

## Worktree Preparation

For each eligible target, follow [Worktree preparation](../delivery-common/references/worktree-preparation.md)
through the upstream check, including on reuse. Stop before any worktree or
branch change if the procedure is unavailable. Apply this skill's safe branch
name check from step 4 and its approval limits. For both new and reused
worktrees, if the user has not specified a base, only a documented repository
convention qualifies in step 2 of the shared procedure.

1. Read the instructions in the selected worktree and run its documented setup. If commands are unclear, use `repo-execution-context`. Do not infer an install command solely from a manifest filename. Restore dependencies only as permitted by repository rules, using existing manifests and lockfiles without modifying them.
2. Run the smallest relevant documented baseline check before editing. Report the command and result, including unavailable checks, without claiming an unverified pass. If the baseline fails, stop without repair, implementation or worker dispatch. Include the worktree path, branch, and base commit in the handoff.

## Parallel Worker Rules

Give each worker a focused prompt with:

- the GitHub issue number, title, URL, and concise summary
- the assigned branch name and worktree path
- the issue's touched areas, marked as declared or inferred, and the touched areas assigned to sibling workers
- the repository guardrails from this skill and local project instructions
- clear ownership: work only inside the assigned worktree and only on the assigned issue
- a stop rule: before editing outside its touched areas, especially in a sibling worker's areas or shared resources, pause and report the needed change instead of making it
- a reminder that other workers may be active in sibling worktrees, so do not revert or edit outside the assigned scope
- a decision rule: choose defaults only for implementation tactics; return contract, boundary, compatibility, and security decisions to the coordinator as questions with options and a recommendation, even when they look low-risk, and continue only work that does not depend on them; never ask the user directly
- a check rule: run checks under [Foreground Checks](../delivery-common/SKILL.md#foreground-checks)
- the expected return format: status, files changed, files changed outside its touched areas, tests run, open questions, every default chosen, blockers, and any follow-up needed. When the caller assigns report paths, write the full report, the delimiter line, and the [Worker summary](../delivery-common/references/report-handoff.md#worker-summary) in that file under [Report file](../delivery-common/references/report-handoff.md#report-file). Return only the report path and its completion.

Do not use one worker for all requested issues. Do not let multiple workers edit
the same worktree. If a worker reports that its issue depends on another active
issue, pause that worker and report the dependency instead of forcing progress.
If a worker needs to edit outside its touched areas, decide whether the change
conflicts with a sibling worker before letting it continue; when it does,
sequence the work or report the conflict to the user.

## Guardrails

- Do not assume cross-repository work. This skill is current-repo only.
- If the prompt does not include at least one issue number, stop and ask for one.
- Commit and push only as the applicable approval rules allow.
- Dependency changes and manifest or lockfile edits require explicit approval; restoration from existing manifests and lockfiles follows repository rules.
- If setup, tests, or worktree creation fails, stop and report the failure before proceeding with additional worktrees or workers.
- Do not combine multiple requested issues into one branch just because the user listed them together.
- Do not dispatch parallel workers for issues with known ordering dependencies, shared migrations, shared schema decisions, overlapping touched areas, or likely edits to the same files.
- Do not close, label, assign, or comment on issues unless the user explicitly asks.
