# Where can a PR review start and stop?

[日本語](pr-review-lifecycle.ja.md) · [Skill composition](skill-composition.md) · [Task context](task-context.md)

A reply succeeded on thread 24. Resolution failed. Before the retry a
person objects to the fix. The PR head is unchanged. **Keep the receipt
for the reply and reopen the assessment.** A receipt proves an action
happened. It cannot show that the discussion is still settled.

Share the questions a caller must answer at each step. Keep repository
identity and thread operations in service guides, and the meaning of a
review result in reviewer guides. This comparison (#613) proposes no new
public call or permission. The linked skills govern actual use.

## Choose the starting point

- **Explain thread 24.** Start at collection. For existing GitHub AI feedback,
  use [Follow-up](../skills/local/github-pr-ai-review-followup/SKILL.md)
  to identify the latest relevant Codex or Copilot feedback. Verify the
  requested thread and stop on ambiguity. A cycle handoff restricts selection
  to its verified items. No new request, file edits or posts.
- **Reply only.** Start with the prepared record or reconstruct it from
  read-only evidence. Check the published evidence and current thread.
  An approved reply to the AI item leaves the thread open. Resolution
  needs its own authority. A local fix alone ends at verification and preview.
- **Assess a human comment.** A user can explicitly name
  [`pr-review`](../skills/local/pr-review/SKILL.md) to assess the PR locally
  on either service, including discussion state. It neither submits a review
  nor acts on the thread. The four GitHub calls do not handle human review
  sweeps. A disputed AI item stays open for a human decision.
- **Wait or run a round.** A wait only reads. A Codex cycle can request a
  review, wait for output and act within its grant. A request alone ends
  with separate outcomes for the selected recipients.

## What would satisfy a wait?

These are three different questions a caller could ask. Only the GitHub
Codex cycle implements a dedicated completion wait here. On a timeout,
missing evidence or a moved head, report the last observation and the gap.
Recheck the target before continuing. Silence proves none of the following.

| Wanted result | Minimum evidence to return | Still unknown |
| --- | --- | --- |
| A new comment | A new comment ID since a recorded baseline on the target PR or thread, matching any requested author. | Whether a specific review finished or anyone approved. |
| A particular review | Output by the selected reviewer for this PR and full head, tied to the intended round. | Whether the reviewer approved or all policies pass. |
| Approval | A current approving decision by the required reviewer or group, valid for the target under its policy. Recheck after new commits. | Whether all discussions are settled and the user allows merge. |

| Service and reviewer | Evidence the current procedures use | Limit |
| --- | --- | --- |
| GitHub, [Codex](../skills/local/github-pr-review-request/references/codex.md) | An eligible `eyes` reaction on the exact trigger acknowledges receipt. The [cycle](../skills/local/github-pr-codex-review-cycle/SKILL.md) checks the bot and a post-trigger summary update with `code_review.status` completed and matching full `commit_sha`. | Only if the post-trigger marker is absent or unparseable can a verified later submitted review on that SHA substitute. A readable running or wrong-head marker keeps the wait open. A completed no-findings result still needs a final state check. |
| GitHub, [Copilot](../skills/local/github-pr-review-request/references/copilot.md) | Requested-reviewer membership confirms a request. Existing identifiable feedback can enter Follow-up. | No completion wait here. Disappearance from the pending list proves neither completion nor failure. |
| [GitHub](../skills/local/github-common/references/pr-review.md), human | Read comments, submitted reviews, review decision and thread resolution separately. | No human request or completion wait in these calls. A comment alone gives no head-bound verdict. |
| [Azure DevOps](../skills/local/azure-devops-common/references/pr-review.md), human | Read discussions, reviewers and [required policies](../skills/local/azure-devops-common/references/merge-and-state.md). Verify the live source ref. | A vote alone cannot identify a particular review round. No human wait or automated reply here. [Azure delivery](../skills/local/azure-devops-common/references/task-delivery.md) has no hosted AI cycle. |

## Who resumes each step?

Bind the service, host or organization and project, repositories, refs, PR
and full source and target commits. Keep the reviewed head distinct from
a later published fix. Preserve each attempt and receipt with its target and
authority. On interruption reconcile before writing. Never repeat a successful
or uncertain write. The caller retains ordering across PRs.

| Step | Caller and permission | Evidence and stopping point | Recovery owner |
| --- | --- | --- | --- |
| Request | Named Request or authorized combined workflow or cycle, selected recipients only | Open PR at the expected head. Return each receipt, failure, unknown or unattempted recipient. | Request reconciles each send using the reviewer guide. The combined caller holds the next PR on partial success. |
| Wait | Cycle, read only | Check the trigger and completion evidence above. Stop at the bound or on drift. | Cycle resumes the original wait. User decides on extension or explicit retry. |
| Collect | Cycle or standalone Follow-up, read only | Match author, PR, review, comment, thread and revision. For cycle findings verify parent review and original commit where supplied. Hold incomplete associations. | Collector refreshes thread-aware evidence. |
| Assess | Prepare or local assessor, inspect only | Compare the diff and merge base, record disposition and supporting evidence. Leave disputes open. | Prepare revisits stale decisions. Delivery coordinator settles findings in delivery. |
| Repair | Prepare, only within approved local scope | Apply warranted fixes and identify changed files. No publication. | Prepare rechecks prior changes and returns out-of-scope decisions. |
| Verify | Prepare, permitted checks | Tie required results to the actual fix. Failed or missing checks block publication. | Prepare reruns affected checks on changed inputs. |
| Publish | Authorized publisher or cycle, scoped commit and ordinary push | Verify the remote PR and fixed head. Keep fixes pending until confirmed. | Publisher reconciles uncertain pushes against the original target. |
| Reply | Writeback, authorized reply only | Recheck prepared item, safe text, current thread and any published fix. Verify reply ID. | Writeback reconciles by PR, head, thread and action. |
| Resolve | Writeback, separate authority for a clearly settled item | Recheck discussion and verify closure. Keep confirmed replies even on failure. | Writeback holds unknown outcomes. Return changed decisions to Prepare before any retry. |
| Decide another round | [GitHub delivery](../skills/local/github-common/references/task-delivery.md), separate request decision | Only actual output spends a round. Recheck local coverage, delta, hosted requirement and budget. Stop at the limit. | Coordinator reassesses material or uncertain fixes and asks the user for extensions. The cycle ends after one round. |

## Which calls should remain public?

Revisit the [four calls from #608](skill-composition.md#what-can-a-review-caller-reuse-608)
using [#609's roles](skill-composition.md#testing-the-six-roles). Keep all
four. The following changes are alternatives for future evaluation only.

| Current call and benefit | Useful split and remaining gap | Before migrating |
| --- | --- | --- |
| [`github-pr-review-request`](../skills/local/github-pr-review-request/SKILL.md), named or delegated capability. Receipts work on an existing PR. | Keep the two reviewer procedures behind the call. A service-neutral name would imply unsupported Azure requests. | Require equivalent target checks, authority and per-recipient recovery on another service first. |
| [`github-pr-publish-and-ai-review-request`](../skills/local/github-pr-publish-and-ai-review-request/SKILL.md), named workflow. Holds later PRs. | Explicit Publish then Request can reuse a publication, but callers inherit ordering and reconciliation. | Before retiring it, migrate callers and in-flight receipts and verify interrupted batches, including forks. |
| [`github-pr-ai-review-followup`](../skills/local/github-pr-ai-review-followup/SKILL.md), task or delegated capability. Prepare is useful alone. | Share read-only assessment criteria. Human replies and resolution would require a different grant and thread evidence. | Prove that separate callers preserve previews, publication checks and each write's authority through a late objection. |
| [`github-pr-codex-review-cycle`](../skills/local/github-pr-codex-review-cycle/SKILL.md), named or delivery workflow. Owns one verified round. | A read-only wait could serve other callers. No equivalent Copilot or human completion contract is established. | Require a second caller and verify reviewer-specific matching, deadlines and round accounting before extracting the wait. |

Any public change needs separate approval, caller and profile checks,
and a way to restore the original calls without repeating prior actions.

## What did the replay show?

Run `node --test --test-name-pattern="PR review recovery" setup/test/skills-wiring-pr.test.mjs`.
The [two-PR replay](../setup/test/fixtures/pr-planning.md#replay-interrupted-review-work-608)
checks attempted actions before supplying responses on both routes, with and
without a fork. PR 1's uncertain trigger held PR 2. Acknowledgement alone
and review 23 for the original head after the tip moved spent no round.
After reply 25, objection 26 held resolution even when an older snapshot
followed. The control with confirmed absence retried only the failed resolution.

The [fixture](../setup/test/fixtures/pr-review.mjs) takes checked identities,
timing, approvals and the meaning of the objection as inputs. It tests the
caller's decisions across serialized returns. It does not observe an agent,
live service, Azure write or human intent.
