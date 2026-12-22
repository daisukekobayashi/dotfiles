---
name: task-spec-review
description: Use only when the user explicitly names task-spec-review. Review the specification and readiness of one GitHub issue or Azure DevOps Work Item in the current repository. Read only.
disable-model-invocation: true
---

# Task Specification Review

Only the user's explicit request for `task-spec-review` authorizes this
review. A free request, delegation or an unavailable named call cannot
invoke it. Never redirect or continue a retired call. Preserve the original
request, target and limits on delegation. Never transfer authority.

Review one specification. Never rank the backlog, review a PR diff, start
implementation, post a comment or change local or remote state. Do not edit
files, install dependencies, sign in, fetch branches or create worktrees.

## Resolve one target

1. Check `git status --short --branch`. Use the request and local git
   remotes to identify one service and repository. Never infer the item
   from the branch or the service from a number or installed packages.
   Stop and ask on a missing or ambiguous target. Stop on conflicting
   evidence, an unsupported service or a missing provider.
2. Use only the matching package and guide in the same installed catalog:
   - GitHub uses `github-common` → `references/review.md`.
   - Azure DevOps uses `azure-devops-common` → `references/review.md`.

   Check the profile or bundle record when present. Start from the catalog,
   never the source directory behind a link. Stop if excluded, missing,
   stale, from another installation or of uncertain ownership. Never
   search other roots, invoke another skill or switch providers.
3. Follow that guide's Target checks before remote reads. Use existing
   access only. Stop and report any identity conflict, access failure
   or unavailable target. On interruption report completed reads and
   gaps. On resume recheck the original invocation, target and scope.
   Refresh dependencies, children, their states, PRs and local work even
   when the item revision is unchanged.

## Assess the specification and whether it can start

1. Collect the guide's Evidence. Read applicable repository guidance and
   inspect likely implementation areas with `rg` and `rg --files`. Check
   existing behavior, architecture, dependencies and required decisions.
   Inspect `git worktree list --porcelain` and compare active work against
   the default branch, including committed and local changes. For large
   items map risks first and inspect the highest risks first.
2. Judge scope, acceptance criteria, dependencies and design or policy
   gaps. Separately apply [Readiness](../triage-common/references/readiness.md)
   to this one item. Keep confirmed exclusions and report missing evidence.
   Do not invent requirements.
3. Recommend revision for unclear requirements or splitting for distinct
   outcomes. For a sound specification, give Ready to implement only if
   actionable now. Otherwise give Hold.

## Output

Respond concisely in the user's language. Cite the item, related evidence
and local files. Include the guide's reporting details.

```markdown
**Verdict**
- Ready to implement | Needs revision before implementation | Split before implementation | Hold
- Specification: <quality and reason>
- Start now: <classification, reasons and missing evidence>

**Critical Gaps**
- <missing acceptance criteria, ambiguity, dependency, or "None found">

**Scope & Dependencies**
- <related items and PRs, blockers, sequencing, duplicates, or "No blockers found">

**Codebase Fit**
- <existing implementation, affected areas, feasibility and risks>

**Suggested Revision**
- <specific changes to the specification>

**Implementation Notes**
- <guidance without starting work>

**Open Questions**
- <questions for the owner or user, or "None">

**Reviewed Scope**
- <for large or partial reviews, what was and was not inspected>
```
