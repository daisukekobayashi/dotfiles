---
name: github-issue-triage
description: Use only when the user explicitly invokes $github-issue-triage or names github-issue-triage. Triage open GitHub issues in the current repository, recommend the next issue to handle, and identify safe parallel work candidates without starting implementation.
---

# GitHub Issue Triage

## Scope

Use this skill to answer questions like:

- Which open GitHub issue should we handle next?
- Which issues can be worked on in parallel?
- Which issues are blocked, parent trackers, or future-scope work?

This skill is for current-repository triage only. It recommends work; it does
not start implementation.

Ranking follows a lens given as `lens=<name>`, `deliver` by default. Choose it
under [Triage Lenses](../triage-common/references/lenses.md#choose-the-lens)
before step 1.

## Workflow

1. Resolve the current repository from local git context.
   - Confirm the branch and dirty state with `git status --short --branch`.
   - List all worktrees with `git worktree list --porcelain`. Use branch or path hints to check possible matches against the default branch. Report unmapped worktrees.
   - Resolve the GitHub repository with `gh repo view --json nameWithOwner,url,defaultBranchRef`, and pass `--repo <host>/<owner>/<repo>` to every later `gh issue` and `gh pr` call.
2. Fetch the overview data.
   - List open issues with `gh issue list --state open --limit 100 --json number,title,labels,milestone,assignees,updatedAt,createdAt,url`.
   - List open PRs with `gh pr list --state open --limit 100 --json number,title,headRefName,body,url,closingIssuesReferences`.
     Check implementation claims and linked issues against the resolved repository.
     If the limit is reached, increase it until coverage is complete or report the gap.
   - Read each open issue's native blockers with `gh api --hostname <host> --paginate repos/<owner>/<repo>/issues/<number>/dependencies/blocked_by --jq '.[] | {repository: (.repository_url | sub("^.*/repos/"; "")), number, state}'` and its children with `gh api --hostname <host> --paginate repos/<owner>/<repo>/issues/<number>/sub_issues --jq '.[] | {repository: (.repository_url | sub("^.*/repos/"; "")), number, state}'`.
   - Use each related issue's own repository, number and state. Keep external issues separate from local issues with the same number.
   - If the blocker API fails, use `Blocked by #<n>` lines from detail reads. Report missing sources and keep successful reads, including children.
3. Read local repository guidance before ranking.
   - Check project instructions such as `AGENTS.md`.
   - Check product or roadmap docs if present, commonly `README.md`, `docs/*.md`, `WORKFLOW.md`, or milestone docs.
   - Use this context to filter out work that violates product scope or repository rules.
4. Read details under [Detail Reads](../triage-common/references/detail-reads.md).
   - Read a band issue with `gh issue view <number> --json number,state,body,comments --jq '{number, state, body, comments: [.comments[] | {author: .author.login, createdAt, body}]}'`.
   - Collect each band issue's dependencies from `Blocked by #<n>` lines in its body, alongside its native blockers.
   - Collect each band issue's `Touched Areas` section when present.
   - Check each text blocker's current state. If the overview lacks it,
     request just the state and number and report any missing result.
   - For open PRs that may overlap with band issues, list changed files with `gh pr view <number> --json files,changedFiles` and flag incomplete file lists.
5. Classify each open issue.
   - Apply [Readiness](../triage-common/references/readiness.md) to each
     issue using the available evidence before ranking.
   - Parent tracker or milestone issue.
   - Directly actionable implementation issue.
   - Blocked by another issue or PR. Treat an issue as blocked while any of its blocking issues is still open, whether the dependency came from a `Blocked by #<n>` line or a native relationship.
   - If body lines and native relationships disagree, use their union and note the disagreement.
   - Future-scope or out-of-scope work.
   - Duplicate or already represented by an open PR.
   - Already in progress in another local worktree.
6. Rank actionable issues under the lens, following [Rank](../triage-common/references/lenses.md#rank).
   - Read milestones and labels as core feature sources, alongside the docs from step 3.
   - Read severity from severity-like labels (for example `severity:high`, `critical`) and priority from priority-like labels (for example `P1`, `priority:high`); read regressions and release blockers from labels, milestones, and the body.
7. Identify parallel work candidates.
   - Assess the group under Readiness with the default branch as base for
     worktree comparisons.
   - Apply [Parallel Work](../triage-common/references/parallel-work.md)
     using the issue classifications, touched areas, open PRs and worktrees.
8. Recommend the next step without starting work.
   - Give one best next issue if any is actionable. Otherwise report why none is ready.
   - If useful, suggest the follow-up command, for example `$github-issue-start #23`.

## Output Format

Use this structure:

```markdown
**Current State**
- Lens: <lens>
- Basis: <the lens's report basis>
- Open issues: <count>
- Open PRs: <count and coverage gaps>
- Exclusions: <trackers, blockers, active work, unresolved items and missing sources>
- Active worktrees: <count, mapped issues>
- Local branch/state: <short note>
- Detail reads: <issues read in full>; list only: <issues placed from list data, or "none">

**Recommended Order**
| Rank | Issue | Recommendation | Reason |
|---|---|---|---|
| 1 | #<n> <title> | Do next | <why> |

**Parallel Work**
- Current wave: <all current-wave issue numbers, or "none">
- Parallel groups: <verified groups, or "No safe parallel split right now">
- Unverified for parallel work: <current-wave issue numbers with unchecked touched areas, or "none">
- Overlaps: <touched-area overlaps between issues or with open PRs or worktrees, or "none">
- Next wave after #<n> closes: #<c>, #<d>

**Next Step**
- Start with `$github-issue-start #<n>` if the user wants to implement the top recommendation.
```

Keep the report concise, but include enough reasoning that the recommendation
is auditable.

## Guardrails

- Do not create worktrees, branches, commits, pull requests, or issue comments.
- Do not edit repository files.
- Do not close, label, assign, or otherwise mutate GitHub issues.
- Do not assume cross-repository work.
- Do not force unrelated issues into a parallel plan just because multiple issues are open.
- If GitHub authentication or network access blocks issue reads, report the blocker and stop.
- If product intent or the lens basis is unclear after reading local docs and issue bodies, ask a focused question before ranking.
