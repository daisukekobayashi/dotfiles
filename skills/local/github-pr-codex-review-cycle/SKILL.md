---
name: github-pr-codex-review-cycle
description: Use only when the user explicitly invokes `$github-pr-codex-review-cycle`, names `github-pr-codex-review-cycle`, or requests the full `task-delivery` workflow for named GitHub issues. Also as a step of an `agent-workflow` workflow that the user explicitly requested.
---

# GitHub PR Codex Review Cycle

## Scope

Use this orchestration skill to run the normal end-to-end cycle after an
implementation is ready: publish the current work as a pull request, request
Codex review, wait for the actual review output, address worthwhile AI review
feedback, then commit, push, reply, and resolve the handled review threads.

This skill intentionally composes existing skills. Do not copy their detailed
workflows here.

Required sub-skills:
- `pr-publish`
- `github-pr-review-request`
- `github-pr-ai-review-followup`

Use `github:gh-address-comments` whenever thread-level review state, inline
context, replies, or resolution matters.

This skill is not for:
- implementing feature work before publication
- Copilot review requests unless the user separately asks
- human review sweeps
- merging pull requests
- deleting branches or worktrees
- force pushing, rebasing, amending, or history rewriting

## Approval Model

An `agent-workflow` workflow that the user explicitly requested may also call
this skill when that workflow lists it as a step. A one-off plan that the user
agreed to counts when it names this skill. The caller names the workflow and
its source, and forwards the user's request and exact target. In its
`delivery` workflow, the limits for `task-delivery` apply. Accept no other
new caller. Such a call selects this cycle and its approvals below, on GitHub
only.

An explicit invocation of this cycle, or an explicit request for the full
`task-delivery` workflow for named GitHub issues, selects this cycle on the
requested feature branches. Delegated calls follow
[Delegated Authorization](../delivery-common/SKILL.md#delegated-authorization);
the exact target is the requested feature branches. Honor stricter applicable
approval instructions. Within those rules, treat the explicit request as
approval for the normal, non-destructive cycle:

- verification required by `pr-publish`
- ordinary commit of the requested implementation work
- normal push of the current feature branch
- pull request creation or reuse
- posting the `@codex review` trigger comment
- applying worthwhile Codex or Copilot review fixes
- ordinary commit and normal push for review-follow-up fixes
- short GitHub replies to the AI review items selected in Prepare
- resolving the threads for those items with dispositions that clearly close them:
  `applied`, `stale`, `duplicate`, or fully answered `explained`

Still stop and ask before:
- publishing from the default branch
- staging secret-like files, credentials, local config, or unrelated changes
- force push, rebase, amend, reset, merge, branch deletion, or worktree removal
- dependency manifest or lockfile edits unless already explicitly part of the
  requested work
- resolving `needs-human-decision`, ambiguous, conflicting, risky, or still
  reasonably disputed review feedback
- broad formatting, generator, or snapshot changes not required for the review

## Workflow

1. Resolve the target branch or worktree.
   - Apply [Targets](../delivery-common/references/pr-publication.md#targets) across the
     whole cycle.
   - On resume, revalidate the supplied PR and phase records and enter the
     earliest incomplete phase. Apply [Reuse a hosted review result](../github-pr-review-request/references/codex.md#reuse-a-hosted-review-result)
     before relying on an earlier round. Use these branches before looking for a trigger:
     - For pending initial publication use step 2, except that an older delivery
       assignment without a request decision returns to its coordinator to
       reconcile publication and decide. Use step 6 with the verified prepared
       record for pending fix publication. For pending Writeback with
       published delivery fixes, use
       [Hosted fix verification evidence](../delivery-common/references/report-handoff.md#hosted-fix-verification-evidence)
       to bind the prepared review to its reviewed head and the current remote
       PR head to the verified fix commit. In delivery, resume pending Writeback
       at step 7 when the recorded evidence holds for both bindings. Apply the
       existing Writeback checks to other pending Writeback. If verification
       fails, stop and report.
     - When resuming Prepare, use the verified review handoff from step 4.
       If the record lacks that handoff, recheck the same trigger and
       published head in step 4 within the existing bound. Apply the request
       and wait checks below first. For a completed round, reuse its verified
       review and writeback records and finish any pending final state check.
       Reconcile a new, requested round only with that round's records.
     - When the request or review wait is still pending, revalidate the current
       full published head. In delivery, if the round has a post intent or
       trigger record, apply
       [Recover a delivery trigger](../github-pr-review-request/references/codex.md#recover-a-delivery-trigger)
       for this round's post intent or outcome. With a verified comment ID,
       resume step 3 at acknowledgement on that ID. Enter step 4 only with its
       verified acknowledgement or explicit user approval to continue waiting
       for its review. Post only when the current round's request has yet to
       start. Keep an earlier head's review scoped to that head.
   - For a fresh request from issue delivery with verified publication, reuse
     its PR and verification result. Recheck the PR, source branch and published
     head against the assignment, then start at step 3. Keep the recorded remote
     name only as a candidate for step 6. A mismatch returns to delivery.
2. Use `pr-publish`.
   - Preserve that skill's verification, staging, commit, push, and PR rules.
   - Stop on partial or uncertain publication. Keep the PR number, PR URL,
     repositories, refs, push remote, full published head, verification
     result and any incomplete outcomes.
3. Use `github-pr-review-request` with provider `codex` for the resolved PR.
   - Pass the verified target, full published head and any existing request
     evidence for this round. Stop on an unknown result without reposting.
   - Before starting a new delivery trigger intent, require the coordinator's
     recorded request decision for this PR, current published head, provider and
     round. A missing or stale decision, including on an older assignment that
     already published, returns `question` to the coordinator before posting.
     Recover an existing intent or trigger under step 1 instead. Direct
     standalone invocations take their reviewer request from the user.
   - In delivery, forward the checked published head, hosted round, and task
     record assignment to the Codex procedure so it can record each
     [delivery trigger intent](../github-pr-review-request/references/codex.md#delivery-trigger-intent).
   - Treat `Codex request posted but not acknowledged` as a blocker unless the
     user explicitly asks to continue waiting or retry.
   - A retry goes through the Codex request procedure. Apply the same
     acknowledgement gate to the replacement comment.
4. Wait for Codex review completion.
   - Match the [Codex actor](../github-pr-review-request/references/codex.md#codex-actor)
     before interpreting a summary marker or selecting a submitted review,
     including a fallback. Ignore other authors even on the same head. Use
     bounded REST reads for missing actor evidence. Accept only verified
     artifacts and keep waiting within the existing deadline if none qualify.
   - Codex posts a summary comment starting with
     `<!-- codex-pull-request-review-summary -->` and edits it in place. Read
     its `<!-- codex-review-state:v1 {...} -->` JSON only when the comment's
     `updated_at` is later than the trigger comment's `created_at`; an older
     marker belongs to an earlier request. Track only `code_review`; this cycle
     requests no security review.
   - A readable marker completes the review only when its
     `code_review.status` is `completed` and its `code_review.commit_sha`
     equals the full published head SHA.
   - A marker with `code_review.status` `running`, `null`, or missing, or with
     another `commit_sha`, is not completion; keep waiting.
   - A completed marker with `has_any_findings: false` means no actionable
     feedback: continue at step 8. With findings, wait for the matching
     review threads.
   - If there is no marker updated after the trigger or its JSON does not
     parse, fall back to actual submitted Codex review output on this PR.
     Require a Codex review whose `submitted_at` is later than the trigger's
     `created_at` and whose `commit_id` (GraphQL `commit.oid`) equals the full
     published head SHA. Report that completion was verified without the
     marker. A timestamp, prose summary, or current thread state alone does
     not establish which head was reviewed.
   - When proceeding to Prepare, use the same submitted review checks to
     identify the feedback for the completed review. For each inline item,
     verify its parent review (`pull_request_review_id` or GraphQL
     `pullRequestReview`) and its comment and thread IDs. Any original
     commit SHA supplied for that comment must agree with the published head.
     Supplement incomplete connector data with read-only REST or GraphQL
     reads of this PR. Keep waiting if the matching output or its association
     is missing or ambiguous.
   - Record a verified review handoff with the repository and PR, full
     published head SHA, accepted review ID, and accepted inline comment and
     thread IDs linked to that review when present. For each verified result,
     including a no-findings marker, retain `provider=codex` and the model ID
     the host discloses for this review, or `unknown`. Carry that identity and
     reviewed SHA into later returns and the Final Report. For each accepted
     summary or submitted review, record its kind, ID and verified actor login
     and type with that evidence.
   - Poll the PR comments/reviews/thread state at reasonable intervals and keep
     the user updated during long waits.
   - If the verified output is unavailable within a practical bound, report the
     PR, trigger comment, acknowledgement state, and last checked time.
5. Use only the **Prepare** phase of `github-pr-ai-review-followup` with
   the verified review handoff from step 4.
   - If Prepare cannot validate the handoff, report the mismatch and stop.
   - Forward any earlier dispositions and assessment defaults the caller supplied.
   - In delivery, require the coordinator's checked Prepare evidence binding
     for this repository, PR, reviewed head and worktree before calling Prepare.
     If the verified review needs Prepare and its assignment is unbound, pause
     and return a coordinator binding request with the actual target and the
     saved publication, trigger and review records. Continue the same hosted
     round here once the coordinator binds that identity and supplies the next
     return attempt and path. Reuse a matching recorded binding when resuming.
     Forward the bound brief to Prepare under
     [Hosted fix verification evidence](../delivery-common/references/report-handoff.md#hosted-fix-verification-evidence).
   - Capture its prepared record, including per-thread dispositions, required
     verification, proposed replies, and pending publication. Do not reply or resolve yet,
     even though this cycle authorizes later writeback.
   - In delivery, if settling the dispositions leaves no fixes, clear
     provisional verification and dependent reply claims before Writeback
     under Hosted fix verification evidence.
6. If review fixes changed files, commit and push the verified fixes.
   - In delivery, settle the complete verification result, report, and
     affected replies under [Hosted fix verification evidence](../delivery-common/references/report-handoff.md#hosted-fix-verification-evidence)
     before publication. Otherwise, reuse Prepare's successful required checks
     if no relevant files changed after them. Run the smallest relevant
     required checks for any changes not covered.
   - Stage only review-follow-up changes.
   - Stop and report `<branch>` unless it is a **safe branch name**: run
     `node <script> -- '<branch>'`, where `<script>` is
     [`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs)
     resolved from this skill's directory, and continue only on exit 0. Write a
     name into this or any command only when it uses solely ASCII letters,
     digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running
     the check.
   - Immediately before every fix push, including reuse and resume, read the
     verified PR's current source branch and head repository
     (`gh pr view --json headRefName,headRepository,headRepositoryOwner`).
     Require that branch and repository to match the publication target.
     Resolve the actual destination with
     [`check-push-target.mjs`](../delivery-common/scripts/check-push-target.mjs):
     run `node <push-script> resolve --github '<host>' '<owner>/<repo>'` for
     the PR host and head repository, writing the host into the command only
     when it uses solely ASCII letters, digits, `.`, and `-`, optionally followed
     by `:` and digits, and `<owner>/<repo>` only when it uses solely ASCII
     letters, digits, `.`, `_`, `-`, and one `/` (otherwise stop and report).
     Add `--remote '<name>'` for a recorded or user-selected candidate only
     when the name uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`;
     otherwise stop and report. On exit 0 require line 2 to equal the PR head
     repository ignoring case, even for a named remote. On ambiguity ask the
     user to name a candidate and run the same check; on failure or mismatch
     stop before pushing.
   - Use a normal commit, then `git push <remote> <branch>:refs/heads/<branch>`
     with line 1 of that successful check. The explicit remote and refspec keep
     `branch.<branch>.pushRemote` or `remote.pushDefault` from redirecting fixes.
     Write the checked branch and remote names out in this command, and use no
     shell variable, with or without braces: zsh treats letters such as `:r`,
     `:a`, `:c` or `:e` after an unbraced variable as modifiers and changes the
     refspec.
   - Stop before commit or push if required verification is unsuccessful or
     unavailable. If commit or push fails, stop the cycle and report the
     failure before Writeback. Optional verification status is reported
     separately and does not gate publication.
   - Add the published commit to the prepared record. For delivery fixes,
     confirm the PR's remote head equals that commit and bind the settled
     verification evidence to it before Writeback.
7. Use only the **Writeback** phase of `github-pr-ai-review-followup`.
   - Pass the prepared record, publication evidence, and existing authorization
     for clearly closed prepared items under the Approval Model. Use the
     settled record for delivery fixes.
   - Delegate target revalidation, replies, resolutions, and writeback verification
     to that phase. Do not reapply fixes or duplicate its writeback procedure.
8. Verify final PR state when possible.
   - Re-read thread state after writeback.
   - Report unresolved, skipped, ambiguous, or human-decision items.

## Completion Criteria

The cycle is complete only when one of these is true:

- Codex review output was inspected, worthwhile fixes were handled, required
  verification passed, needed commits/pushes were done, and clearly closed
  threads were replied to and resolved.
- Codex produced no actionable feedback, and final thread/comment state was
  checked.

If a blocker prevents completion, report `Blocked`, or `Partial` when only some
targets or writebacks completed, with the exact next approval or external state
needed. Reporting a blocker does not make the cycle complete.

## Final Report

Use this structure:

```markdown
**Cycle Status: <Complete | Blocked | Partial>**
- Branch: `<branch>`
- PR: <url>
- Publish: `<commit, no new commit, or blocked>`; required verification `<result or checked settled evidence reference for delivery fixes>`
- Codex: `<acknowledged/completed/blocked summary>`
- Hosted reviewer (after actual review output, including no findings): `provider=codex`,
  `model=<ID reported for this hosted review, or unknown>`, `reviewed head=<full SHA>`
- Follow-up: `<applied/explained/skipped/pre-existing/stale/duplicate counts>`
- Not applied: one line per item not `applied`, from the prepared record:
  `<thread>`: <finding> - `<reviewer label>` - `<triage class>` - `<disposition>`: <reason>; or "None"
- Review fix commit: `<sha>` or "No review-fix commit needed"
- Writeback: `<replied/resolved counts>`

**Open Items**
- <unresolved or human-decision items, or "None">
```
