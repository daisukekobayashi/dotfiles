---
name: github-issue-triage
description: Use only when the user explicitly invokes $github-issue-triage or names github-issue-triage. Triage open GitHub issues in the current repository, recommend the next issue to handle, and identify safe parallel work candidates without starting implementation.
---

# GitHub Issue Triage

Recommend work in the current repository only. Follow the shared
[Recommendation](../triage-common/references/recommendation.md) from
the beginning, including its read-only limits, before any operation.
Use the GitHub evidence below at the indicated steps.

## Target

Resolve the host, owner and repository from local git remotes and the
request. Keep the named remote or one unambiguous match. Never assume
cross-repository work. For the shared notification use GitHub and
`<host>/<owner>/<repo>`. Only after that notification, verify the
repository and default branch with
`gh repo view https://<host>/<owner>/<repo> --json nameWithOwner,url,defaultBranchRef`.
Require the returned host and owner/repository to match. Use this target
in every issue and PR call, including follow-up state reads.

## Overview

- List open issues with `gh issue list --state open --limit 100 --json number,title,labels,milestone,assignees,updatedAt,createdAt,url --repo <host>/<owner>/<repo>`.
- List open PRs with `gh pr list --state open --limit 100 --json number,title,headRefName,body,url,closingIssuesReferences --repo <host>/<owner>/<repo>`.
  For both lists, increase a reached limit until complete or report the gap.
  Check implementation claims and linked issues against the resolved repository.
- Read each open issue's native blockers with `gh api --hostname <host> --paginate repos/<owner>/<repo>/issues/<number>/dependencies/blocked_by --jq '.[] | {repository: (.repository_url | sub("^.*/repos/"; "")), number, state}'` and its children with `gh api --hostname <host> --paginate repos/<owner>/<repo>/issues/<number>/sub_issues --jq '.[] | {repository: (.repository_url | sub("^.*/repos/"; "")), number, state}'`.
- Use each related issue's own repository, number and state. Keep external issues separate from local issues with the same number.
- If the blocker API fails, use `Blocked by #<n>` lines from detail reads. Report missing sources and keep successful reads, including children.

## Details

- Read a band issue with `gh issue view <number> --json number,state,body,comments --jq '{number, state, body, comments: [.comments[] | {author: .author.login, createdAt, body}]}' --repo <host>/<owner>/<repo>`.
- Collect each band issue's dependencies from `Blocked by #<n>` lines in its body, alongside its native blockers.
- Collect each band issue's `Touched Areas` section when present.
- Check each text blocker's current state. If the overview lacks it,
  request just the state and number within the resolved repository and
  report any missing result. Never use a local lookup for an external ID.
- For open PRs that may overlap with band issues, list changed files with `gh pr view <number> --json files,changedFiles --repo <host>/<owner>/<repo>` and flag incomplete file lists.
- An open blocker from either source blocks the issue.

## Signals

- Read milestones and labels as core feature sources, alongside the local guidance.
- Read severity from severity-like labels (for example `severity:high`, `critical`) and priority from priority-like labels (for example `P1`, `priority:high`); read regressions and release blockers from labels, milestones, and the body.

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
