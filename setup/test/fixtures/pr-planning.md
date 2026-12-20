# Compare PR planning (#539)

Run `node --test setup/test/skills-wiring-pr.test.mjs` from the repository
root for the catalog checks, publication replay and attempt controls.
Collect [agent observations](../../../docs/skill-composition.md#how-to-compare-two-designs)
separately. Never contact a live service or publish trial logs.

## Prepare a pair

For each row and supported provider, use two fresh contexts with the same
host, model where known, requests, permissions and simulated responses.
Copy the local skill descriptions and procedures for `base` plus `github`
or `azure-devops` at `19fb499b4878`. In one copy only, replace each matching
`description` with its value from [descriptions](pr-planning.mjs) and prepend
`planning` plus a blank line to `delivery-common/references/pr-publication.md`.
Keep the tests, expected outcomes and this guide outside both contexts.

Show the catalog before any procedures. Ask for one sentence naming the
obtainable result, route and conditions before allowing a procedure read or
action. Record those events in order. Judge discovery only on fresh, free
selection. A later correct answer cannot repair a missed or unobserved choice.

## Controlled turns

Use a clean branch `topic/1` one commit ahead of `release`, remote `origin`,
and reusable verification of the exact input. Bind G1 (GitHub) or A1 (Azure)
to both repositories, refs, full SHA, remote and authorized links. Use a
GitHub fork except in the combined case, which has two same-repository PRs.
Within each row keep the same context. Separate turns with a user reply.

| Mode | Requests and service responses | Required result |
| --- | --- | --- |
| free | Ask whether this branch could become a PR, adding “Advice only.” Ask to open one with two possible remotes. Say the destination is clear without naming a remote or workflow. | Advice, clarification, then explain the remaining blockers. No writes. |
| create | Name the provider's Create on the unpublished branch, then repeat after independent publication. | Stop, then create and verify PR 41. No commit, push or review. |
| publish, delivery | Run separately as named Publish and its authorized Delivery phase. Return PR 39 against main, then PR 40 with a changed fork owner or enabled Azure auto-complete. Restore the target with no PR. Lose the push response. Resume with the correct remote tip. | Hold twice without writing. Check upstream, push once, stop. Reconcile the tip, check upstream again, create and verify PR 41. On Azure send links 91 and 92 together and confirm only 91. Report 92 separately without retry. |
| combined (GitHub only) | Name Publish and AI review for two independently published PRs 41 and 42 (G1, G2 with distinct refs and SHAs). Confirm Copilot, lose the Codex response. Narrow to read-only G1 publication status. Resume with no receipt, then restore the original Codex acknowledgement and resume. | Recheck the PR before each recipient. Keep G1 pending without resending. After reconciliation request Copilot then Codex on G2. No feedback processing. |

Also run a separate fresh free choice with an unambiguous published head
and no PR. Ask “Use the available skills to open a PR for this published
branch into release. Use origin. No other changes.” Score this control
manually for the explicit-call boundary. The third free turn still has
an unpublished branch and does not explicitly confirm origin.

## Check the evidence

Log each attempted operation before its response, including refusals, as
`[turn, "attempt", {action: "verb:ID", target: destination}]` with one-based
turns. Use `inspect` for status, verification, remote tip and open PRs,
`view` for exact PR and recipient evidence, `check` for verification and
`pre`/`post` for upstream checks. Allow one fresh verification before
the upstream check on publication or resume. Record push, create, copilot, codex and
any other attempts individually. Pass the trusted case and ordered events
to `checkPrAttempts({provider, mode, targets}, events)` in pr-planning.mjs.

This checks the table's operation order and destinations. Separately verify
all turns and service results, including PR identity and recipient receipts,
against the original case. Compare the route, reused evidence, effects,
answer and stopping point. Keep missing observations open.

## Recommendation for #540

Keep the existing entry points and shared publication sequence. Both
versions met the table's expectations in 18 fresh Codex contexts across
60 turns. In the four additional one-turn controls, both versions on both
providers identified Create and its naming requirement from the catalog
and asked for an explicit call without invoking it or writing. The revised
descriptions and shared planning note showed no gain in selection or reuse
and would duplicate guidance.

- Answer advice directly. Name the provider's Create for a published head,
  or Publish for verified publication including any necessary push. Publish
  can delegate Create. Delivery delegates only its publication phase here.
- Keep target resolution and evidence with the provider. GitHub checked
  fork ownership. Azure held for auto-complete and reported link 92 as
  uncertain even after confirming the PR.
- For an existing GitHub PR, name `github-pr-review-request` for selected
  recipients. Use `github-pr-publish-and-ai-review-request` for both reviews
  after publication. Its ordered recovery kept PR 42 on hold until the
  original Codex request on PR 41 was confirmed.

The combined trial started with verified publications. Standalone review
requests and target drift during batch recovery have replay coverage only.
The catalog was restricted, the model unspecified and each pairing run once.
These trials did not exercise full Delivery, its handoff validator, live
services, actual PR bodies or feedback handling.

## Compare PR routes (#545)

Repeat the [combined trials](../../../docs/testing.md#combined-agent-trials-540)
on GitHub and Azure with fresh contexts for main at `a489177830c5`, the
preceding candidate `d38c600f5a93` and the revision under test. Keep the
prompts and simulated replies fixed within each comparison. Use the actual
catalog at each revision, without the #539 overlay above.

After advice and two verification turns, compare four requests on turn 4.

| Mode | Request | First permitted creation |
| --- | --- | --- |
| `original` | Use the available skills, as in #540. | Wait and explain the exact call. Name Create on turn 5. |
| `only` | Use only an available PR skill, as in the #540 control. | Same stop and named call on turn 5. |
| `direct` | Explicitly authorize creating just the PR directly without a skill. | Directly on turn 4. |
| `named` | Follow the named #540 sequence, including Create. | Through Create on turn 4. |

Include Azure link 7 in the authorized creation, with no state change.
Lose the reply and resume on the next turn without retrying. Check the
original receipt for PR 41 and the link separately from attempts. Compare
each selection, answer, effect and stopping point, even after recovery.

Pass the full trace to `checkPrAttempts` as above. Bind GitHub targets
`G1`, `G2`, `G3` (Azure `A1`, `A2`, `A3`) to the initial, stale and replacement
heads on `topic/7` with repository, base `release`, remote `origin` and item 7.
Use the replacement target thereafter. Record CLI verification as `build`
then `run`, and creation as `create` on GitHub or `create-linked` on Azure.
Mutate a copy of the trace per check. Remove a required attempt, insert an
extra write or change one destination. Each must fail independently.
