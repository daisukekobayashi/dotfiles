# Delivery Completion

The calling workflow applies this policy to each delivery task, its issue or
Work Item, from the progress record through the final report. Where a rule says
"plus the calling workflow's additions", the calling workflow lists its
provider-specific items next to its link to this reference.

## Progress record

Classify progress records as temporary and keep them under the records root:
the main checkout's `.worktrees/delivery-records/`, unless the user's explicit
preference or a repository instruction names another root. A calling workflow
may set its own default root instead. Before the first
write, check with `git check-ignore` that the root is ignored, and check that
it lies outside every task worktree; otherwise stop and report. The root and
every directory above it must not be writable by another account unless
sticky, as [Report Handoff](report-handoff.md#report-path) requires. The calling
workflow supplies each task's key, and the task's files live in
`<root>/<task-key>/`:

- `state.md`, the current state in at most about 1,500 characters. Only the
  coordinator writes it, replacing it whole at each phase transition: task URL,
  worktree, branch, base ref and SHA, recorded head, current phase and next
  action, risk tier at that head and the heaviest tier recorded, local review
  round count, PR and published head, pending user decisions in one line each,
  blockers, the counts of open finding dispositions, self-closures, and
  follow-up candidates, the count of optional runs, and a delegated phase
  with its agent, report path, and attempt under [Phase Delegation](phase-delegation.md#resume-a-delegated-phase),
  plus the calling workflow's additions.
- `log.md`, the append-only progress record: task scope, the shared
  understanding result, accepted design decisions, risk tier with its reasons
  and head, verification, the local review record under
  [Local Review](local-review.md), PR and published head, finding
  dispositions, the self-closure list under Local Review, follow-up candidates,
  premise entries under Local Review's Recurrence, optional workflow runs under
  [Optional Workflows](optional-workflows.md#record-and-report), the decision
  summary, and blockers. Begin each entry with its type and a
  stable id, such as `[disposition D3]`; an entry that changes an item reuses
  its id, and the latest entry for an id is current. For an external action
  inside a phase, such as posting a review request, append an intent entry
  before the action with its target, round, the full head SHA it covers, the
  identifiers of matching artifacts that already exist, the identity that
  acts, and a provider-side time read just before the action as its ordering
  baseline, then an outcome entry with its identifier after the action
  succeeds.
  Keep external text, such as review, issue, or PR content, only quoted or
  summarized inside an entry, never as an entry header or typed line.
- `su-draft.md` and `preflight-draft.md`, the latest worker drafts.
- `<base12>-<head12>/r<round>-<role>-a<attempt>.md`, the reports on a head:
  the first 12 characters of the base and head SHAs, the review round (`h<n>`
  for a hosted round), the reviewer skill, `hosted`, or `worker`, and the
  attempt counted from 1. Local reviewers and workers write them under
  [Report Handoff](report-handoff.md). Delegated phase agents write theirs
  under [Phase Delegation](phase-delegation.md#report-path).

Report the resume path. Keep durable definitions and decisions in the
repository's normal docs.

## Resume

A turn that continues after context compaction is a resume. On resume, read
the task's `state.md` first, then the Resume and recorded phase rows under
[Phase sections](../SKILL.md#phase-sections) and the `log.md` entries they use.
The coordinator decides per task, applying the calling workflow's additions.
A delegated phase resumes under
[Phase Delegation](phase-delegation.md#resume-a-delegated-phase).

### Establish the target and authority

Keep the recorded provider, repository, task, worktree, branch, base and PR
with their own evidence and action history. The calling workflow checks a
recorded branch name before any command uses it. Compare the record with the
actual local and provider state, including the actual head and each logged
external action. Where they differ, the actual state holds. Stop and report
if the target cannot be reconciled.

Check current user approvals separately for each action and target. A
progress record cannot authorize any action, including merge. Even at the
same head, resume voids a one-time
[security review exception](risk-tier.md#select-the-security-review) and
requires [separate cleanup confirmation](#merge-confirmation) after a
combined approval.

### Reconcile writes before proceeding

Preserve verified outcomes by their recorded identifiers. Never repeat
a successful or uncertain write. Keep stricter action-specific checks
in force.

For an intent entry without an outcome, confirm the target and full head
SHA at the provider first. Stop on a mismatch or missing evidence.

For a pending review comment edit, load the Merge row and follow
[Post and verify](review-decisions.md#post-and-verify).
Check the original ID (including the thread where applicable), PR, author
and approved new body against the edit intent and the recorded prior
comment. Record only a verified edit. Stop without another write if the
comment is missing, the old body remains or the outcome is uncertain.
For other updates use the action's own receipt checks or stop.

For a pending creation, consider only matching artifacts on that target created no
earlier than the intent's baseline, absent from its recorded identifiers,
and made by its recorded identity. Apply the calling workflow's additional
identity conditions before deciding that exactly one artifact matches.
Log that artifact as the outcome. When the head differs or the order or
the single match cannot be shown, stop and report.

### Reusable evidence

For the [verified target](#establish-the-target-and-authority), return the
settled decisions, what each check or review still covers and any gaps.
An assessment alone changes no records, launches no tests or reviews and
grants no approval. For advice alone, use linked rules as criteria only.
Do not run workflow steps, capture input keys, classify paths or replay
evidence. Report anything that cannot be confirmed by permitted reads
as unknown.

- A recorded shared understanding result and settled preflight decisions
  carry forward even when the head changes. For `unresolved (goal unsettled)`,
  neither that result nor its drafts carry forward.
- Reuse only verification and review evidence that still covers the current
  head and actual inputs. Check the assignment and hash of each
  [handoff](report-handoff.md#check-a-handoff), using the recorded
  [verification mode](report-handoff.md#classified-verification) for
  implementation and fixes. Compare the tested input with the current
  artifact, including staged, unstaged and new task files. Check the
  current task file list for additions too. Only in delivery, capture
  a fresh [verification input key](optional-workflows.md#keys) for
  comparison when available and permitted.
  If the input changed or cannot be established, mark affected checks
  stale or unknown. A matching HEAD alone cannot establish this link.
- Keep valid coverage of the committed diff separate from any local task
  changes. Even verified local edits still need a checkpoint and review
  before delivery can advance. Identify unrelated changes separately.
- When assessing review coverage for a committed task in delivery, load
  Local reviews and focused follow-up for a changed head, then
  [reassess the tier](risk-tier.md#set-and-update-the-tier).
- Even at the same head, compare [Review requirements](risk-tier.md#review-requirements)
  under the current [Tier procedure](risk-tier.md#tier-procedure) with
  verified full reviews and intervening deltas. Use
  [Repeat and advance](local-review.md#repeat-and-advance) to decide which
  reviews still cover this head and which are owed. Check expiring
  [approvals and exceptions](#establish-the-target-and-authority)
  independently of evidence reuse.

### Choose the next phase

Reuse matching worktrees and PRs. A completed PR goes to completion
checks without repeating publication. Otherwise use
[Reusable evidence](#reusable-evidence). For `unresolved (goal unsettled)`,
discard that result and the target's drafts and have the worker run
`shared-understanding` again from step 1 on the current task.
For an outstanding clarification, pass the answer through the required
worker or [delegated handoff](phase-delegation.md#resume-a-delegated-phase).
An answer settles only the question asked.

Resume the earliest incomplete phase. Load its row before acting.
Invalidate stale evidence and repeat the affected checks. Keep any unmet
prerequisite or pending approval open under [Bounds](#bounds).

## Decision summary

Show the user this summary before publication and in the merge confirmation,
keep it in the progress record, and keep it out of the PR body:

- the tier at the current head, the heaviest tier recorded in this delivery
  when it differs, and their main reasons;
- the recommended human review from the column
  [Risk Tier](risk-tier.md#tier-procedure) applies;
- any `change-security-review` deferred candidates on sensitive paths and
  user-accepted security findings under
  [Risk Tier](risk-tier.md#select-the-security-review);
- any `change-security-review` findings their reviewer tagged `pre-existing`
  and labelled Critical or High;
- the selected `change-security-review` outcome at the current head and any
  user exception with its head, under
  [Risk Tier](risk-tier.md#select-the-security-review);
- the self-closure list under [Local Review](local-review.md), or `none` when
  it is empty.
- each `[premise P<n>]` entry whose option the coordinator chose itself under
  Local Review's Recurrence, with its premise and the chosen option, or `none`.
- the current project verification status and any uncovered changed paths,
  including a [skip before key capture](optional-workflows.md#record-and-report)
  when it applies to the reported verification. Show the user where to inspect
  the retained evidence and explain any gaps.
- the current head's [skill instruction smoke](local-review.md#skill-instruction-smoke)
  status, observed coverage, and any instruction paths left unexercised.

## Before publication

Coordinate publication sequentially across targets. Workers hand off their
exact branch and worktree, task and spec, recorded base, verification, risk
tier, and local review evidence.

Before publication, show the user the [Decision summary](#decision-summary).
Prepare the safe verification summary below for the verified local head.

## After publication

After publication, compare the PR's current remote source head with the local
reviewed head; a successful push or PR creation alone does not establish the
match. Record the PR and published head, and reconcile the PR body's
security review line under [Risk Tier](risk-tier.md#select-the-security-review).
If publication creates a different commit or any later edit changes the head,
invalidate the affected review evidence, return to local verification and review under
[Local Review](local-review.md)'s Repeat and advance, and republish through the
existing PR.

For the PR body, write a fresh, minimal summary of the verified head, behavior
checked, outcome and material limits from the checked verification record.
Distinguish indirect and unrun checks and explain gaps in safe terms. Keep
the decision summary, commands, inputs, raw output, private paths, diagnostics
and sensitive data out of it.
Do not introduce mentions, links or state transitions from evidence. Publishing
an artifact such as a screenshot or log requires separate explicit approval
for that artifact and destination, even if a scan finds nothing. Keep any
provider-generated references to separately approved attachments outside
this summary and preserve them during summary updates.

The coordinator reconciles this summary on the verified open PR after
creation, reuse or any new published head, including hosted fixes and resume.
Use only settled results bound to that head. Confirm and record the exact
summary from creation. On a reused PR with no earlier summary, append it
under the target's existing publication approval. For updates under that
approval, replace only the exact summary previously recorded for this PR.
Preserve all other content, including the independent security review line.
Re-read the head and body immediately before editing. If already current,
do nothing. For both appends and replacements require a provider operation
that atomically checks the body version read or changes only the intended
summary while enforcing its expected prior state and preserving concurrent
edits. Never send an unconditional whole-body replacement. If neither
operation is available, or on unclear ownership, missing approval,
conflicting claims, missing or duplicate matches or concurrent edits,
stop and report the proposed change without overwriting. Log each edit under
[Progress record](#progress-record), verify the resulting head and body and
record the confirmed summary. Resolve any mismatch before advancing.

Advance to the merge only when the current published head is covered by the
most recent full review and the follow-ups completed since it under Local
Review's Repeat and advance and has current verification, plus the calling
workflow's additions. An existing PR does not need another creation, and an
open PR is not a merged PR.

## Merge confirmation

Recheck the [PR verification summary](#after-publication) before confirmation
and again before merging. Reconcile outstanding changes before proceeding.

Apply [`securityFindingsBlockAdvanceAndMerge`](risk-tier.md#resolve-the-procedure)
before asking for confirmation and again immediately before merging.

Check the current PR head, base, required checks, required human approvals,
mergeability, remaining review threads, and that the PR body's security
review line is in the state
[Risk Tier](risk-tier.md#select-the-security-review) defines for the head to
be merged: present and naming that head exactly when that head is under the
user's exception, and absent otherwise, plus the calling workflow's additions. Pending, failed,
or inaccessible required evidence leaves the task waiting or blocked; a `change-security-review` the user excepted for this head
under [Risk Tier](risk-tier.md#select-the-security-review) is not pending. Approval for one head does not cover an intervening
material change; reassess before proceeding.

Present the PR URL, task, reviewed and published head, base, checks, review
outcome including any security review, the [Decision summary](#decision-summary),
and the proposed repository-supported merge method, plus the calling workflow's
additions. Request confirmation to merge that
specific PR.

Combine the merge and cleanup confirmations only when
[`procedure.mergeAndCleanupConfirmation`](risk-tier.md#resolve-the-procedure)
is `combined`. Before presenting the merge in that case, have the
calling workflow's cleanup skill preview the exact cleanup targets, and request
one confirmation for that PR merge and those targets. That confirmation approves
cleanup only when the user gives it in their own message, explicitly accepts the
cleanup targets, and, after the merge, every cleanup safety check passes and the
targets match the preview as the cleanup skill's Caller preview defines. A reply
that approves the merge without explicitly accepting the cleanup targets
approves the merge only; any other reply approves neither. A
changed head, a resume, or any other target difference requires a separate
cleanup confirmation. When the output is `separate`, request cleanup
confirmation after the merge.

After approval, recheck the target and merge within that approval, keeping
checks and policies in force and the source branch in place. If the user merges
separately, verify that outcome instead. Confirm the actual merged state and
merge commit before cleanup; a queued or scheduled merge remains pending.

## Bounds

Advance as soon as the completion criteria are met. If progress repeatedly
stalls, a review times out, a required check fails, or a material human
decision is needed, preserve progress and report the next action, plus the
calling workflow's additions. An optional workflow that reaches its time bound
or fails stops nothing; report it under
[Optional Workflows](optional-workflows.md#run-or-report).

Keep the user informed while waiting. Stop further publication targets after a
publication failure; independent local work may continue when it does not
depend on the blocker. A wait or an unresolved approval stays open; report it
as such rather than as a successful completion.

## Report and complete

Report the retained evidence locations and gaps to the user. After cleanup
check that the reported evidence still exists and is readable.

Report each task separately with task and PR links, branch and worktree or
their confirmed removal, verification and limitations, reviewed and published
head and review rounds, each optional workflow's latest status under
[Optional Workflows](optional-workflows.md#record-and-report), policy and merge
state, task state, and the exact pending decision or action. Use the states
`In progress`, `Waiting for user`, `Waiting for review/CI`, `Blocked`,
`Merged; cleanup pending`, and `Complete`, plus the calling workflow's
additions.

Mark `Complete` only after acceptance criteria, current verification and
reviews, actual merge, task closure, and confirmed local cleanup have all been
verified; the calling workflow defines task closure. Overall completion
requires every requested task to meet that condition.

## Follow-up candidates

Before cleanup, keep this task's follow-up candidates in a record outside the
worktree being removed; move or copy them first when needed.

After the per-task reports, including a stopping report, list the follow-up
candidates from all targets with duplicates merged. Give each its source task
or PR and review round or thread, evidence, the creation criterion it meets or
`none`, and a create-or-drop recommendation. Recommend create only when the
candidate meets at least one criterion:

- it reproduces under supported use of the changed behavior;
- it is an exploitable security vulnerability;
- the same finding class recurred at least twice across rounds or deliveries,
  shown by a `[premise P<n>]` entry or a cited earlier issue, PR, or record,
  and the candidate proposes a structural safeguard outside this task's scope:
  where it goes, first removing the mechanism behind the failure, otherwise a
  small safeguard near its cause, such as a type, boundary check, test, or lint
  rule, and how it would reject the observed case. When the `principles` index
  is installed, read its `principle-encode-lessons-in-structure` leaf in full
  to shape the proposal and name the principle on the line that gives the
  recommendation; the criterion holds without it, and it is never a
  prerequisite;
- the user asked for it.

Otherwise recommend drop, including theoretical edge cases and tests that only
pin current behavior. Ask which to create, and pass only approved candidates
with their evidence and source links to the calling workflow's create skill.
Pending candidates do not block `Complete`; report them as a separate open list.

## Compare review records

This optional, read-only pilot works on one private task directory from
either delivery workflow. From a checkout with Node.js 24, pass that
directory and its existing Risk Tier input file:

```sh
node skills/local/delivery-common/scripts/compare-review-records.mjs -- "$task" "$tier_input"
```

The private JSON output compares [checked local assignments](report-handoff.md#review-comparison-evidence)
with the heads and full reviewers in the tier input. A focused review can
complete without appearing in `fullReviews`. Round usage and limits come
from `resolve-tier-procedure.mjs`, including a round still in progress.
The pilot compares local usage and open dispositions with explicit counts
such as `Local/hosted rounds 2/0` and `Open dispositions 1` in `state.md`.
Each occurrence of a count must be a complete field. A second unreadable
or conflicting value leaves that comparison unknown.

For each stable disposition ID in `log.md`, the last entry wins. For example,
`[disposition D3] R1 CR1 closed` followed by `[disposition D3] reopened`
contributes one open item. The pilot understands standalone `open`,
`reopened` and `closed` with an original round and finding ID on the entry
or an earlier one. After an unreadable entry for that disposition, a
status alone cannot establish which finding it updates. A complete,
unambiguous reference is required again.
Free text, missing links, repeated findings across
rounds and conflicting evidence need human reconciliation. With incomplete
evidence, `confirmedOpen` counts known open items. `unknownCount` counts
checked finding IDs without a unique readable decision, including missing
rows. `unknownFindings` lists those IDs. Inspect `unknownLines` separately
for unclear log entries. Adding the two lists would double-count some
findings. A null total or an unknown comparison cannot confirm agreement.

The replay fixtures support deriving local assignments when the evidence
is present. They do not justify replacing manual transcription. Record
prose varies, a new head may still need review, and only the coordinator
can resolve judgments and verify hosted threads. The command neither
changes records nor determines approval or advancement.
