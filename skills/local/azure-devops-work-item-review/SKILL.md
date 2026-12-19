---
name: azure-devops-work-item-review
description: Use only when the user explicitly invokes `$azure-devops-work-item-review` or names `azure-devops-work-item-review` to review an Azure DevOps Work Item before implementation.
---

# Azure DevOps Work Item Review

## Scope

Use this skill to review whether an Azure DevOps Work Item is ready for
implementation in the current local repository. This skill is read-only.

Read `../azure-devops-common/references/context.md` before resolving the Azure
DevOps target.

## Target Resolution

- Require a Work Item ID, an Azure DevOps Work Item URL, or an unambiguous user
  reference.
- If no Work Item is provided, stop and ask for the ID or URL.
- If the URL points to another organization or project, stop and explain that
  this skill is current-repository only.

## Workflow

1. Resolve repository context with `git status --short --branch`, git remotes,
   and `az devops configure --list`.
2. Fetch the Work Item with `az boards work-item show --id <id> --org <org-url> --expand all`.
   Verify its project and retain its revision.
3. Inspect one-hop related Work Items and pull requests in this project only.
   Include `Predecessor` relations, `Blocked by #<id>` lines in the description
   and `System.LinkTypes.Hierarchy-Forward` children. Read linked states with
   `az boards work-item show --id <linked-id> --org <org-url> --expand none --fields System.TeamProject,System.State`.
   Verify the project before interpreting states. Report missing sources.
4. Check for duplicate or already-active work.
   - Query active Work Items with relevant title terms when useful.
   - List active PRs with `az repos pr list --org <org-url> --project <project> --repository <repo> --status active --top 100 --skip <offset>`.
     Page from zero through the last result. Match PR descriptions and source
     branches with the Work Item's pull request artifact links in this repository.
     Before ruling out a match on a possibly truncated description, read
     the full PR with `az repos pr show --org <org-url> --id <pr-id>`. If
     required evidence is missing, report the match as unresolved.
   - Inspect `git worktree list --porcelain` using the default branch as comparison base.
5. Read local repository guidance and likely implementation areas with `rg` and
   `rg --files`.
6. Assess whether acceptance criteria are verifiable and scope, policy
   decisions and dependencies are clear. Recommend revision or splitting
   for gaps. Separately apply [Readiness](../triage-common/references/readiness.md)
   to this Work Item. Give "Ready to implement" only for a sound specification
   and an actionable Work Item. Hold a well-specified item that cannot start.

## Output Format

Respond in the user's language:

```markdown
**Verdict**
- Ready to implement | Needs revision before implementation | Split before implementation | Hold
- Specification: <quality and reason>
- Start now: <classification, reasons and missing evidence>

**Critical Gaps**
- <missing acceptance criteria, ambiguity, dependency, or "None found">

**Scope & Dependencies**
- <related Work Items/PRs, blockers, sequencing, duplicates, or "No blockers found">

**Codebase Fit**
- <affected areas, feasibility, risks>

**Suggested Revision**
- <specific Work Item body changes>

**Implementation Notes**
- <guidance for the eventual implementer without starting implementation>

**Open Questions**
- <questions for the owner/user, or "None">
```

## Guardrails

- Do not create, update, assign, tag, close, comment on, or transition Work Items.
- Do not create branches, worktrees, commits, or PRs.
- Do not install dependencies or edit manifests or lockfiles.
- Do not assume cross-project context.
