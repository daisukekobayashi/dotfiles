# Agent Kernel and an interrupted PR review

[日本語](agent-kernel.ja.md) · [Task context](task-context.md) · [Glossary](../GLOSSARY.md)

A fresh Codex or Claude Code session inherits a note about PR 71.
“Normal review passed. Adversarial review approved. Comment posted.”
Can the agent finish the last local review round? Deleting the note
should make no difference. Losing the receipt should stop the agent.

Agent Kernel is a working name for read-only decision support for one
task. #615 tests this idea locally with synthetic records. The Rust CLI
is a proposal. Existing skills still govern every action.

## Who supplies the facts?

| Owner | What a fresh session needs |
| --- | --- |
| User | The goal, limits and grants for particular actions. Recheck scope if new feedback changes the goal. |
| Agent | A revisable plan, implementation choices and review judgment. Working memory explains decisions and suggests where to look. |
| Coordinator | Target context and task state, including started rounds, pending work and prior action intents. Reconcile progress with fresh observations. A plan or target conveys no permission. |
| Workflow | Required checks and constraints. The [tier resolver](../skills/local/delivery-common/scripts/resolve-tier-procedure.mjs) computes the review budget from recorded rounds. |
| Guides and helpers | Recheck local identity before service access, then verify the PR, comparison, [report](../skills/local/delivery-common/references/report-handoff.md#check-a-handoff), grants and receipts against the assignment. Keep original evidence with the caller. |
| Kernel candidate | Compare the supplied facts for one proposed step. Return advice, reasons and references. |
| Host and operation tool | Check permissions and the current revision at use. Only the executing tool can enforce a supported precondition against a race. |

The inner loop can return a result or a wait condition. A future outer
loop could select tasks and wake a session. This experiment schedules
nothing, starts no sessions and needs no daemon. On wake or compaction
the agent rechecks the goal, target and evidence.

## One read-only call

Proposed `agent-kernel decide` reads a single JSON object on stdin and
returns one JSON object on stdout. The [fixture](../setup/test/fixtures/agent-kernel.mjs)
models just one question. May we resume the outstanding adversarial
review? The [test](../setup/test/agent-kernel.test.mjs) builds the complete
input as `base`. A successor receives these records instead of a transcript.

- `saved` and `observed` identify github.com/example/demo PR 71,
  `topic/7` in that repository into `main`, with full base and head IDs.
  The caller has already bound the task and worktree. Both observations
  must agree with the proposed scope.
- `tier` is the resolver's v1 input for that task. Three Medium full
  rounds started on successive heads. The third is `current` and has
  only `change-review` recorded. A new round would use `next`.
- `report` represents a checked passing normal review. `grant` represents
  authority under the user's request to run `change-adversarial-review`.
  Each binds the target, round and reviewer. `reviewer` is a fresh
  observation of the latter assignment, initially `unstarted`.
- `write.intent` records an earlier PR comment attempt `post-1`.
  `write.receipt` identifies comment `comment-5` and its verified intent.
  `note` holds the editable claim above.

These are normalized observations from a trusted caller. A JSON value
alone authenticates nothing. The guide must check the original sources,
including freshness, policy and actual inputs even at the same HEAD.
A conflicting or incomplete record requires reconciliation. No output
grants approval, consumes a round, posts a comment or launches a reviewer.

For the base input the proposed output is

```json
{"decision":"continue","reason":"finish-round","refs":["tier.current","tier.rounds","report","grant","reviewer"],"spent":3}
```

`refs` identify input fields to inspect, including missing ones.
`spent` is the checked count, or `null` before the resolver succeeds.
A decision applies only to this snapshot and operation. On a missing
binary, error or unusable answer, resume with the existing
[guides](../skills/local/delivery-common/references/completion.md#resume)
and helpers. Hold wherever independent proof remains unavailable.

## Replay and comparison

Run `node --test setup/test/agent-kernel.test.mjs` from the root.
Each case starts from `base`, applies the indicated changes, then
replays the same snapshot twice and checks the entire response and
unchanged input.

**B, lighter instructions.** Reconcile prior writes first. Match the
current target. Resolve the round and its limit. Verify the report,
grant and reviewer status before continuing. Never infer success from
memory. The B column applies this checklist by inspection. **C** adds
the executable decision example to B. The table shows the decisive
reference for each result. The test asserts the full reference list.

| Change to input | B, paper walkthrough | C, decision / reason | Reference |
| --- | --- | --- | --- |
| None or edit only the note | Finish round 3 once | continue / finish-round | `tier.current` |
| Reviewer running | Wait for this assignment | wait / review-running | `reviewer` |
| Reviewer status lost | Recover status before dispatch | reconcile / check-reviewer | `reviewer` |
| New HEAD or different PR | Refresh target and affected proof | reconcile / check-target | `observed` |
| Missing, failed or wrong-base check | Obtain matching proof | reconcile / check-report | `report` |
| Missing grant or grant for round 2 | Ask for current authority | ask / confirm-scope | `grant` |
| Round 3 finished, propose round 4 | Ask before extending the limit | ask / extend-budget | `tier.rounds` |
| Lost or unrelated receipt, even with drift and no rounds left | Hold retry and locate the original comment | reconcile / unknown-write | `write.intent` |
| Invalid history or unknown sensitivity | Repair policy inputs | reconcile / check-policy | `tier` |
| No current or proposed round | Recover assignment | reconcile / check-round | `tier.current` |

The distinction is between finishing a counted round and starting one.
A changed HEAD requires a fresh comparison. Preserve past expenditure
and still-valid evidence, then reassess coverage. An ambiguous write stays
pending even if a different blocker clears. Re-evaluate after reconciliation.

Both approaches describe the same holds here. C makes the reasons and
references testable on repeated input. This cannot establish whether a
real agent supplies reliable facts, follows advice or spends less.

## What would justify a Rust CLI?

Start in this repository with a local build and one JSON call alongside
the coordinator. Reuse checked report evidence and the resolver's result
through an adapter. Avoid copying policy into Rust. A source build needs
a toolchain. Shipping binaries instead adds platform builds, integrity
checks and version coordination with skills. Keep installation optional
until a measured benefit justifies maintenance. Storage stays open.

For #471 keep the historical A baseline
`3aa41093bd259ee43b6bd38dff481bd3e6602730` separate from the
`5a775b772ba90b8864902cce4e26d9e6e955ada0` main snapshot used here.
Recreate matched variants on a common revision for any new comparison.

1. Pin and verify loaded skills in isolated Codex and Claude Code sessions.
   Compare B with A (existing guidance and helpers), then C with B. Hold
   task snapshots, models, reasoning, permissions and checks constant.
2. Before running, fix the repeat count, order, time and token caps and
   human grading criteria. Cover routine work, review with fixes and
   interrupted recovery. Stop at the cap or a policy failure.
3. Report coordinator and worker cached and uncached input, output,
   repeated reads, elapsed time, interventions, findings caught and
   missed, attempted operations and recovery errors. Include spread and
   cache or order effects. Keep private traces local. Report missing or
   confounded comparisons as inconclusive.
4. Reject rollout after any policy violation, including skipped reviews,
   stale authority, duplicate writes or lost user changes. Narrow to
   recovery if only that case benefits. Drop the runtime if B suffices
   or C shows no advantage after build and upkeep costs. Leave adoption
   to #471 after host validation.
