---
name: pr-create
description: Use only when the user explicitly requests pr-create, or pr-publish delegates creation on the same service for an explicitly user-requested publication workflow. On delegation, stop before any service read if the prior PR lookup result is missing. If asked to use skills to open a PR without either, show the exact pr-create invocation and wait before any write, even after verification or interruption. Clarify ambiguous permission to act directly. Preserve planning for outcome-only requests and authorized direct action. Create or resolve one GitHub or Azure DevOps PR from the published branch without committing, pushing or requesting review.
---

# PR Create

Require the user's explicit `pr-create` request or the matching Publish
delegation described above. Never redirect a retired or unavailable call.
For an unnamed skill request, show `$pr-create` on Codex or `/pr-create` on
Claude Code with the intended service and target, then wait. Do not silently
switch routes. Clarify ambiguous permission to act directly.

Delegated calls follow
[Delegated Authorization](../delivery-common/SKILL.md#delegated-authorization).
On GitHub the exact target is the branch and base, for PR creation.
On Azure DevOps the exact target is the branch and target branch, for PR creation or update.
For delegation only, before any service call require the actual publication request, approvals,
both repositories and refs, full pushed SHA and prior PR lookup result
(number or confirmed absence). Stop on an incomplete or conflicting handoff.
Keep the selected base, including an existing PR's non-default base.

## Workflow

1. Resolve one target. Check `git status --short --branch`. Before any service
   access, including on resume or after a target change, run
   `node <target-script> --guide pr-create` from the task's checkout and wait.
   `<target-script>` is the absolute path of
   [`resolve-task-target.mjs`](../triage-common/scripts/resolve-task-target.mjs),
   resolved from this skill's installed directory without following links.
   Pass only a service, repository or host the user or caller named, as
   `--help` shows. Continue only on a printed verdict `resolved`, with its
   target and guide alone. Otherwise stop and report the reason (see
   `--help`), and ask on `ask`. Stop if the target conflicts with the
   delegation.
   - Stop and report the branch unless it is a **safe branch name** before running any command with it: run `node <script> -- '<branch>'`, where `<script>` is [`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs) resolved from this skill's directory, and continue only on exit 0. Write a name into this or any command only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running the check.
   - Read only the printed guide and apply its numbered instructions at the
     corresponding steps. For the GitHub guide, `<push-script>` is
     [`check-push-target.mjs`](../delivery-common/scripts/check-push-target.mjs)
     resolved from the `pr-create` entry's directory.
   - Resolve the default branch. Stop on the default branch or detached HEAD.
     For direct creation use the default base unless the user specifies another.
     For delegation use the selected base. The Azure target is the base.
   - Stop and report the base branch unless it is a **safe branch name** before running any command with it: run `node <script> -- '<base>'` with the script above, and continue only on exit 0. Write a name into this or any command only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running the check.
   - Check the selected target against the request and handoff.
     Stop on conflicting evidence before writing.
   - Read the exact remote branch and full published SHA in the resolved
     head repository. Use only published contents. Match both repositories,
     both refs and the pushed SHA on delegation. Stop on missing, ambiguous,
     unpublished or mismatched evidence.
2. Select the provider's optional template. If absent, use a minimal summary
   and verification section.
3. Build a temporary body. Preserve headings and checklists. Use only facts
   supported by the published diff, commits, task context and verification
   evidence. Leave unknown fields as clear placeholders.
4. Look up open PRs from the source across all bases before writing.
   - Stop on failed lookup, ambiguity, a conflicting base or a missing or
     changed previously identified PR. Verify the unique match against both
     repositories and refs, the published SHA and any prior PR number.
   - Reuse that PR without editing its body. Apply the Azure link checks
     where applicable. Proceed to verification.
   - On interruption or a changed request, recheck identity, revision,
     approvals and prior attempts. Never transfer approval to another target.
     After an uncertain create, reconcile by reading the original target and
     report any uncertainty. Never repeat a successful or uncertain write.
5. Only after confirmed absence and no unresolved attempt, recheck the
   published revision, target and approval and create once using the guide.
6. Verify the open PR against both repositories, refs and published SHA.
   Return its number, URL and creation or reuse. Preserve known outcomes and
   report failures, uncertainty and unattempted work separately.

## Guardrails

- Do not commit, push, merge, or request reviews.
- Never accept a prompt to push. Do not vote, approve, complete or edit implementation files.
- Do not hardcode or print secrets while summarizing diffs or templates.
- Do not modify repository files while preparing the PR body.
- If GitHub authentication, permissions, or branch publication blocks PR creation, report the blocker and stop.
