---
name: github-issue-delivery
description: Coordinate GitHub issues through isolated worktrees, a shared understanding and design preflight with docs drafted by workers and asked by the coordinator, implementation, local reviews, PR Codex review and fixes, approved merge, and local cleanup. Use when the user requests this full delivery workflow for one or more issues; resume unfinished deliveries without repeating completed operations.
---

# GitHub Issue Delivery

Deliver each requested issue through the following workflow. Compose the existing
skills; keep their operational details and approval rules in those skills.
Issue numbers in an example or a discussion about this skill are not work orders.

```text
Claude Code: /github-issue-delivery 12 36 56 60
Codex:       $github-issue-delivery 12 36 56 60
```

## Scope and Authorization

Use the current repository and explicitly requested issues. Read each
component skill that this workflow runs itself when its phase starts; after
context compaction, reread only the section of the current step. Delegate each
component-skill call after implementation under
[Phase Delegation](../delivery-common/references/phase-delegation.md) instead
of reading that skill. Read delivery-common's references by its
[Phase sections](../delivery-common/SKILL.md#phase-sections). Call the
component skills under
[Delegated Authorization](../delivery-common/SKILL.md#delegated-authorization);
the exact target is the issue, branch, and worktree. An explicit user request
for this full workflow selects its delegated shared understanding, preflight,
local review, and PR-cycle phases; their instructions recognize this caller.
Automatic discovery or a reference to this file does not select those phases.
If authorization is missing, prepare the concrete result and request only the
approval needed for the next operation.

The workflow includes the selected local review passes and PR publication. When
the hosted request is due, it also runs the Codex review and writeback cycle.
It requires explicit confirmation for the specific PR merge and for the exact
local cleanup resources, combined only where Delivery Completion's Merge confirmation allows. Preserve all
applicable dependency, history-rewrite, remote-write, and user-change protections.

## Prepare and Coordinate

1. Resolve issue numbers, repository instructions, dirty state, and existing
   worktrees/PRs. Require at least one actual issue target. Check component
   skills and identify available local reviewers, including
   `change-security-review`. The normal installation is `base,github`. The
   `base` profile supplies the preflight and review skills. Apply
   [Missing Prerequisites](../delivery-common/SKILL.md#missing-prerequisites)
   when an affected target's phase requires an unavailable skill.
2. Use `github-issue-start` with the per-issue workflow below as its
   implementation brief, under
   [Worker Dialogue](../delivery-common/references/worker-dialogue.md)'s Assign
   the worker.
3. Follow Worker Dialogue for each issue's shared understanding and preflight.
4. Keep a progress record per issue under
   [Delivery Completion](../delivery-common/references/completion.md) with the
   task key `issue-<number>`, adding the hosted review round count and the PR
   trigger and thread identifiers. Log each Codex trigger post as an external
   action under [Delivery trigger intent](../github-pr-review-request/references/codex.md#delivery-trigger-intent).
   After `github-issue-start`'s initial fetch, fetch an issue only with
   `gh issue view <number> --repo <host>/<owner>/<repo> --json` for the
   resolved host and repository and the fields the step needs, such as
   `state,stateReason`.

On resume, follow Delivery Completion's Resume with GitHub state. Use it to
select the earliest incomplete phase. Stop and report the recorded branch
unless it is a **safe branch name** before running
any command with it: run `node <script> -- '<branch>'`, where `<script>` is
[`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs)
resolved from this skill's directory, and continue only on exit 0. Write a name
into this or any command only when it uses solely ASCII letters, digits, `/`,
`.`, `_`, and `-`; any other name is not safe, without running the check.
Preserve successful writebacks. For a hosted resume, pass the verified phase,
PR, trigger, review and publication records to the cycle. The cycle
reconciles the trigger only while the request or review wait is pending.
For an already merged PR, resume at [Verify the merged record](#verify-the-merged-record).

Throughout an active delivery, apply [Reuse a hosted review result](../github-pr-review-request/references/codex.md#reuse-a-hosted-review-result)
before relying on any actual hosted round, including direct resume at merge
confirmation, the pre-merge recheck, and verification of a merged record.
This read-only check preserves settled dispositions. A verified skip has no
hosted result of its own and uses the local evidence in step 3.

## Per-Issue Workflow

### 1. Preflight, implement, and verify

Use `design-preflight-with-docs` for this issue, drafted by the worker and asked
by the coordinator under Worker Dialogue, then implement and verify under its
[Preflight and implementation](../delivery-common/references/worker-dialogue.md#preflight-and-implementation).

### 2. Run local reviews and verify fixes

Run the local reviews the
[Risk Tier](../delivery-common/references/risk-tier.md#tier-procedure) selects
under [Local Review](../delivery-common/references/local-review.md): the initial
full review, Assess findings, and Repeat and advance.
For any unavailable reviewer required by the target's current procedure,
including one newly selected after implementation, apply
[Missing Prerequisites](../delivery-common/SKILL.md#missing-prerequisites).
Complete the required review coverage under
[Repeat and advance](../delivery-common/references/local-review.md#repeat-and-advance)
before publication.

### 3. Publish and decide whether to request hosted review

Coordinate publication and show the decision summary under Delivery
Completion's Before publication.
Delegate initial publication to a fresh agent running `github-pr-publish` for
the exact branch and worktree under
[Phase Delegation](../delivery-common/references/phase-delegation.md).
Reuse verified publication on resume. Independently read the PR's remote source
head, check the publish report, and match that head to verified local coverage
under [After publication](../delivery-common/references/completion.md#after-publication).

**Before each new hosted request**, including one due after material fixes, use
the verified publication and the completed local review gate. Read the current
PR from its base repository for the base and head repositories, refs and commit
IDs. Use the same decision on first publication, reuse, resume and before merge.

1. Keep the designated hosted reviewer (Codex for this cycle). If the user or
   applicable trusted repository instructions require hosted review every time,
   send the request. For example, the base repository's `AGENTS.md` can say
   “Always request hosted review during GitHub issue delivery.”
2. Otherwise recheck the relevant local review reports against their recorded
   hashes and assignments. Match the designated reviewer to the local report's
   checked `Provider` field, including when `Model` is `unknown`. Skip only if
   the base and head repositories/refs match the reviewed target and that family
   covered the entire PR diff at the published head, directly or through completed
   [focused follow-ups](../delivery-common/references/local-review.md#focused-follow-up)
   covering every intervening delta since its full review.

   To verify the scope, get two diffs from the verified GitHub host and base
   repository with `Accept: application/vnd.github.diff`. Read
   `GET /repos/{owner}/{repo}/pulls/{number}` for **this PR**, and
   `GET /repos/{owner}/{repo}/compare/{reviewed-merge-base}...{published-head}`
   for the reviewed scope, using full SHAs and confirming the first commit is
   an ancestor of the second. Require successful reads and byte-for-byte equality.
   Check completeness: the file/addition/deletion totals from the raw diff
   (`git apply --numstat -z`) must match the unrestricted local diff of those
   two commits and the PR's `changed_files`, `additions` and `deletions`.
   Recheck the PR identity, refs, SHAs and totals after reading the diff.
   A moved base tip can still yield the same [PR diff](https://docs.github.com/en/pull-requests/reference/pull-requests#differences-between-commits-on-compare-and-pull-request-pages).
   On retargeting, different diff bytes, binary, omitted, truncated or otherwise
   unconfirmed content, or missing family coverage, send to the designated reviewer.
   Reassess any affected local review or merge requirements separately.
3. Record the decision, PR, base repository/ref and tip, published head,
   designated provider and reason. For a request bind it to the next hosted round;
   for a skip record the checked local evidence, immutable diff endpoints,
   matching diff digest and totals. A skip consumes zero hosted rounds.
   Preserve actual earlier rounds and their thread dispositions. On resume and
   before merge, recheck the current PR comparison, head, evidence and
   always-hosted instruction before relying on this decision. Resume an existing
   trigger intent, review, fix or Writeback through its recorded cycle before
   deciding on any new request.

For a skip, continue to the advancement check below. For a request, delegate
`github-pr-codex-review-cycle` for the exact issue branch/worktree to the
issue's worker under Phase Delegation.
Pass the verified publication and recorded request decision for this PR, head,
provider and round to enter at the request step. A resumed cycle that lacks
this decision and has no trigger intent returns to this coordinator: reconcile
any publication first, publish only if pending, then decide before dispatch.
Honor the cycle's actual-review completion criteria and Prepare -> publish ->
confirm remote head -> Writeback ordering. Pass earlier dispositions as paths.
When Prepare has findings, the worker returns them, and the coordinator
assesses them with Local Review's Assess findings before the worker publishes
only the settled dispositions.

The cycle's Final Report is in the worker's full report; open it for the Not
applied items.

After the cycle returns, record its Final Report's Not applied items in the
progress record and add their self-closures to the list under Local Review's
Assess findings. On resume, for each recorded hosted round, recover any
disposition missing from the progress record from the PR's review threads,
including resolved ones, before advancing, and add its self-closures to the
list; report history that cannot be recovered as a blocker to a complete
decision summary. Record the returned status, PR, published head, reviewed head,
dispositions, and unresolved items.

If hosted follow-up changed the implementation, return to the local review phase
for focused follow-up or a full review under Local Review's Repeat and advance.
When a material or uncertain delta since the last hosted-reviewed head would
require a fresh review under Local Review's Triage, apply the same decision
above to the new published head. Send requests only within the Risk Tier's
round limit, reusing the existing PR. For a non-material delta, record the last
hosted-reviewed head and why local follow-up suffices. If there has only been a
skip, any new published head needs its own decision.

Advance under Delivery Completion's After publication when the published head
has completed hosted review, a verified skip, or the recorded non-material
delta above. Verify and publish worthwhile fixes and require remaining thread
dispositions to clearly close them.

### 4. Confirm and perform the merge

Check and present the merge under Delivery Completion's Merge confirmation,
adding the hosted review outcome or verified skip and any remaining review
threads. When it combines the confirmations, have a fresh agent use
`github-worktree-cleanup`'s caller preview for the cleanup targets under Phase Delegation.

#### GitHub merge comment

Prepare one PR conversation comment for every merge method. Build it from the checked
review reports, settled dispositions, and verification evidence. Keep the
private decision summary in the delivery record and user conversation.

- Give the full verified source commit SHA. Name each check and its result in
  public terms, distinguishing exercised behavior from indirect evidence and
  skipped checks. When nothing ran, state the reason.
- For each reviewer give the role, provider/model (including `unknown`), and
  actual rounds, including hosted rounds. Identify a skipped hosted review
  as skipped. Summarize rounds, findings, and material counts per reviewer.
  In each reviewer's table include round, finding ID, original severity and
  tag, a safe short title, disposition, and duplicate-of when applicable.
  Use the recorded assessments and outcomes (e.g. material/fixed, minor,
  rejected, superseded, follow-up). Preserve distinct rounds and duplicates.
- Classify security findings by content across all reviewers. Publish only
  counts by recorded severity. Keep unscored deferred candidates in the
  private decision summary, outside every public count and row. Limit
  reviewer tables, totals, material counts and duplicate references to
  ordinary findings.
  Review **every field** against the repository's disclosure policy. Use
  public descriptions of checks and findings, with Markdown metacharacters
  escaped as needed. Keep raw logs, local absolute paths, evidence paths,
  private denylist results, secret values and identifying details private.
  Hold for correction if a safe, accurate comment cannot be prepared.

Show the exact complete outgoing body alongside the target PR, head and merge
method. Ask for one explicit confirmation covering posting that body **and**
merging that PR. Apply the existing cleanup confirmation rules independently.
Publication approval, or a reply approving only the merge, leaves the comment
unapproved and the merge pending.

After approval recheck the target and head. Record the comment intent under
[Progress record](../delivery-common/references/completion.md#progress-record),
including the approved body or its digest, then post on that PR. Read back
the comment ID, PR, author and exact body, and record the outcome. On resume
apply [Resume](../delivery-common/references/completion.md#resume) to a
pending post. Require the exact approved body in addition to the recorded
identity. Reuse the single verified comment. If posting failed or its outcome
cannot be determined, hold the merge. An ambiguous match also holds a retry.

If the head changes after posting, verify the new head and repeat the merge
confirmation with the complete updated body and the existing comment ID.
Obtain fresh approval to **edit that same comment and merge**. Before editing,
verify its PR, author, ID and previously recorded body; record an edit intent
with its old and approved new body digests. On resume reconcile the edit
against that ID and its current body. Hold on an unexpected body, missing
comment or uncertain outcome. Verify the approved edit before merging. A
change of body on the same head also needs approval of the revised preview.
Recheck the posted comment and merge gates, then merge with the approved
method, passing the approved SHA as the expected source head.

#### Verify the merged record

If GitHub reports the PR already merged, including a merge by someone else,
verify the repository, PR, target ref, merge commit and actual merged change
against the reviewed source SHA and verification evidence. Allow for squash
or rebase changing commit IDs. If the merged changes differ or the match
cannot be established, report the gap and keep the record pending.

Read back the recorded comment on that PR. Reconcile any pending comment
intent under [GitHub merge comment](#github-merge-comment). Reuse a single
verified comment for the merged change. A missing recorded ID, unexpected
edit, stale head in the comment, or ambiguous posting history needs
reconciliation before any write. When there is no existing record or pending
write, confirm its absence on the PR, show the complete safe comment for the
verified change, and request explicit approval **only to post that comment**.
Following approval, record the intent, post and verify the comment as above.
An independent merge or earlier approval to merge does not authorize this
post. Keep the missing record open until verified.

### 5. Confirm cleanup and verify completion

Delegate `github-worktree-cleanup` for this issue's branch and worktree to a
fresh agent under Phase Delegation. Pass the verified merge evidence. Let it
inspect runtime resources, return the exact targets including any remote branch
it proposes for the coordinator to confirm with the user, and perform its
safety checks. Pass a combined confirmation only as Delivery
Completion's Merge confirmation allows; otherwise a merge confirmation alone
does not approve cleanup. Preserve a dirty, busy, or otherwise unsafe
worktree and report the blocker.

Verify the PR is merged, check its [merged record](#verify-the-merged-record)
and confirm the approved local targets are gone. Read the issue state and
report whether it actually closed; do not silently close, label, or
comment on it. An open issue or unfinished cleanup remains an open item rather
than a fully completed issue delivery.

## Bounds and Handoffs

Hosted-fix follow-ups use the same local review budget.
Hosted Codex review rounds per issue follow the Risk Tier's Tier procedure
across this delivery, including resumes. A hosted round requires actual output. Apply
Delivery Completion's Bounds, adding a hosted limit reached with required work
remaining as a stop condition. At a hosted limit, include the remaining-findings
classification from Local Review's Assess findings. Ask before extending the
hosted budget or retrying a timed-out external review; do not repeatedly post
triggers.

Use the cycle's bounded waiting rules. A cycle failure is a publication failure.

Report each issue, mark it `Complete`, and list follow-up candidates under
Delivery Completion. Task closure is the issue's actual closed state, and the
create skill is `github-issue-create`.
