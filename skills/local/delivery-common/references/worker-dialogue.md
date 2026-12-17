# Worker Dialogue

Each delivery target's shared understanding and design preflight split the work:
the target's worker reads the task and code and drafts, and the coordinator holds
every dialogue with the user. No subagent asks the user a question. This keeps
code reading out of the coordinator's context and lets several targets be
researched in parallel while questions to the user stay sequential.

## Assign the worker

The calling workflow calls its start skill with the per-target workflow as the
implementation brief. Preserve the start skill's task classification,
dependency checks, stop condition, and one-target/one-branch/one-worktree
ownership; implementation begins only after preflight. The start skill owns
worker dispatch; do not launch duplicate workers. Parallelize only independent
targets, within the host's available capacity, and keep each worker in its
assigned worktree. For unsafe or dependent groups, honor the start skill's stop
condition and present a proposed order or an independent subset to the user.

With delegation, the start skill prepares the target's worktree and baseline,
then dispatches one worker for it, including when the delivery has a single
target. The same worker drafts the shared understanding, drafts the preflight,
implements, and later runs the hosted review cycle under
[Phase Delegation](phase-delegation.md), keeping its context. Continue it
through the host's mechanism for messaging an existing agent. When it cannot be continued, such as after a
resume, dispatch a fresh worker for the same worktree with the recorded drafts
and results, except those that Delivery Completion's
[Resume](completion.md#resume) discards.

Without delegation, report the limitation and process targets one at a time.
The coordinator runs `shared-understanding` and `design-preflight-with-docs`
itself and asks the user directly, under the same rule for which decisions may
take a default. Handle safe targets sequentially, calling the start skill
separately for each single target instead of entering its multi-worker path.
Local reviews still require their own delegation capabilities.

## Draft and ask

For each target, in this order:

1. The worker runs `shared-understanding` in draft mode and writes its draft
   to `su-draft.md`.
2. The coordinator verifies the draft from the checked summary and any
   required detail: check the cited sources behind the decisions and
   undecided points it will present, and return gaps such as an
   uncited claim or a one-sided option list to the worker for a revised draft.
   Then run `shared-understanding` steps 2-5 with the user from the draft:
   present the overview, read back the decisions, and settle the undecided
   points one at a time. Relay a follow-up that needs code reading to the same
   worker. Forward a user's skip. Send the result to the worker.
3. Continue only with a status of `confirmed`, `corrected`, or `skipped`; report
   other targets as waiting for the user with their open points. For
   `unresolved (goal unsettled)`, the next action is the user's: run the
   discovery skill that `shared-understanding` step 5 recommends, update the
   task with its outcome, then resume the delivery. The delivery keeps the
   target's worktree and branch and leaves the task text to the user.
4. The worker sets the tentative tier under [Risk Tier](risk-tier.md), runs
   `design-preflight-with-docs` in draft mode with the shared understanding
   result in the mode the tier's [Tier procedure](risk-tier.md#tier-procedure)
   selects and writes its draft to `preflight-draft.md` with the tier and
   its ratings in the summary. For the draft's questions about a one-way
   door in an interface, data shape, or module boundary, it applies the
   `architect` entry, then the `arena` entry, of the
   [Optional Workflows](optional-workflows.md#registry) registry, and shows
   each run's result under its question. Use the shared [phase-input key
   script](optional-workflows.md#keys) for both entries. It invokes `arena` explicitly,
   forwarding the user's delivery request and exact target: an explicit
   `$arena` mention on Codex, the skill call on Claude Code. For this entry, an
   explicit-only skill that the agent can invoke by explicit mention counts as
   installed. Without delegation, the coordinator applies the `architect`
   entry itself, design only, and `arena` reports `not run: unavailable` (no
   delegation). Whoever runs an entry passes its time bound to the skill as
   its budget and measures wall-clock time from launch to result; a run past
   its bound is `stopped: time bound` even when it returned a result.
5. The coordinator verifies the preflight draft the same way. For a Low
   tentative tier, apply Risk Tier's
   [Low check](risk-tier.md#set-and-update-the-tier) before asking. When the
   confirmed tier's [Tier procedure](risk-tier.md#tier-procedure) column
   selects a different preflight mode than the draft used, have the worker
   redraft in that mode before asking; for a confirmed Low tier, apply its
   Design preflight row. Then ask the draft's questions under the preflight's
   question budget. When the confirmed tier is High and the draft reported
   `arena` as `not run: tier`, have the worker apply its entry again and revise
   the affected questions before asking them; once the preflight decisions are
   settled, a later tier rise runs no optional workflow on them. When an answer
   changes a dependent question, have the worker revise that question before
   asking it. Send the settled decisions to the worker.
6. The worker writes the preflight's durable documentation and implements on the
   settled decisions.

In both drafts, ground each claim about current behavior in the traced path,
such as `file:line` (the `how` method), and each claim about history in the
recorded rationale, such as an ADR, PR, issue, or commit (the `why` method),
and name the method each claim uses. Label a claim with neither as
interpretation. Neither method requires the `how` or `why` skill.

With several targets, workers draft in parallel. The coordinator holds one
target's dialogue at a time, finishing its open questions before starting the
next target's. A drafted recommendation is not a decision; only the user's
answers settle the points. A worker returns a material question that arises
later, during implementation or review fixes, to the coordinator in the same
way. The coordinator routes workers' material design questions and approval
requests to the user with the affected target clearly identified.

## Preflight and implementation

Run the preflight in the target's worktree before editing the implementation.
Forward any mode or question limit the user requested; otherwise use the mode
the tier's [Tier procedure](risk-tier.md#tier-procedure) selects. Give it the
target's shared understanding result: its agreed decisions and agreed task
changes are settled scope, and its Carry to Design Preflight items open the
design questions. Inherit the preflight's completion and documentation criteria
without an additional interview. Carry forward settled decisions on resume.
Leave material unanswered decisions pending and continue only work that does
not depend on them.

Implement the task's acceptance criteria and agreed decisions, following the
settled design and repository conventions, under
[Restraint in Implementation and Fixes](../SKILL.md#restraint-in-implementation-and-fixes).
Run the smallest relevant checks and
record actual results and material coverage limits; a successful baseline is
not implementation verification. Apply [Project verification](#project-verification)
and report each check under [Classified verification](report-handoff.md#classified-verification).
Apply [Performance Claims](../SKILL.md#performance-claims) to any number the
report claims, under [Project verification](#project-verification).
Complete this phase only with an
implementation and verification evidence ready for review, or an explicit
blocker.

### Project verification

Before each implementation or fix checkpoint, exercise the changed behavior
as part of ordinary verification. Keep required checks and their success
criteria. Prefer the project's applicable procedure. For a project skill,
use the `verify-<app>` entry of [Optional Workflows](optional-workflows.md#registry):

1. Use the host's available skills and the project's documented feature coverage
   to establish ownership and scope. A matching name alone establishes neither.
   Use an established project rule or an explicit user choice to select one
   candidate when several qualify. With no applicable project verification
   skill, record `not run: no project verification skill`. With unresolved
   ambiguity or an unverified execution prerequisite, record the applicable
   [status and reason](optional-workflows.md#run-or-report).
2. Confirm that the selected procedure, its inputs, execution prerequisites, and
   exact target are permitted under the existing approvals, including when the
   worktree changes the procedure or its helpers. Existing authorizations
   govern tool use, installation, external writes, and shared runtime effects.
   Use the skill through the host and use it for this feature only. Installation,
   automatic creation, and substitutes from other scopes are outside this step.
3. Before launch, take the exact changed-file list for the task's report and use
   [Keys](optional-workflows.md#keys) to capture the verification input. Carry
   that list into the worker report, updating verification if the final inputs
   changed. Follow the [shared bounds](optional-workflows.md#shared-bounds) and
   [intent and outcome rules](optional-workflows.md#record-and-report). Forward
   the effective budget, measure wall-clock completion, and preserve evidence
   and the result of owned cleanup. Report a run past the limit as
   `stopped: time bound`.
4. Record actual changed-path checks, proxy checks, and material uncovered
   paths using [Classified verification](report-handoff.md#classified-verification).
   Report optional status even when the skill could not run. A failure, skipped
   step, timed-out run, or evidence for a different input cannot show successful
   verification of the current work. Resume and count runs through the shared
   optional-workflow rules.

Reuse valid observations from those checks. For uncovered behavior,
including when no project skill applies or it cannot run, use the smallest
existing authorized project tool that drives the actual changed path. Check
the target, prerequisites and effects first, including any changed tooling.
Do not install tools, generate a skill, bypass a denied action or retry a
bounded skill as an ordinary check. Ordinary checks consume no optional run.

Use safe test data and keep secrets and personal data out of the capture.
For visual changes, take comparable before and after screenshots where
feasible. If either side is unsafe or unavailable, use a safe alternative
and explain the missing side. For a new UI flow, record the interaction and
its visible result. For a CLI, API or library, capture relevant output, exit
status, response or observable effects through its real entry point. If a
run or capture is impossible, report what is missing and why. A missing
optional screenshot alone never blocks a task that meets its acceptance
criteria and required checks.

Keep observations in the private report. Store files in a fresh location
beside it with [Report path](report-handoff.md#report-path) protections, outside the
task worktree and cleanup targets. Never commit evidence. Confirm it remains
readable after teardown. Use [Classified verification](report-handoff.md#classified-verification)
for these checks whether or not a skill ran.

For a number the implementation or fix report claims under
[Performance Claims](../SKILL.md#performance-claims), apply the
`benchmark-checklist` entry of the same registry before reporting, with
steps 2 to 4 above and the key its entry sets. Run it in the task worktree
under [Foreground Checks](../SKILL.md#foreground-checks), and write its
evidence to `<report path without .md>.evidence/benchmark-checklist/`, never
in the worktree. Anything it cannot do there, such as a before side that needs
another checkout or an item the checklist asks about first, is a named gap
that makes the claim `inconclusive`. Delivery creates no worktree and removes
nothing for it; normal cleanup's runtime inspection handles any leftover. With
no claimed number, record `benchmark-checklist: not run: trigger not met`
without launching it or capturing a key.

## Worker defaults

Workers follow the start skill's worker rules: they choose defaults only for
implementation tactics, return contract, boundary, compatibility, and security
decisions as questions, and list every default they chose. The coordinator asks
those questions like preflight questions and checks the listed defaults for a
decision that should have been a question.

Workers run their checks under
[Foreground Checks](../SKILL.md#foreground-checks), and the coordinator handles
each worker's turn-end result under it.

Every worker report, including drafts, implementation reports, and fix reports,
goes through [Report Handoff](report-handoff.md#report-path): the coordinator
assigns the path; the worker writes the full report, the delimiter line, and the
[Worker summary](report-handoff.md#worker-summary) to that file as
[Report file](report-handoff.md#report-file) sets out and replies with only
the report path and its completion. The coordinator runs
[Check a handoff](report-handoff.md#check-a-handoff) with `--kind worker --show`
and follows its evidence and recheck rules before acting.
Before dispatching implementation or fix work, the coordinator assigns and
records strict verification mode with the report path and attempt under
[Classified verification](report-handoff.md#classified-verification).
The coordinator passes the task, drafts, and settled decisions as paths to
existing material instead of pasting them.
