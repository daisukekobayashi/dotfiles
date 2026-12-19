---
name: azure-devops-work-item-start
description: Start implementation from one or more Azure DevOps Work Item IDs in the current repository. For readiness or test advice, workspace preparation or baseline checks alone, use only the steps through the requested result.
---

# Azure DevOps Work Item Start

## Scope

Direct Start includes implementation unless the user sets an earlier stop.
Use one isolated branch and worktree per eligible Work Item when preparing or
starting work. Run Work Items in parallel only after verifying independence.

Read `../azure-devops-common/references/context.md` before fetching Work Items.

When `azure-devops-work-item-delivery` supplies an implementation brief, prepare
the workspace and baseline first, then dispatch one worker per item as in
Workflow step 6, also for a single item when delegation is available. Follow the
brief's dialogue/preflight/review/publication order rather than starting
implementation immediately. Pass the user's request,
exact target, and existing approvals to the worker; a brief alone grants none.

## Workflow

1. Resolve the current Azure DevOps organization, project, repository, and parse
   every Work Item ID in the prompt. Stop before fetching if the requested
   target conflicts with that context.
2. Fetch each Work Item once from the organization resolved in step 1 with
   `az boards work-item show --id <id> --org <org-url> --expand all`.
   Verify the project and hand off the item ID, revision, dependencies and
   touched areas so later phases need not fetch an unchanged item again.
   - Collect dependencies from `Predecessor` relations and from
     `Blocked by #<id>` lines in the description.
   - Collect children from `System.LinkTypes.Hierarchy-Forward` relations.
     For each child and blocker, reuse a current result or read
     `az boards work-item show --id <linked-id> --org <org-url> --expand none --fields System.TeamProject,System.State`.
     Verify the project and hand off each link's kind, ID and state.
   - Collect each Work Item's `Touched Areas` section when present. When it is
     absent, infer likely areas from the description and repository, and label
     them as inferred.
   - Even for one Work Item, check active work with `git worktree list --porcelain` and fresh PR data.
   - List active PRs with `az repos pr list --org <org-url> --project <project> --repository <repo> --status active --top 100 --skip <offset>`.
     Page from zero through the last result. Do not request PR paths until
     both commit IDs match their respective live refs as described below.
     Never diff branch names or batch the diff with those checks.
     Match PR descriptions and source branches with the Work Item's pull
     request artifact links in this repository.
     Before ruling out a match on a possibly truncated description, read
     the full PR with `az repos pr show --org <org-url> --id <pr-id>`. If
     required evidence is missing, report the match as unresolved.
     For each PR, check its source and target names as
     `az repos pr list` returns them before running any command with them.
     When either name uses any character other than ASCII letters, digits,
     `/`, `.`, `_`, and `-`, it is not a **safe branch name**: skip that PR's
     comparison without writing the names into any command, report the PR and
     its branch as not compared, and continue. Otherwise run
     `node <script> -- '<target>' '<source>'`, where `<script>` is
     [`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs)
     resolved from this skill's directory. When it exits 3, or exits non-zero
     with stderr of one or more `unsafe branch name: ` lines and nothing else,
     skip and report that PR the same way and continue. On any other non-zero exit, including
     when the check cannot run, stop and report it. On exit 0, compare
     the active PR's source and target using `az repos ref list`. Match each
     exact ref name in its own authorized repository, including for forks.
     Never substitute a same-named branch or the last merge calculation.
     For these local reads set `GIT_NO_LAZY_FETCH=1` and `GIT_NO_REPLACE_OBJECTS=1`.
     Find the corresponding branches available as local or remote-tracking
     refs in `git show-ref`. Only if both full commit IDs match their respective
     live `objectId` values and the
     [local history check](../triage-common/references/readiness.md#local-history)
     passes (non-shallow and no grafts), run
     `git diff --name-only --no-renames -z <target-id>...<source-id> --`
     with those IDs and read NUL-delimited paths.
     For missing, ambiguous or stale refs or IDs, or a failed
     or incomplete diff, report the comparison as unverified for parallel
     work only. Do not fetch or check out branches for this comparison.
3. Summarize and classify each Work Item:
   - directly actionable implementation work
   - parent/tracking item
   - blocked or dependent on another Work Item or PR, including any item with
     a blocker that is not in a completed state under the project's process
   - ambiguous and needing clarification

   Apply [Readiness](../triage-common/references/readiness.md) to each Work Item.
   Use the intended base for local comparisons. For multiple items assess
   the group as well. Report active work, unresolved checks and reuse candidates.
   For readiness or advice only, return the requested findings and commands
   here, even when blocked. Do not invoke triage or prepare a workspace.
   Stop before step 4 if any is not directly actionable or the check
   is unavailable, even for one Work Item. Report the reasons and any safe subset.

4. For each directly actionable Work Item, choose a branch name:
   - format: `type/<id>-<slug>`
   - use `fix` for bugs, `feat` for user-facing behavior, and `chore` for
     maintenance or internal cleanup.
   - Derive `<slug>` from the Work Item title using only lowercase ASCII
     letters, digits, and hyphens (`[a-z0-9-]`); drop or replace every other
     character. If no characters remain, write a short English slug from the
     Work Item content in the same character set.
   - A **safe branch name** passes `node <script> -- '<name>'` with exit 0,
     where `<script>` is
     [`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs)
     resolved from this skill's directory. Write a name into this or any command
     only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`; any
     other name is not safe, without running the check. Use a branch name
     supplied by the user or reused from an existing worktree as-is only when it
     is a safe branch name; otherwise, including when the check cannot run, stop
     and report it before running any command with it.
5. If exactly one Work Item was provided:
   - Follow **Worktree Preparation** below through the requested result.
   - If the request includes implementation and the baseline passes,
     implement in that worktree or follow the delivery brief's worker handoff.
6. If multiple Work Items were provided:
   - Require a verified, conflict-free Readiness result for the entire requested
     set before creating any worktree.
     On conflict or uncertainty, stop and report the overlapping areas or
     missing comparisons.
   - For every safe Work Item, follow **Worktree Preparation** through the requested
     result. Continue only for implementation after all baselines pass.
   - Dispatch one worker per item/worktree within host capacity. Give it the
     Work Item/spec, assigned branch/path, base and baseline, repository rules,
     implementation brief, its touched areas marked as declared or inferred,
     the touched areas assigned to sibling workers, and expected
     verification/blocker report including files changed outside its touched
     areas. Keep every worker inside its assigned scope. The delivery caller
     coordinates these workers rather than launching a second set.
   - Before editing outside its touched areas, especially in a sibling's areas
     or shared resources, a worker pauses and reports the needed change instead
     of making it. Decide whether the change conflicts with a sibling before
     letting it continue; when it does, sequence the work or report the
     conflict to the user.
   - A worker chooses defaults only for implementation tactics. It returns
     contract, boundary, compatibility, and security decisions to the
     coordinator as questions with options and a recommendation, even when they
     look low-risk, and continues only work that does not depend on them. It
     never asks the user directly, and its report lists open questions and
     every default it chose. When the caller assigns report paths, the worker
     writes the full report, the delimiter line, and the
     [Worker summary](../delivery-common/references/report-handoff.md#worker-summary)
     to that file under
     [Report file](../delivery-common/references/report-handoff.md#report-file).
     Return only the report path and its completion.
   - A worker runs checks under
     [Foreground Checks](../delivery-common/SKILL.md#foreground-checks).
7. Report each Work Item summary and preparation result. Include any worker
   assignments and the next implementation step only when implementing.

## Worktree Preparation

For each eligible target, follow [Worktree preparation](../delivery-common/references/worktree-preparation.md)
through the upstream check, including on reuse. Stop before any worktree or
branch change if the procedure is unavailable. Apply this skill's safe branch
name check from step 4 and its approval limits.

For workspace only, return the verified preparation result before setup.

1. Read instructions in the selected worktree and use documented setup commands.
   Use `repo-execution-context` when commands are unclear. Do not
   infer install commands solely from manifest filenames. Restore dependencies
   only as repository rules permit, without modifying manifests or lockfiles.
2. Run the smallest relevant documented baseline check before editing. Report
   the command and result without claiming an unverified pass. If the baseline fails
   or is unavailable, stop without repair, implementation or worker dispatch.
   For baseline only, return even on success without edits or worker dispatch.
   Include the path, branch, base commit, and check result in each worker handoff.

## Guardrails

- Do not assume cross-project Work Items.
- If no Work Item ID is provided, stop and ask for one.
- Commit and push only as the applicable approval rules allow.
- Dependency changes and manifest or lockfile edits require explicit approval;
  restoration from existing manifests and lockfiles follows repository rules.
- If setup, tests, or worktree creation fails, stop and report the failure.
- Do not close, update, assign, tag, transition, or comment on Work Items unless
  the user explicitly asks.
