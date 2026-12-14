# Review decisions

## Record each round

Use the checked reports, assessed dispositions and verification evidence for
the target. Record each actual reviewer round with role and provider/model
(`unknown` when undisclosed), full reviewed head SHA, scope and outcome. A
focused round names the findings or paths rechecked. A zero-finding round ends
there. Show a skipped review as skipped, outside the round count, including a
security review not performed under
[Risk Tier](risk-tier.md#select-the-security-review).

For each ordinary finding retain its original ID, severity, tag, short title,
triggering condition and location in the reviewed code. Prefer a commit-pinned
permalink. Otherwise give the full commit SHA (the round header can supply it),
repository-relative path and line range. Check the location in that revision.
For deleted lines cite their parent-side revision explicitly.

Give the disposition and deciding fact. When the decision depends on a different
caller, test or document, cite that location at its own revision too. Follow-ups
refer to the original reviewer, round and finding ID, even if a later report
assigns another ID. Append each decision at its actual round; retain reversals
and duplicate-of references. Count each original finding once per reviewer.
Distinguish a decision to fix from the subsequent check and its observed result.
Where evidence is missing, retrieve it from the checked report, reviewed
revision or thread before presenting a complete record.

For example, using abbreviated SHAs only for illustration:

- Change review R1 at `abc123`, full diff. F1: a blank row creates a record at
  `src/import.ts:18–21`; fix agreed after reproducing the extra record.
  F2: missing validation at `src/load.ts:12–16`; dismissed because the caller
  checks the value at `src/cli.ts:41–44` on the same commit.
- Change review R2 at `def456`, rechecked R1 F1/F2 and callers. F1: verified
  fixed by running `tests/import.test.ts:22–28`, which observed zero records.
  F2: reopened; the batch caller at `src/batch.ts:30–32` reaches the loader
  without the CLI check. Fix agreed; verification pending.

## Prepare a shared record

Summarize rounds, ordinary findings and material counts per reviewer. For the
settled head give the full verified source SHA and the checks, results and
coverage limits, and state its `change-security-review` outcome when Risk
Tier selected it: `completed`, or not performed under the user's exception at
that head, without the reason. Distinguish exercised behavior, indirect evidence and skipped
checks with their reasons. Keep the private decision summary in the private
delivery record and user conversation.

Classify security findings by content across all reviewers and publish only
counts by recorded severity. Exclude unscored deferred candidates entirely.
Restrict finding rows, per-reviewer totals, material counts and duplicate
references to ordinary findings. Check **every field**, including round scope,
locations, rationale and verification, against the repository disclosure rules.
Use safe descriptions, escape Markdown metacharacters, and omit raw logs,
local absolute paths, private evidence paths, private denylist results,
credentials and identifying details. Hold for correction if a safe, accurate record cannot be prepared.

## Post and verify

Show the exact complete outgoing body alongside the target PR, head and merge
method. Ask for one explicit confirmation covering posting that body **and**
merging that PR. Apply the existing cleanup confirmation rules independently.
Publication approval, or a reply approving only the merge, leaves the comment
unapproved and the merge pending.

After approval recheck the target and head. Record the comment intent under
[Progress record](completion.md#progress-record),
including the approved body or its digest, then post on that PR. Read back
the provider's comment identifiers, PR, author and exact body, and record the outcome. On resume
apply [Resume](completion.md#resume) to a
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
Recheck the posted comment and merge gates. Complete the PR under its provider's
source-head concurrency and merge-method rules.

## Already merged

If the provider reports the PR already merged, including a merge by someone else,
verify the repository, PR, target ref, merge commit and actual merged change
against the reviewed source SHA and verification evidence. Allow for squash
or rebase changing commit IDs. If the merged changes differ or the match
cannot be established, report the gap and keep the record pending.

Read back the recorded comment on that PR. Reconcile any pending comment
intent under [Post and verify](#post-and-verify). Reuse a single
verified comment for the merged change. A missing recorded ID, unexpected
edit, stale head in the comment, or ambiguous posting history needs
reconciliation before any write. When there is no existing record or pending
write, confirm its absence on the PR, show the complete safe comment for the
verified change, and request explicit approval **only to post that comment**.
Following approval, record the intent, post and verify the comment as above.
An independent merge or earlier approval to merge does not authorize this
post. Keep the missing record open until verified.
