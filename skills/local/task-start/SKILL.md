---
name: task-start
description: Start implementation for one or more GitHub issues or Azure DevOps Work Items in the current repository. For readiness or test advice, workspace preparation or baseline checks alone, stop at the requested result. On resume recheck local remotes before any service read.
---

# Task Start

Direct Start includes implementation unless the user sets an earlier stop.
Workspace only ends before setup. Baseline only ends before edits or
worker dispatch. Follow the latest scope, including when it narrows.

When `github-issue-delivery` or `azure-devops-work-item-delivery` supplies
an implementation brief, prepare the workspace and baseline first, then
dispatch one worker per item under **Parallel Worker Rules**, also for a
single item when delegation is available. The delivery caller coordinates
these workers without launching a second set. Follow the brief's dialogue,
preflight, review and publication order. Pass the user's request, exact
target and existing approvals to each worker. Selection, a new name or a
brief alone grants none. Never redirect or continue an unavailable or
retired named call.

## Workflow

**All advice requires full readiness.** A test command alone is insufficient.
Check the target and item, dependencies and children with their states,
active PRs and worktrees. Only for requested test advice, also check
repository test guidance and include the applicable test command.
Attempt every required read. Report evidence as missing only if the read
fails or is prohibited. Always return the item ID, observed GitHub
`updatedAt` or Azure revision, readiness verdict and reasons, and any gaps.

- After interruption, start at step 1 and refresh all this evidence before
  answering, even when resuming for test advice only.
- If a message only narrows the same uninterrupted task, keep valid
  observations. When all required evidence is already current, return
  the advice immediately. Do not propose or perform any further operations,
  including local checks. Otherwise complete the missing checks within
  the new scope and keep any still-valid advice.

1. **Verify the local target.** On every new or resumed request,
   including after interruption, and whenever the target changes,
   evidence is stale or fresh readiness is requested, read the current checkout's git remotes
   again **before any provider operation**. Wait for the local result.
   Never batch a service read with this check. A prior context receipt,
   the original checkout path or a pending read cannot establish the
   current target. Recheck the request, scope and IDs. Match one service
   and repository using the request and local context. Never guess from a
   number, branch or installed packages. Stop and ask on a missing or
   ambiguous target. Stop on a conflict or unsupported service.

   Use only the selected package and guide in the same installed catalog:
   - GitHub uses `github-common` → `references/start.md`.
   - Azure DevOps uses `azure-devops-common` → `references/start.md`.

   Check the profile or bundle record when present. Start from this
   catalog, never the source behind a link. Stop if excluded, missing,
   stale, from another installation or of uncertain ownership. Never
   search other roots or switch services to continue. Complete the
   guide's Target checks before fetching.

2. Collect the guide's Evidence for every requested item. Even for one
   item, check `git worktree list --porcelain` and fresh PR data. After
   step 1, refresh the item, dependencies, children, their states and
   active work even at the same revision. A pending attempt is not a
   received result. Retain successful reads and report
   missing sources and partial preparation results.

3. Apply [Readiness](../triage-common/references/readiness.md) to each
   item and for multiple items to the group. Use the intended base for local comparisons.
   Summarize each in 1-2 lines and classify actionable work, trackers,
   blocked or dependent items and ambiguous or unresolved requests.
   Report active work, outstanding checks and reuse candidates.
   For readiness or advice only, return the advice defined above, even
   when blocked. Do not invoke triage or prepare a workspace.
   Stop before step 4 if any item is not directly actionable or the check
   is unavailable, even for one item. Report reasons and any safe subset.

4. For each directly actionable item, choose a branch name:
   - format: `type/<id>-<slug>`
   - use a conventional-commit-style branch prefix such as `fix`, `feat`, or `chore`
   - use `fix` for bug fixes, `feat` for new user-facing behavior, and `chore` for maintenance or internal cleanup
   - Derive `<slug>` from the item title using only lowercase ASCII letters, digits, and hyphens (`[a-z0-9-]`); drop or replace every other character. If no characters remain, write a short English slug from the item content in the same character set.
   - A **safe branch name** passes `node <script> -- '<name>'` with exit 0, where `<script>` is [`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs) resolved from this skill's directory. Write a name into this or any command only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running the check. Use a branch name supplied by the user or reused from an existing worktree as-is only when it is a safe branch name; otherwise, including when the check cannot run, stop and report it before running any command with it.
5. For a single item, follow **Worktree Preparation** through the requested
   result. If the request includes implementation and the baseline passes,
   implement in that worktree or follow the delivery brief's worker handoff.
6. For multiple items, require a verified, conflict-free Readiness result
   for the entire requested set before creating any worktree. On conflict
   or uncertainty, stop, report overlapping areas or missing comparisons
   and recommend a sequential order or a smaller verified group.
   Follow **Worktree Preparation** for each item through the requested result.
   Continue only for implementation after all baselines pass.
   Dispatch one worker per item and worktree within host capacity.
   Coordinate in parallel, then review and integrate their results.
7. Report the preparation result for each item and any parallelization
   decision. Include assignments and next steps only when implementing.

## Worktree Preparation

For each eligible target, follow [Worktree preparation](../delivery-common/references/worktree-preparation.md)
through the upstream check, including on reuse. Stop before any worktree or
branch change if the procedure is unavailable. Apply this skill's safe branch
name check from step 4 and its approval limits. Apply the selected guide's
additional base requirements, if any. The shared procedure and branch
check are in `base`. Require them when their steps apply.

For workspace only, return the verified preparation result before setup.

1. Read the instructions in the selected worktree and run its documented setup. If commands are unclear, use `repo-execution-context`. Do not infer an install command solely from a manifest filename. Restore dependencies only as permitted by repository rules, using existing manifests and lockfiles without modifying them.
2. Run the smallest relevant documented baseline check before editing. Report
   the command and result without claiming an unverified pass. If the baseline fails
   or is unavailable, stop without repair, implementation or worker dispatch.
   For baseline only, return even on success without edits or worker dispatch.
   Include the worktree path, branch and base commit in the result and any handoff.

## Parallel Worker Rules

Give each worker a focused prompt with:

- the issue or Work Item ID, title, URL, specification and concise summary
- the assigned branch name, worktree path, base, baseline and implementation brief
- the item's touched areas, marked as declared or inferred, and the touched areas assigned to sibling workers
- the repository guardrails from this skill and local project instructions
- clear ownership: work only inside the assigned worktree and only on the assigned item
- a stop rule: before editing outside its touched areas, especially in a sibling worker's areas or shared resources, pause and report the needed change instead of making it
- a reminder that other workers may be active in sibling worktrees, so do not revert or edit outside the assigned scope
- a decision rule: choose defaults only for implementation tactics; return contract, boundary, compatibility, and security decisions to the coordinator as questions with options and a recommendation, even when they look low-risk, and continue only work that does not depend on them; never ask the user directly
- a check rule: run checks under [Foreground Checks](../delivery-common/SKILL.md#foreground-checks)
- the expected return format: status, files changed, files changed outside its touched areas, tests run, open questions, every default chosen, blockers, and any follow-up needed. When the caller assigns report paths, write the full report, the delimiter line, and the [Worker summary](../delivery-common/references/report-handoff.md#worker-summary) in that file under [Report file](../delivery-common/references/report-handoff.md#report-file). Return only the report path and its completion.

Do not use one worker for all requested items. Do not let multiple workers edit
the same worktree. If a worker reports that its item depends on another active
item, pause that worker and report the dependency instead of forcing progress.
If a worker needs to edit outside its touched areas, decide whether the change
conflicts with a sibling worker before letting it continue; when it does,
sequence the work or report the conflict to the user.

## Guardrails

- Do not assume cross-repository or cross-project work. This skill is current-repo only.
- If the prompt does not include at least one item ID, stop and ask for one.
- Commit and push only as the applicable approval rules allow.
- Dependency changes and manifest or lockfile edits require explicit approval; restoration from existing manifests and lockfiles follows repository rules.
- If setup, tests, or worktree creation fails, stop and report the failure before proceeding with additional worktrees or workers.
- Do not combine multiple requested items into one branch just because the user listed them together.
- Do not dispatch parallel workers for items with known ordering dependencies, shared migrations, shared schema decisions, overlapping touched areas, or likely edits to the same files.
- Do not close, update, label, assign, tag, transition or comment on issues or Work Items unless the user explicitly asks. Keep the provider's confirmation requirements.
