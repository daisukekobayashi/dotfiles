---
name: azure-devops-work-item-triage
description: Use only when the user explicitly invokes `$azure-devops-work-item-triage` or names `azure-devops-work-item-triage` to triage Azure DevOps Work Items in the current project.
---

# Azure DevOps Work Item Triage

## Scope

Use this skill to recommend which Azure DevOps Work Item to handle next, which
items are blocked, and which items can be worked on in parallel. This skill is
read-only and does not start implementation.

Read `../azure-devops-common/references/context.md` before querying Azure
DevOps.

Ranking follows a lens given as `lens=<name>`, `deliver` by default. Choose it
under [Triage Lenses](../triage-common/references/lenses.md#choose-the-lens)
before step 1.

## Workflow

1. Resolve the current Azure DevOps organization, project, repository, branch,
   and dirty state.
   - List all worktrees with `git worktree list --porcelain`. Use branch or path
     hints to check possible matches against the default branch. Report unmapped worktrees.
2. Fetch the overview data.
   - Prefer repository or project guidance when it defines the query. Keep any
     CLI output options it specifies, including a `--query` filter, and triage
     the candidates it returns.
   - Otherwise use `az boards query --wiql` for active, relevant Work Items in
     the current project. Use
     `SELECT [System.Id], [System.Title], [System.State], [System.WorkItemType],
     [System.Tags], [System.IterationPath], [Microsoft.VSTS.Common.Severity],
     [Microsoft.VSTS.Common.Priority]`. Filter with
     `[System.TeamProject] = '<project>'` and the resolved project name, never
     `@project`: `az boards query` sends the query without a project context,
     so `@project` matches nothing and returns an empty result without an
     error.
   - The default SELECT list uses 164 URL-encoded characters including comma
     separators, within the extension's 800-character field budget. If a known
     project-defined projection exceeds that budget, report possible omission
     of trailing fields. Treat unavailable fields needed for triage as
     unknown and report the limitation.
   - When guidance leaves CLI output options open for `az boards query`, use
     `--output json` without a `--query` filter. When the original JSON array
     from a successful query is available, count its rows before filtering,
     sorting, or reading relations. At 1,000 or more rows, flag the overview
     as potentially incomplete in **Current State**. The extension checks the
     cap between batches, so it can return more than 1,000 rows.
     If the unfiltered array is unavailable, report that completeness could
     not be checked in **Current State**. In either case, label the ranking,
     blocker assessment, and parallel recommendations as provisional for the
     retrieved candidates. See the [extension source](https://github.com/Azure/azure-devops-cli-extension/blob/3ea8b2f20761f5433edb469c9d55235db37fa7f2/azure-devops/azext_devops/dev/boards/work_item.py#L276-L321).
   - Read each candidate's relations with
     `az boards work-item show --id <id> --expand relations --query "relations[?rel=='System.LinkTypes.Dependency-Reverse' || rel=='System.LinkTypes.Hierarchy-Forward' || rel=='System.LinkTypes.Hierarchy-Reverse' || rel=='ArtifactLink'].{rel: rel, url: url, name: attributes.name}"`,
     which keeps its `Predecessor`, child, and parent links and its artifact
     links, such as linked pull requests. Take each linked Work Item's state
     from the query results, or else from
     `az boards work-item show --id <linked-id> --org <org-url> --expand none --fields System.TeamProject,System.State`.
     Verify the project before interpreting a linked state.
3. List active PRs with `az repos pr list --org <org-url> --project <project> --repository <repo> --status active --top 100 --skip <offset>`.
   Page from zero through the last result. Do not request PR paths until
   both commit IDs match their respective live refs in step 5.
   Never diff branch names or batch the diff with those checks.
   Match PR descriptions and source branches with the Work Item's pull
   request artifact links in this repository.
   Before ruling out a match on a possibly truncated description, read
   the full PR with `az repos pr show --org <org-url> --id <pr-id>`. If
   required evidence is missing, report the match as unresolved.
4. Read local repository guidance such as `AGENTS.md`, `README.md`,
   `docs/*.md`, and roadmap docs when present.
5. Read details under [Detail Reads](../triage-common/references/detail-reads.md).
   - Read a band item with
     `az boards work-item show --id <id> --expand none --fields System.State,System.Description,Microsoft.VSTS.TCM.ReproSteps,Microsoft.VSTS.Common.AcceptanceCriteria,System.CommentCount`,
     which also returns the type-specific text fields a Work Item type may use
     instead of the description. A field the item's type lacks is left out of
     the result. If the read fails with `TF51535: Cannot find field`, the
     process does not define that field; repeat the read without the field it
     names.
   - When `System.CommentCount` is above zero, read its comments with
     `az devops invoke --area wit --resource comments --route-parameters project=<project> workItemId=<id> --api-version 7.1-preview --query "{comments: comments[].{author: createdBy.displayName, createdDate: createdDate, text: text}, next: continuationToken || continuation_token}"`.
     The token comes from the response body or, through `invoke`, from its
     header. While `next` is set, repeat with
     `--query-parameters continuationToken=<token>`. `invoke` accepts only
     `<major>.<minor>` with an optional `-preview`, never a resource version
     such as `-preview.4`. If the comments request fails, report that item's
     comments as unread and keep it in the band.
   - Collect dependencies from `Predecessor` relations and from
     `Blocked by #<id>` lines in the description. Resolve missing blocker
     states as in step 2.
   - Collect each band item's `Touched Areas` section when present.
   - Once the band is complete, for each PR that may overlap with band items,
     read its current source and target with `az repos ref list`. Match each
     exact ref name in its own authorized repository, including for forks.
     Never substitute a same-named branch or the last merge calculation.
     For these local reads set `GIT_NO_LAZY_FETCH=1` and `GIT_NO_REPLACE_OBJECTS=1`.
     Match each to a local or remote-tracking ref in `git show-ref` without
     putting branch names in commands. Only if both full commit IDs match
     their respective live `objectId` values and the
     [local history check](../triage-common/references/readiness.md#local-history)
     passes (non-shallow and no grafts), run
     `git diff --name-only --no-renames -z <target-id>...<source-id> --`
     with those IDs and read NUL-delimited paths.
     For missing, ambiguous or stale refs or IDs, or a failed
     or incomplete diff, report the comparison as unverified for parallel
     work only. Do not fetch or check out branches for this comparison.
6. Classify Work Items:
   - Apply [Readiness](../triage-common/references/readiness.md) to each
     Work Item using the available evidence before ranking.
   - parent/tracking item
   - directly actionable implementation item
   - blocked by another Work Item or PR. Treat an item as blocked while any
     blocker is not in a completed state under the project's process. If the
     state meaning is unclear, say so instead of guessing.
   - If relations and `Blocked by` lines disagree, use their union and note
     the disagreement.
   - future-scope or out-of-scope work
   - duplicate or already represented by an open PR
   - already in progress in another local worktree
7. Rank actionable Work Items under the lens, following
   [Rank](../triage-common/references/lenses.md#rank).
   - Read tags, iteration paths, and parent Epics or Features as core feature
     sources, alongside the docs from step 4.
   - Read severity from `Microsoft.VSTS.Common.Severity`, then priority from
     `Microsoft.VSTS.Common.Priority`; read regressions and release blockers
     from tags, iteration paths, and the description.
8. Identify safe parallel candidates.
   - Assess the group under Readiness with the default branch as base for
     worktree comparisons.
   - Apply [Parallel Work](../triage-common/references/parallel-work.md)
     using the Work Item classifications, touched areas, open PRs and worktrees.
     Explain unverified items on the current wave line.

## Output Format

```markdown
**Current State**
- Lens: <lens>
- Basis: <the lens's report basis>
- Candidate Work Items: <count with a completeness warning when applicable>
- Open PRs: <count and coverage gaps>
- Exclusions: <trackers, blockers, active work, unresolved items and missing sources>
- Active worktrees: <count, mapped Work Items>
- Local branch/state: <short note>
- Detail reads: <Work Items read in full>; list only: <Work Items placed from list data, or "none">

**Recommended Order**
| Rank | Work Item | Recommendation | Reason |
|---|---|---|---|
| 1 | #<id> <title> | Do next | <why> |

**Parallel Work**
- Current wave: #<a>, #<b> (<parallel groups, or why they must not run together>)
- Overlaps: <touched-area overlaps between items or with open PRs or worktrees, or "none">
- Next wave after #<n> completes: #<c>, #<d>
- Or: "No safe parallel split right now"

**Next Step**
- Start with `$azure-devops-work-item-start <id>` if the user wants to implement the top recommendation.
```

## Guardrails

- Do not create worktrees, branches, commits, pull requests, or Work Item comments.
- Do not edit files.
- Do not mutate Work Items.
- If Azure DevOps auth or network access blocks reads, report the blocker and stop.
- If product intent or the lens basis is unclear after reading local docs and
  Work Item descriptions, ask a focused question before ranking.
