---
name: task-create
description: Draft or create GitHub issues or Azure DevOps Work Items in the current repository from a discussion, investigation, rough idea, plan, bug report or feature request. Use task planning even for one edit. Identify the template and preview complete bodies with requested checks, estimated Touched Areas and Dependencies. Wait for explicit confirmation of items and links before writing.
---

# Task Create

Current-repo only. Follow the latest request, including a narrower scope
or a stop at discussion or preview. Never redirect an unavailable or
retired named call. This skill grants no permission to change existing
items unless explicitly requested.

1. **Select one target.** On a new request, after interruption or a target
   change, before any service operation run
   `node <target-script> --guide create` from the task's checkout and wait.
   `<target-script>` is the absolute path of
   [`resolve-task-target.mjs`](../triage-common/scripts/resolve-task-target.mjs),
   resolved from this skill's installed directory without following links.
   Pass only a service, repository or host the user or caller named, as
   `--help` shows. Continue only on a printed verdict `resolved`, with its
   target and guide alone. Otherwise stop and report the reason (see
   `--help`), and ask on `ask`.

   **Require the service guide even for a draft.** Without it, report the
   missing prerequisite and stop. Do not offer or draft a preview. If file
   access is unavailable, use the guide text already supplied from this
   catalog only when it covers the requested work. An offline draft, described
   next, skips the script and reads `references/create.md` in the supplied
   service's `github-common` or `azure-devops-common` from the same installed
   catalog. Stop if it is missing or a profile or bundle record excludes it.
   Never use another catalog or service.

   Apply the guide's target checks. For an explicitly offline draft with
   a supplied target and no git context, skip only remote and service
   checks. The matching guide is still required. Use only supplied facts
   and local files. Mark the target unverified and stop at preview.
   Before later submission start again with the real checkout and show
   the verified preview for confirmation.

2. **Clarify.** Use the conversation and repository evidence. Ask one
   focused question at a time until the problem, outcome, constraints
   and acceptance criteria are clear. Keep unknowns as open questions.
   Resolve required information before submission.

3. **Plan.** Read and apply [task planning](../triage-common/references/task-planning.md)
   and the selected guide's breakdown, template and field rules.

4. **Show a preview** before any write. Include the verified target (or
   explicitly unverified offline target), count, split and tracker rationale.
   Follow task planning's preview requirements for every item. Show
   parallelization notes, waves, precursor contracts, overlaps preventing
   parallel work, exact creation order and each native relationship with
   its direction.

5. **Wait for explicit user confirmation** of this exact preview. While
   waiting take no action. A request to draft, selection or prior approval
   of another version cannot authorize submission. If the target, scope,
   fields, order or links change, stop, revise the preview and confirm again.
   Only substitution of verified IDs for approved placeholders is implicit.

6. **Submit** only confirmed work in the approved order through the guide.
   Create blockers before dependents. Before each operation check that the
   verified target, latest scope and confirmation still match. Keep attempts
   separate from observed outcomes. Match returned identities and URLs to
   the target and planned items. Use only verified results in later bodies
   and links. Never guess identifiers.

   On resume retain confirmed results and recheck the target and approval.
   Never repeat a successful creation or link. For a lost or ambiguous result
   first reconcile against the service. If still uncertain, hold that action
   and anything depending on it. Report failures and skip blocked operations.
   If a relationship fails or is unavailable, keep the body text as the
   source of truth, continue, and report the missing relationship.

7. **Report** created identifiers and URLs, brief summaries, dependencies,
   implementation order, waves and safe parallel groups. Distinguish
   completed work, failures, unknown outcomes and skipped work. Identify
   missing relationships by kind and endpoints. Apply the guide's next
   step advice without starting work.
