---
name: task-create
description: Draft or create GitHub issues or Azure DevOps Work Items in the current repository from a discussion, investigation, rough idea, plan, bug report or feature request. Clarify the breakdown, preview every item and link, and wait for explicit confirmation before writing.
---

# Task Create

Current-repo only. Follow the latest request, including a narrower scope
or a stop at discussion or preview. Never redirect an unavailable or
retired named call. This skill grants no permission to change existing
items unless explicitly requested.

1. **Select one target.** On a new request, after interruption or a
   target change, read the current checkout's git remotes and wait for
   the result before any service operation. Match the request to one
   service and repository. Ask on ambiguity. Stop on conflict or an
   unsupported service. Never infer the service from installed packages.

   **Require the service guide even for a draft.** Before offering or
   writing any preview, read the matching guide in the same installed catalog:
   - GitHub uses `github-common` → `references/create.md`.
   - Azure DevOps uses `azure-devops-common` → `references/create.md`.

   Check profile or bundle records when present. Stop if the package or
   guide is missing, excluded, stale, from another installation or of
   uncertain ownership. Do not search other roots, follow a link back
   to the source catalog or substitute another service. If file access
   is unavailable, use the guide text already supplied from this catalog
   only when it covers the requested work. Without that guidance, report
   the missing prerequisite and stop. Do not offer or draft a preview.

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
   Preserve concrete acceptance checks from the request. Without a
   template use Summary, Background, Acceptance Criteria, Implementation
   Notes, Touched Areas, Dependencies and Parallelization. Append missing
   Touched Areas and Dependencies sections to templates without equivalents.
   Mark each path or module estimate. Write each dependency on its own
   `Blocked by #<id>` line, using `Blocked by <precursor title>` for
   a planned item until its real identifier is known.

   For criteria where planning recorded a means, add one sub-line
   `Verify by <means>; pass when <observable condition>`. Record contention
   as `Verification contention: <resource>: <items>; <serialize | batch>`
   in Parallelization, appending that section after Dependencies if missing.

4. **Show a preview** before any write. Include the verified target (or
   explicitly unverified offline target), count, split and tracker rationale,
   each template, title, complete body, type and fields including defaults,
   estimated touched areas, dependencies and parallelization notes. Show
   waves, precursor contracts, overlaps preventing parallel work, exact
   creation order and each native relationship with its direction.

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
