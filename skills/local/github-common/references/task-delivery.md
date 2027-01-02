# GitHub Task Delivery

Use only within `task-delivery`, or the `delivery` workflow of
`agent-workflow`, for GitHub issues. Keep the common workflow
and its safe branch name check throughout.

## Prepare and Coordinate

Keep the progress record with the
task key `issue-<number>`, adding the hosted review round count and the PR
trigger and thread identifiers. Read `github-pr-review-request` → `references/codex.md` for the two
hosted procedures below. Stop if unavailable. Log each Codex trigger post as an external
action under **Delivery trigger intent**.
After `task-start`'s initial fetch, fetch an issue only with
`gh issue view <number> --repo <host>/<owner>/<repo> --json` for the
resolved host and repository and the fields the step needs, such as
`state,stateReason`.

On resume, use GitHub state.
Preserve successful writebacks. For a hosted resume, pass the verified phase,
PR, trigger, review and publication records to the cycle. The cycle
reconciles the trigger only while the request or review wait is pending.
For an already merged PR, resume at [Verify the merged record](#verify-the-merged-record).

Throughout an active delivery, apply **Reuse a hosted review result**
before relying on any actual hosted round, including direct resume at merge
confirmation, the pre-merge recheck, and verification of a merged record.
This read-only check preserves settled dispositions. A verified skip has no
hosted result of its own and uses the local evidence in step 3.

## 3. Publish and decide whether to request hosted review

Apply [Verification screenshots](#verification-screenshots) before dispatch
and reconcile them before relying on any publication.
Use the shared publication step before the following decision.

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
   focused follow-ups under Local Review
   covering every intervening delta since its full review.

   For every scope comparison above, including after fixes, on resume and
   before merge, run [compare-pr-diff.mjs](../scripts/compare-pr-diff.mjs)
   from the verified task worktree. Resolve the script from github-common.
   Pass the verified GitHub host and PR number, the reviewed repositories
   (`owner/repo`) and refs, the recorded merge-base and the published head.
   Apply the calling workflow's safe branch name check to both refs before using them.

   ```text
   node "<script>" -- '<host>' '<base-repo>' '<number>' '<base-ref>' '<head-repo>' '<head-ref>' '<reviewed-merge-base>' '<published-head>'
   ```

   The helper reads two diffs from the verified GitHub host and base
   repository with `Accept: application/vnd.github.diff` using
   `GET /repos/{owner}/{repo}/pulls/{number}` for **this PR**, and
   `GET /repos/{owner}/{repo}/compare/{reviewed-merge-base}...{published-head}`
   for the reviewed scope, using full SHAs and confirming the first commit is
   an ancestor of the second. Require both reads to succeed. Compare each
   response independently with the complete local patch. Require byte-for-byte
   equality except for the lengths of verified object ID prefixes on file
   header `index` lines and the text after the second `@@` of hunk headers.
   Each old and new ID must match the corresponding full local ID. Hunk line
   ranges, hunk lines, modes and end-of-file markers must match exactly.
   The file/addition/deletion totals from each raw diff
   (`git apply --numstat -z`) must match the unrestricted local diff of those
   two commits and the PR's `changed_files`, `additions` and `deletions`.
   It rechecks the PR identity, refs, SHAs and totals after reading the diff.
   A change during the reads leaves the comparison unconfirmed.
   A moved base tip can still yield the same [PR diff](https://docs.github.com/en/pull-requests/reference/pull-requests#differences-between-commits-on-compare-and-pull-request-pages).
   Use only a successful exit and its JSON evidence for this target
   (including the observed base tip, full endpoints, totals and SHA-256
   digests of the raw PR and compare responses, `sha256` and `compareSha256`).
   Missing evidence or a failed run leaves the comparison unconfirmed.
   The helper only reads and compares. The coordinator decides whether to request review.
   On retargeting, a patch mismatch, binary, omitted, truncated or otherwise
   unconfirmed content, or missing family coverage, send to the designated reviewer.
   Reassess any affected local review or merge requirements separately.
3. Record the decision, PR, base repository/ref and tip, published head,
   designated provider and reason. For a request bind it to the next hosted round;
   for a skip record the checked local evidence, immutable diff endpoints,
   both raw response digests and totals. A skip consumes zero hosted rounds.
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

### Verification screenshots

Before publication inspect each candidate from the checked verification
record for sensitive content, including metadata. Exclude anything unsafe
or unverified. Match each file to its tested input, including the before
revision for comparisons. Proactively show the user eligible screenshots
and their exact destination (host, base and head repositories and refs,
revision, PR if known). Ask for explicit approval per image and
destination, separately from PR approval. Never infer consent or use paths
from PR or issue text. Keep denied files private. Report missing, unsafe,
stale or unavailable evidence and why. For optional images known unavailable
before transmission, proceed with the safe summary. Missing required proof
stops delivery.

For a new PR only, pass the publication agent the actual approvals and a
single private selection file under the task's records with its SHA-256.
Use the same path across attempts. Omit it when nothing is approved.
The JSON object has `host`, `baseRepo`, `baseRef`, `headRepo`, `headRef`,
`head` (full source SHA) and `images` in display order. Use canonical
`owner/repo` names. Each image has `role` (unique `Before 1`, `After 1`,
`Screenshot 2`, etc.), absolute real `path`, `sha256` of the approved bytes
and `approved: true`. Keep comparison pairs together. Record these bindings
and the verification report hash privately. A changed binding needs a new
decision. Never commit evidence or send it to another host.

Before first recording any role and asset ID, including partial results or
recovery of an interrupted create, require a single error-free GraphQL
snapshot of the original body. Match the exact PR URL and number, author
against the acting identity, repositories, refs, head SHA, expected draft
and appended references. Require `lastEditedAt` explicitly `null`. Stop if
any proof is missing or the body has been edited. Never establish the
initial mapping from a later unverified version.

After creation, on reuse, resume, every published head and both merge checks,
read the verified PR body and compare each recorded role and GitHub asset
reference with its exact published Markdown, revision and private evidence.
Do not fetch links in the body. Stop and report missing, stale or conflicting
published references. Never treat old images as proof for a new head.
Reconcile every outstanding intent under Delivery Completion's Resume before
retrying. Preserve successes even on nonzero exit. A missing reference alone
does not prove an upload was never sent. Never repeat a create or resend an
uncertain or successful upload. Only continue after partial success when
the remaining images are optional and demonstrably unsent, all other checks
pass and the intact body accurately describes the subset. Report the gap,
never a complete comparison. Otherwise stop for reconciliation.

For existing PRs the coordinator alone handles proposed corrections. Require
the same atomic edit safeguards as for the summary and separate approval for
any new upload. `gh pr edit --attach` alone gives no such guarantee, even
without a body flag. If unavailable or conflicting, stop and show the proposed
change without overwriting content or posting a comment.

## 4. Confirm and perform the merge

Check and present the merge under Delivery Completion's Merge confirmation,
adding the hosted review outcome or verified skip and any remaining review
threads.

### GitHub merge comment

For every merge method, prepare one PR conversation comment using
Review decisions from task-delivery, including
local and hosted rounds. Follow its **Post and verify** procedure. Keep the
reviewer's existing round, ID, severity, tag, title, disposition and duplicate-of
columns when adding the source evidence and deciding reason.
Pass the approved SHA as the expected source head when merging.

### Verify the merged record

Apply Review decisions’ Already merged rule
before cleanup, including when someone else merged the PR.

## 5. Confirm cleanup and verify completion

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
