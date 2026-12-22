---
name: task-delivery
description: Use only when the user explicitly requests full delivery of named GitHub issues or Azure DevOps Work Items. Coordinate worktrees, shared understanding, design preflight with docs, implementation, local reviews, PR publication, GitHub-only Codex review decisions, approved merge and confirmed cleanup. Resume unfinished deliveries without repeating operations.
---

# Task Delivery

Examples and discussion are not work orders. For a narrower request, stay
within that scope. Stop and explain an unavailable named skill. Never redirect
it or continue as an ordinary request without new instructions.

```text
Claude Code: /task-delivery GitHub issues 12 and 36
Codex:       $task-delivery Azure DevOps Work Item 123
```

## Scope and Authorization

Require at least one actual task in the current repository. Before any
service access on entry, resume or changed context, read local Git remotes
and wait for the result. Match the request and local evidence to one service
and repository. Never infer either from an ID, branch or installed package.
For Azure read the selected package's `references/context.md` before
resolving the target. Follow only that service's guide in this installation:

- GitHub issues use `github-common` → `references/task-delivery.md`
  (normally `base,github`).
- Azure Boards with Azure Repos Git on Azure DevOps Services uses
  `azure-devops-common` → `references/task-delivery.md`
  (normally `base,azure-devops`). Report Azure Boards with GitHub
  repositories and Azure DevOps Server as unsupported.

Check profile or bundle records when present. Stop on an excluded, missing,
stale or uncertain package or guide. Ask about ambiguous targets. Never
borrow another catalog or switch services. Bind the service, repository
and issue or Work Item per target. Add the worktree, branch, PR, source
and target refs and revision as known. Carry this context and the user's
request through every handoff. Recheck the current scope, identity,
evidence and approvals before action. Stop on drift and reconcile partial
results before replanning. Never transfer approval between targets.

Read each component skill that this workflow runs itself when its phase starts; after
context compaction, reread only the section of the current step. Delegate each
component-skill call after implementation under
[Phase Delegation](../delivery-common/references/phase-delegation.md) instead
of reading that skill. Read delivery-common's references by its
[Phase sections](../delivery-common/SKILL.md#phase-sections). Call the
component skills under
[Delegated Authorization](../delivery-common/SKILL.md#delegated-authorization);
the exact target is the issue or Work Item, branch, and worktree.
An explicit user request for this full workflow selects its delegated
shared understanding, preflight, local review and publication phases,
and the PR-cycle phase only on GitHub when due. Automatic discovery or
a reference to this file does not select those phases. A plan, guide
or prior result grants no authority. Honor the publisher's approval
model and governing instructions for scoped checkpoint commits, normal
pushes and PR creation.
If authorization is missing, prepare the concrete result and request only the
approval needed for the next operation.

This workflow requires explicit confirmation for the specific PR merge
and for the exact local cleanup resources, combined only where Delivery
Completion's Merge confirmation allows. Preserve all applicable dependency,
history-rewrite, remote-write, and user-change protections.

## Prepare and Coordinate

1. Resolve the requested IDs, repository instructions, dirty state and
   matching worktrees/PRs under the selected guide. Check component
   skills and identify available local reviewers, including
   `change-security-review`. The `base` profile supplies the preflight
   and review skills. Apply
   [Missing Prerequisites](../delivery-common/SKILL.md#missing-prerequisites)
   when an affected target's phase requires an unavailable skill.
2. Use `task-start` with the per-target workflow below as its
   implementation brief, under
   [Worker Dialogue](../delivery-common/references/worker-dialogue.md)'s Assign
   the worker.
3. Keep a progress record per target under
   [Delivery Completion](../delivery-common/references/completion.md)
   with the selected guide's task key, evidence and read limits.

On resume, follow Delivery Completion's Resume with current provider state.
Use it to select the earliest incomplete phase. Stop and report the recorded branch
unless it is a **safe branch name** before running
any command with it: run `node <script> -- '<branch>'`, where `<script>` is
[`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs)
resolved from this skill's directory, and continue only on exit 0. Write a name
into this or any command only when it uses solely ASCII letters, digits, `/`,
`.`, `_`, and `-`; any other name is not safe, without running the check.
Follow the guide's resume checks. Preserve successful writebacks.
For an already merged PR go directly to merged-record and completion checks.
Never resume an interrupted delegated cleanup. Return blocked to the coordinator.

## Per-Target Workflow

Follow the [Delivery workflow](../delivery-common/SKILL.md#delivery-workflow)
for each target, including on resume. Apply the selected guide's steps
at the corresponding points. Stop if the shared workflow is unavailable.

### 1–2. Preflight through local reviews

Use `design-preflight-with-docs` for step 1. For step 2, follow
[Local Review](../delivery-common/references/local-review.md) with the
reviewers selected by [Risk Tier](../delivery-common/references/risk-tier.md#tier-procedure).

### 3. Publish the PR

Apply the guide's verification and screenshot rules at the specified times.
Delegate initial publication to a fresh agent running `pr-publish` for
the exact branch and worktree under Phase Delegation. Honor its stop-on-failure
behavior. Reuse verified publication on resume. Independently read the PR's
remote source head before checking the publish report. Match that head to
verified local coverage under
[After publication](../delivery-common/references/completion.md#after-publication).
Follow the guide's advancement checks. Only GitHub can run the hosted cycle.
Recheck [focused follow-ups](../delivery-common/references/local-review.md#focused-follow-up)
when relying on a chain of reviews.

### 4. Confirm and perform the merge

Check and present the merge under Delivery Completion's Merge confirmation
with the selected guide's evidence. When it combines the confirmations,
have a fresh agent use `worktree-cleanup`'s caller preview for the cleanup
targets under Phase Delegation. Prepare [Review decisions](../delivery-common/references/review-decisions.md)
and follow the guide for approval, posting, verification and merge.
Apply [Already merged](../delivery-common/references/review-decisions.md#already-merged)
before cleanup, including when someone else merged the PR.

### 5. Confirm cleanup and verify completion

Verify actual merge and the guide's merged record before cleanup.
Delegate `worktree-cleanup` for this target's branch and worktree to a
fresh agent under Phase Delegation. Pass the verified merge evidence. Let it
inspect runtime resources, return the exact targets including any remote branch
it proposes for the coordinator to confirm with the user, and perform its
safety checks. Pass a combined confirmation only as Delivery
Completion's Merge confirmation allows; otherwise a merge confirmation alone
does not approve cleanup. Preserve a dirty, busy, or otherwise unsafe
worktree and report the blocker.

Verify that confirmed local targets are gone and check task closure under
the selected guide. Unfinished cleanup or closure remains an open item.

## Bounds and Handoffs

Apply Delivery Completion's Bounds and the selected guide's limits.
Report each target, mark it `Complete`, and list follow-up candidates under
Delivery Completion. The create skill is `task-create`.
