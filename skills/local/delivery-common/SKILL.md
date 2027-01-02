---
name: delivery-common
description: Shared worker dialogue, verification and completion for GitHub and Azure DevOps. Read for review requirements or reusable evidence without starting delivery, or when delivery dispatches, has workers draft the shared understanding and design preflight for the coordinator to ask, verifies fixes, classifies checks, keeps evidence, summarizes PR verification, sets risk tier, selects normal, adversarial, security or focused reviews, decides if local reviews repeat or advance, records progress, resumes delivery, checks the published head, prepares merge confirmation, delegates publication, hosted review, and cleanup calls to agents, stops at a bound or a missing prerequisite, runs or reports an optional workflow, explains a claimed performance number before reporting it, handles an agent that went idle waiting on a background job, or reports completion and follow-up candidates. Also states the delegated authorization rule that the PR, review request, and delivery skills link.
---

# Delivery Common

For advice, consult [Review requirements](references/risk-tier.md#review-requirements)
and [Reusable evidence](references/completion.md#reusable-evidence) as needed.
Use linked rules as criteria only. Do not carry out their workflow steps
or write even temporary files. Use the read-only tier resolver only with
the checked inputs described under Review requirements. Report unknowns
where checking would require a write. Return the assessment and stop.
Do not update progress, start reviewers or enter the delivery workflow.

For implementation and local review only, check the changed behavior
within the request. For example, compare the built CLI's actual output with
the expected result. A successful build with stale output fails that check.
Report any unobserved behavior. Naming a required reviewer does not invoke
it. Outside delivery, use a `change-*` review skill only if the user
explicitly invokes it, or an `agent-workflow` workflow or agreed plan that the
user requested lists it. Report any remaining requirements and stop
before publication. Only a full delivery request selects the sequence below.

Read the references with the [section reader](scripts/read-sections.mjs), by
[phase row](#phase-sections) or by heading. Do not open them whole: the links
below only name them. Open a whole file only when a section is missing or
unclear, and report the stale heading.

- [Worker Dialogue](references/worker-dialogue.md): worker dispatch, shared
  understanding, design preflight and implementation. Workers draft, and the
  coordinator asks the user.
- [Report Handoff](references/report-handoff.md): report files. With
  [Project verification](references/worker-dialogue.md#project-verification), its
  [Classified verification](references/report-handoff.md#classified-verification)
  covers checks of implementation and fixes and their private evidence.
- [Phase Delegation](references/phase-delegation.md): every component-skill call after implementation.
- [Local Review](references/local-review.md): local reviews, focused follow-up
  and round limits. Its Assess findings also covers hosted findings.
- [Repro Runs](references/repro-runs.md): reviews that back findings with runs.
- [Risk Tier](references/risk-tier.md): the tier before preflight and on each
  reviewed head, and the review procedure it selects.
- [Review decisions](references/review-decisions.md): the review record.
- [Delivery Completion](references/completion.md): progress record, resume,
  bounds, decision summary, merge confirmation, final report and follow-ups.
- [Optional Workflows](references/optional-workflows.md): when one runs, how it
  is reported and its bounds.

Apply [Missing Prerequisites](#missing-prerequisites) whenever a phase lacks what
it needs, [Foreground Checks](#foreground-checks) to every delegated worker and
reviewer and each result they return, and
[Performance Claims](#performance-claims) to every performance number a delivery
claims.

The calling workflow owns implementation, assessment decisions, how its hosted
review runs, publication, and approvals;
[Delegated Authorization](#delegated-authorization) says how those approvals
pass to the skills it calls. Where shared text names the calling workflow's
additions, the calling workflow lists its provider-specific items next to its
link. Return the completed results, review scope, reviewed snapshot, and tier
to that caller.

## Delivery workflow

The coordinator follows one sequence per target. The provider supplies
the operations for each step. Read the applicable [Phase sections](#phase-sections)
before acting. Selecting a phase grants no authority to run it. Keep each
target's [progress record](references/completion.md#progress-record) and
approvals separate.

On interruption, apply [Resume](references/completion.md#resume) first.
Resume the earliest incomplete phase, including a pending delegation.
Reconcile outstanding writes before selecting a new action. Reuse a verified
publication only while its target and revision still match, then run the
checks after publication. A merged PR goes directly to the provider's
merged-record and completion checks.

1. **Preflight and implementation.** After the start skill assigns the worker,
   follow Worker Dialogue for shared understanding and the provider's
   preflight, drafted by the worker and asked by the coordinator. Then
   implement and verify under [Preflight and implementation](references/worker-dialogue.md#preflight-and-implementation).
2. **Local reviews.** Run the initial full review with the reviewers the
   [Risk Tier](references/risk-tier.md#tier-procedure) selects. Assess findings
   under [Local Review](references/local-review.md). For any unavailable
   reviewer required by the target's current procedure, including one newly
   selected after implementation, apply [Missing Prerequisites](#missing-prerequisites).
   Complete the required review coverage under
   [Repeat and advance](references/local-review.md#repeat-and-advance)
   before publication.
3. **Publication.** Coordinate publication and show the decision summary under
   [Before publication](references/completion.md#before-publication).
   For a new publication, delegate the provider's step 3 call under
   [Phase Delegation](references/phase-delegation.md). The publisher
   follows [PR publication](references/pr-publication.md).
   Independently read the remote source head, check the report and apply
   [After publication](references/completion.md#after-publication) on creation,
   reuse and resume. Return changed heads to verification and review.
   Apply the provider's attachment and review requirements at the points
   specified by that provider.
4. **Merge.** Check the provider's gates and present the review record and
   [merge confirmation](references/completion.md#merge-confirmation). Require
   approval for the exact comment and merge. Verify the posted record before
   merging. Follow the provider's rules for head checks and completion.
5. **Cleanup and completion.** Verify the actual merge and its review record
   before delegating cleanup with the merge evidence. Require separate
   confirmation unless a combined approval still covers the exact targets.
   Verify cleanup and task closure independently under
   [Report and complete](references/completion.md#report-and-complete).

## Phase sections

Before acting in a phase, read the sections in its row below, each from its
heading through the line before the next heading of the same or higher level
(`all` means the whole file). The rows specify prerequisites. Heading links within the references
are navigation and are still checked. Follow the calling workflow's own reads,
triggers and stops. Keep approvals and decisions with their existing owners.

Run the section reader above as `<reader>`, with the directory of the skill to
read as `<skill>`. Pass exact row names together:

```text
node "<reader>" --skill "<skill>" --part 1 -- "Implementation" --after "Shared understanding and preflight"
node "<reader>" --skill "<skill>" --part 1 -- "Resume, including after context compaction" "Publication" "Hosted review"
```

- Each part fits in one tool result. Run each part as its own command, with
  nothing else, until the last line says `complete`. Do not save it to a file.
  Start again at part 1 if the id changes between parts.
- In a phase, always use its row. For a heading no row lists, pass
  `<file>#<heading>`, such as `"references/report-handoff.md#Review block"`.
- Before launching a `change-*` reviewer or judging whether it is available,
  read only `"SKILL.md#Run the Reviewer"` with that skill as `<skill>`, even
  where the calling workflow says to read a component skill. Do not load it with
  the host's skill tool. The reviewer reads its own skill in full.
- On resume, including after compaction, read `state.md` first, then the
  Resume row **and** the recorded phase (including applicable extra rows).
  Reconcile the actual state and load any corrected phase before acting.
- Use Publication for both providers. Add Hosted review before a GitHub
  hosted cycle or follow-up, and before reconciling or relying on earlier
  hosted rounds or dispositions in any phase, even on resume or a later skip.
  Omit it for Azure DevOps and a verified skip with no hosted history.
- When re-entering work from any phase, load its row before that work.
  Use Prepare and dispatch for worker replacement, Shared understanding and
  preflight for new design questions, Implementation for local fixes, and
  Local reviews and focused follow-up for renewed reviews or pending local
  evidence (including interrupted blast-radius runs). Follow the resume
  rules for delegated phases. Never repeat a completed action to read its rules.
- Keep the Progress record and Bounds sections from preparation or resume
  in context. Reload them if needed.
  Whenever a phase stops or stalls, read Stopping report before reporting.
- Only when all earlier reads are complete, still in context and from
  demonstrably unchanged sources may you skip covered ranges with `--after`
  and those earlier row names. The caller verifies these conditions,
  including the table, reader and reference contents.
  On resume, changed sources, incomplete output or any doubt, discard prior
  coverage and read the applicable rows in full without it.
- If the reader fails or a part is cut, fix the command and run it again. If it
  cannot run, read only the listed ranges of each file. Stop and report any
  unresolved prerequisite.

| Phase | Sections |
| --- | --- |
| Prepare and dispatch | Worker Dialogue: Assign the worker; Delivery Completion: Progress record, Bounds; Report Handoff: Report path |
| Shared understanding and preflight | Worker Dialogue: Draft and ask, Worker defaults; Risk Tier: Set and update the tier, Rate the dimensions, Assign the tier, Sensitive paths, Tier procedure, Select the security review; Optional Workflows: Run or report, Installed, Shared bounds, Keys, Accounting, Record and report, Registry, Design preflight entries; Delivery Completion: Progress record; Report Handoff: Report path, Report file, Worker summary, Check a handoff |
| Implementation | Worker Dialogue: Preflight and implementation, Worker defaults; Optional Workflows: Run or report, Installed, Shared bounds, Keys, Accounting, Record and report, Registry, Implementation and local review entries; Report Handoff: Report path, Report file, Worker summary, Check a handoff; Risk Tier: Tier procedure |
| Local reviews and focused follow-up | Local Review: all; Repro Runs: Trusted heads, Disposable worktree, Boundary, Git commands, Bounds, Evidence, Parent rerun; Risk Tier: Set and update the tier, Rate the dimensions, Assign the tier, Sensitive paths, Select the security review, Tier procedure; Optional Workflows: Run or report, Installed, Shared bounds, Accounting, Record and report, Registry, Implementation and local review entries; Report Handoff: Report path, Check a handoff; Review decisions: Record each round |
| Local reviews through Codex | Report Handoff: Review block, Codex route |
| Publication | Phase Delegation: Responsibilities, Choose the agent, Brief the agent, Return to the coordinator, Report path; Delivery Completion: Decision summary, Before publication, After publication; Local Review: Repeat and advance; Risk Tier: Select the security review, PR body security line, Tier procedure, Recommend human review; Report Handoff: Report path, Report file, Worker summary, Check a handoff |
| Hosted review | Phase Delegation: Bind the hosted Prepare target; Risk Tier: Set and update the tier, Rate the dimensions, Assign the tier, Sensitive paths, Select the security review, PR body security line, Tier procedure; Local Review: Triage classes, Assess findings; Review decisions: Record each round; Report Handoff: Hosted fix verification evidence; Worker Dialogue: Project verification; Optional Workflows: Run or report, Installed, Shared bounds, Keys, Accounting, Record and report, Registry, Implementation and local review entries |
| Merge | Phase Delegation: Responsibilities, Choose the agent, Brief the agent, Return to the coordinator, Report path; Delivery Completion: Decision summary, After publication, Merge confirmation; Risk Tier: Select the security review, PR body security line, Tier procedure, Recommend human review; Report Handoff: Report path, Report file, Worker summary, Check a handoff; Local Review: Repeat and advance; Review decisions: all |
| Report and cleanup | Phase Delegation: Responsibilities, Choose the agent, Brief the agent, Return to the coordinator, Report path; Delivery Completion: Merge confirmation, Report and complete, Follow-up candidates; Risk Tier: Select the security review, PR body security line, Tier procedure; Report Handoff: Report path, Report file, Worker summary, Check a handoff; Review decisions: Already merged, Post and verify, Prepare a shared record; Optional Workflows: Run or report, Record and report |
| Resume, including after context compaction | no reuse; Delivery Completion: Progress record, Resume, Merge confirmation, Bounds; Phase Delegation: Responsibilities, Resume a delegated phase; Risk Tier: Select the security review, PR body security line, Tier procedure, Review requirements; Optional Workflows: Run or report, Record and report; Report Handoff: Report path, Check a handoff |
| Stopping report | Delivery Completion: Bounds, Report and complete, Follow-up candidates; Optional Workflows: Run or report, Record and report |

## Delegated Authorization

A delegated call carries the user's actual request, the exact target, and the
existing approvals. The caller forwards them to each skill it calls; the called
skill acts only within them and, before an action they do not cover, prepares
the concrete result and asks for the missing approval. A skill reference,
automatic selection, or automatic discovery authorizes nothing. Reuse approval
already given for the same scope instead of asking again. Each called skill
keeps its own approval model: what an explicit request approves and what still
needs asking.

The PR, review request, and Codex review cycle skills and the delivery skills
of both providers link this section instead of restating it.

## Missing Prerequisites

A missing prerequisite, such as a component skill, a required reviewer, or a
tool a step runs, stops the phase that needs it for the affected targets.
Report it as a blocker, naming what is missing and, for a skill, the profile
that installs it, such as `base,github`. Never install it, substitute another
skill or an informal check for it, or skip the phase. Independent work that
does not depend on it continues under Delivery Completion's
[Bounds](references/completion.md#bounds). There are two exceptions. An
optional workflow that is not installed, not triggered, or unavailable is
reported as not run and the phase continues, under
[Optional Workflows](references/optional-workflows.md). A required
`change-security-review` that is not performed stays a blocker until a
recovery completes it or the user excepts the current head, under
[Risk Tier](references/risk-tier.md#select-the-security-review). The delivery
skills of both providers and [Local Review](references/local-review.md) link
this section instead of restating it.

## Foreground Checks

A delegated worker or reviewer runs every command whose result it awaits,
including tests, builds, watchers, and review tool runs, in the foreground with
a time bound, and never ends its turn waiting on a background job. It ends a
turn only with a completed result, a question, or a blocker; a command that
reaches its time bound is a failed check to report.

The coordinator acts on each agent's turn-end notice when it arrives instead of
deferring it to a later check. An idle agent whose last message says it is
waiting has returned no result: check whether the job it names is running, then
resume the agent once, telling it to finish the command in the foreground with a
time bound and return the result. If it ends its turn waiting again, or the job
is hung, report the target as `Blocked` under Delivery Completion's
[Bounds](references/completion.md#bounds). Where the host gives no notice when
an agent's turn ends, report that limitation and do not end your own turn while
an agent is outstanding.

The start skills' worker rules, [Worker Dialogue](references/worker-dialogue.md),
and [Local Review](references/local-review.md) link this section instead of
restating it.

## Performance Claims

A claimed number is a measured comparison, before and after or between
options, of time (wall time, latency, throughput, or a percentage or factor
faster or slower) or of resource consumption (memory, CPU, size, or token or
context consumption). A test count or a pass or fail check result is never
one. It is claimed when it appears in the delivery's own output: a worker
report or summary, a commit message, the PR title or body, the decision
summary or final report, or text the task diff adds.

Explain a claimed number before reporting it: keep the run count, the spread,
and the limiter with it, and rule out with evidence what else it could be
measuring. The `principle-explain-the-number` leaf of the `principles` index
gives these rules in full when installed; it is never a prerequisite. A
number that cannot be explained stays where it was written, labeled
`inconclusive` with each unchecked item named as a gap; it never blocks the
delivery. A worker records its claim's explanation in its
`Verification:` rows under
[Classified verification](references/report-handoff.md#classified-verification).
The decision summary and the final report show each claim with its
explanation or gaps, and the latest `benchmark-checklist` status. A claim
whose explanation a `benchmark-checklist` verdict contradicts is
`inconclusive`, with both shown.

A worker whose own implementation or fix report claims a number runs
`benchmark-checklist` on it as an optional workflow before reporting, under
[Project verification](references/worker-dialogue.md#project-verification).
A claim first written anywhere else, such as in the PR title or body, the
decision summary, or the final report, gets only this rule: cite the head's
verification record or label it `inconclusive`; it launches no run. A delivery
with no claimed number never runs the checklist.

At the merge confirmation or the final report, whichever comes first, the
coordinator reads the published PR's title and body and checks each claimed
number in them against the published head's verification record. A claim
without evidence from that head, or one that a `ran` verdict contradicts, is
shown `inconclusive` with its gaps in the decision summary and the final
report. A delivery that stops before the merge, or a PR merged by other means,
still gets this check in its final report. At the merge confirmation, record
the SHA-256 of the title and body checked; right before merging and at the
final report, re-read them and repeat the check when that hash differs.
[Worker Dialogue](references/worker-dialogue.md) links this section instead of
restating it.

## Restraint in Implementation and Fixes

In the implementation and in each fix of a local or hosted finding, remove
before you add and make the smallest diff that solves the problem, within the
task's scope; a removal outside the requested change becomes a follow-up
candidate. For each mechanism, step, or guard the work adds, the full report
gives one line on why removal or a smaller change was insufficient, and the
coordinator checks those lines as it checks listed defaults. Fix a material
finding or a failed verification at the first place the system went wrong, not
where it surfaced, and fix its whole class under Local Review's Bug class rule.
Under the `durable` stance, build a new requirement into the design as if it
had been foundational; under `conservative`, record that design as a follow-up
proposal. When the `principles` index is installed, read the applicable
leaf in full (`principle-subtract-before-you-add`,
`principle-laziness-protocol`, `principle-fix-root-causes`, or
`principle-redesign-from-first-principles`) and name the principle on the line
that reports the decision it changed; these rules hold without it, and it is
never a prerequisite.
[Worker Dialogue](references/worker-dialogue.md) and
[Local Review](references/local-review.md) link this section instead of
restating it.

## Shared Scripts

`triage-common/scripts/resolve-task-target.mjs` identifies the task's service,
repository and guide. It is outside this package because the provider profiles
install `triage-common` without `base`.

[`scripts/check-branch-name.mjs`](scripts/check-branch-name.mjs) is the shared
**safe branch name** check. The start, delivery, PR, and cleanup skills of both
providers run it from their own step. Its header gives the usage and exit codes.

[`scripts/check-push-target.mjs`](scripts/check-push-target.mjs) is the shared
**push target rule** check. The PR publish skills of both providers, and
`pr-create` on GitHub and `github-pr-codex-review-cycle`, run it to resolve the push
remote and to check the upstream before and after the push; its header gives the
usage and exit codes.

[`scripts/check-cleanup-targets.mjs`](scripts/check-cleanup-targets.mjs) is the
shared **remote branch deletion check** and **cleanup target manifest**. The
worktree cleanup skills of both providers run it to decide whether to delete the
remote branch, to prove the local branch merged from the PR's merge evidence, to
build the targets the user confirms or a Caller preview, and to compare them
right before any removal and again after the confirmed runtime stop; its header
gives the usage and exit codes.

[`scripts/check-report-handoff.mjs`](scripts/check-report-handoff.mjs) is the
shared **report handoff check**. Delivery coordinators and Codex-routed review
callers run it on each report under
[Report Handoff](references/report-handoff.md#check-a-handoff); its header
gives the usage, checks, and exit codes.

[`scripts/write-phase-input-key.mjs`](scripts/write-phase-input-key.mjs)
captures the exact pre-checkpoint inputs for design preflight and verification
under [Optional Workflows](references/optional-workflows.md#keys).
