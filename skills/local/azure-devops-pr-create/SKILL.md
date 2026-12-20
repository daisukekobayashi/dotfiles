---
name: azure-devops-pr-create
description: Use only when the user explicitly requests azure-devops-pr-create, or azure-devops-pr-publish delegates PR creation for an explicitly user-requested publication workflow. If asked to use skills to open a PR but neither condition holds, show the exact invocation and wait before any write, even after verification or interruption. Do not silently switch routes. Clarify ambiguous permission to act directly. This leaves planning for outcome-only requests and authorized direct action unchanged. Create or resolve an Azure DevOps PR without committing, pushing, or requesting review.
---

# Azure DevOps PR Create

## Scope

Use this skill to create or resolve an Azure DevOps pull request from the
current branch. This skill does not commit, push, request reviewers, vote,
complete, merge, or edit implementation files.

Read `../azure-devops-common/references/context.md` before resolving the target.

Delegated calls follow
[Delegated Authorization](../delivery-common/SKILL.md#delegated-authorization);
the exact target is the branch and target branch, for PR creation or update.

## Workflow

1. Resolve repository context.
   - Confirm `git status --short --branch`.
   - Resolve the current branch and default branch.
   - Stop and report the branch unless it is a **safe branch name** before
     running any command with it: run `node <script> -- '<branch>'`, where
     `<script>` is
     [`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs)
     resolved from this skill's directory, and continue only on exit 0. Write a
     name into this or any command only when it uses solely ASCII letters,
     digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running
     the check.
   - For direct creation use the default branch unless the user specifies
     another target. For delegated creation use the target selected by
     `azure-devops-pr-publish`, including an existing PR's non-default target.
     Stop if the handoff is missing either repository or ref, the full
     pushed SHA or the prior PR lookup result (number or confirmed absence).
   - Stop and report the target branch unless it is a **safe branch name** before
     running any command with it: run `node <script> -- '<target>'` with the
     script above, and continue only on exit 0. Write a name into this or any
     command only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and
     `-`; any other name is not safe, without running the check.
   - Resolve Azure DevOps organization, project, and repository.
   - Stop if the current branch is the default branch.
   - Read the exact remote branch and its full SHA in that repository.
     If unpublished, ambiguous or unverifiable, stop before creation.
     For delegated creation match both repositories and refs and the
     full pushed SHA against Azure DevOps. Stop on any discrepancy before
     writing. For direct creation use only the published contents.
2. Find an optional PR template:
   - `docs/agents/azure-devops-pr-template.md`
   - `.azuredevops/PULL_REQUEST_TEMPLATE.md`
   - `.azuredevops/pull_request_template.md`
   - If no template exists, use a minimal body with summary and verification.
3. Build the PR body in a temporary file.
   - Preserve selected template headings and checklist structure.
   - Fill only facts supported by the current diff, commits, issue context, or
     verification logs.
   - Leave unknown fields as clear placeholders.
   - Apply [Work Item Links And State Transitions](../azure-devops-common/references/context.md#work-item-links-and-state-transitions)
     when preparing the body and selecting Work Item links.
4. Avoid duplicate PRs.
   - Use `az repos pr list` to check for an active PR from the current source
     branch in the resolved repository. Verify the selected target branch
     before any write. Stop on a conflicting target.
   - Stop on failed lookup, multiple matches or a missing or changed PR
     previously identified for this request. After an uncertain create,
     search again and reconcile without repeating the write.
   - If one exists, verify the active PR, repository, refs and published
     SHA with `az repos pr show`. Match any existing PR number from
     publication before linking or reuse. Check its Work Item links. Preserve
     existing content and unrelated links. Stop if the link lookup fails.
     Add only missing authorized
     links after reconciling earlier attempts. Never repeat a successful
     or uncertain write. Return the PR without creating another.
5. Create the PR.
   - Only after confirmed absence, use the resolved target for this request.
     Check approval before writing.
   - Use `az repos pr create`, applying the Work Item links selected in step 3.
6. For creation and reuse, verify the PR as above with `az repos pr show`.
   Report its number, URL and creation or reuse. Check each authorized link
   separately. On failure or uncertainty stop before another write and keep
   confirmed, failed, unknown and unattempted links distinct from the PR
   result. Links sent with creation were attempted together.

## Guardrails

- Do not commit, push, complete, merge, vote, approve, or request reviewers.
- Do not create duplicate PRs.
- Do not modify repository files while preparing the PR body.
- Stop if Azure DevOps target resolution is ambiguous.
