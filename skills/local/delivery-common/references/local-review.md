# Local Review

## Round contract

A round reviews one committed head of the caller's GitHub issue or Azure DevOps
Work Item. Fix its **input** before any reviewer starts:

- the reviewed worktree and branch, recorded delivery base, and pinned head, as
  full SHAs;
- paths to the task, accepted design and docs, and earlier dispositions, never
  their pasted text;
- the tier, round kind and number, and required reviewers. The
  [Tier procedure](risk-tier.md#tier-procedure) selects the reviewers: the
  `change-review` skill first, the `change-adversarial-review` skill second, and
  the `change-security-review` skill third;
- each reviewer's route, diff base, report path, and trust decision.

Run each reviewer in its own fresh subagent of the current host, independent of
the implementer; never infer the host from a directory name. Use another review
tool, such as Codex, only when the user's delivery request explicitly names it,
and forward that instruction to every selected skill. Follow each skill's route
instructions and report the route and any reduced independence. Before any Codex
launch, including `blast-radius`, read the `Local reviews through Codex` row.
Run the Codex-routed reviewers for one pinned head in parallel as one set, or
one at a time, and report that, only when the host cannot.

Include [Foreground Checks](../SKILL.md#foreground-checks) in every reviewer
brief. Give every reviewer `--report <path>`, the user's delivery request, and
the recorded delivery base as the source for the root `REVIEW.md`, even when its
diff base is later. The coordinator is the launcher and parent of
`change-adversarial-review` under [Repro Runs](repro-runs.md#trusted-heads).

Run [Check a handoff](report-handoff.md#check-a-handoff) on each report, decide
from its summary, and open a report only for the finding you need to verify. An
unavailable or uninvocable required reviewer is a
[missing prerequisite](../SKILL.md#missing-prerequisites).

The **result** is each required reviewer's checked summary, each rerun outcome
with its retained evidence, and any unfinished work. A round is complete when
every required report passes, except a security review the user excepted, every
`ran` finding has a rerun outcome or a recorded reason for none under Parent
rerun or Remaining proof work, and the cleanup result is known; until then it is
unfinished, never a pass. Dispositions and advancement stay outside it.

## Resume a round

Before launch, append a one-line `[round R<n>]` entry to `log.md` with the kind,
head, and every reviewer's diff base, report path, and attempt; update it before
a retry. On resume, match it to the target, live head, and required reviewers,
then check each latest report against its own base.

- **Passes, with its hash when recorded:** completed. Record a missing hash line
  and never rerun that reviewer in this round.
- **Missing, truncated, or invalid:** unfinished. Use the handoff's single
  retry, if unspent, once its agent has stopped.

If the target or base cannot be reconciled, stop and report. Reports on another
head cover only that head: pin the live head and decide what is owed under
Repeat and advance. A newly required reviewer is unfinished. Without an entry,
check the reports at this head's paths the same way, then record the entry
before any launch.

Copy a stopped agent's evidence and Remove its worktree. If an agent may still
run, launch no replacement, keep its worktree, and report it.

## Pin the implementation

Record the task URL, acceptance criteria, standards, and uncommitted files. Use
the workspace's recorded base without asking; never substitute a newer base or
another workspace, and stop on a conflicting identity.

Review only a verified, normal scoped checkpoint commit that includes new files.
Create it with `git-commit` under the required commit approval, staging only the
task's intended files, never unrelated changes or progress records. Do not amend
or create an empty commit. While approval is pending, so are the reviews; an
empty `HEAD` diff proves nothing about uncommitted work.

Identify unrelated dirty files that must remain. If intended changes stay
uncommitted, report incomplete coverage and do not advance. Keep the snapshot
stable until the required results arrive; invalidate affected coverage if
another writer changes it.

Before dispatching a fix or using its report, load the Implementation row of
Phase sections. Verify every worthwhile fix under its Project verification and
Classified verification, with the recorded report mode on resume, and commit it
before the next review.

On each pinned head, set its final tier under
[Risk Tier](risk-tier.md#set-and-update-the-tier) and record it with the
selected reviewers before running them. Apply [Blast radius](#blast-radius)
before assessing the round's findings, and use
[Skill instruction smoke](#skill-instruction-smoke) before advancing from the
full or focused review round. For both, reconcile existing intents under
Optional Workflows' Record and report before evaluating eligibility, and reuse
an attempted head's outcome.

## Skill instruction smoke

The coordinator applies the `evaluate-skill` registry entry.

1. Account for every added, edited, or removed instruction file in the
   cumulative task diff from the recorded delivery base to the pinned head, even
   on a focused follow-up: skill entrypoints, instruction references, and files
   such as `AGENTS.md`. Take exact paths from
   `git diff --name-status --no-renames -z <base> <head> --` and removed
   instructions from the base tree. Group surviving paths by skill; list deleted
   and standalone files too.
2. Confirm the exact trusted worker head, or record `not run: unavailable` with
   the reason. From it select one existing case per surviving changed skill from
   its `evals/evals.json`, preferring one that exercises the change, then the
   lowest case ID. Its instructions, suite, fixtures, supporting skills, and
   execution policy must be in scope and safe, with inputs from the pinned Git
   tree and no symlinks or outside paths. Host approvals, isolation, and tighter
   case requirements apply. A suite cannot authorize a command or relax
   permission or tool limits. Leave a case uncovered when these cannot be met.
3. Pass the inputs that `evaluate-skill`'s Delivery smoke takes, staged in
   private storage outside the reviewed worktree, with the time left for the
   whole invocation. Recheck the head before accepting a result.
4. Whatever the outcome, account for each path in the verification record, never
   by rewriting worker reports. Label each unexercised path
   `changed instructions not exercised by an agent`.

## Blast radius

The coordinator applies the `blast-radius` registry entry. The required
reviewers are selected independently under
[Risk Tier](risk-tier.md#tier-procedure).

1. Require the delivery's own [trusted worker head](repro-runs.md#trusted-heads)
   and what Disposable worktree needs. If one is missing or the skill cannot be
   invoked, report `not run: unavailable` with the reason before launch.
2. Assign a private report path. Record it in the launch intent with the
   reviewed worktree's absolute real path, task base, full head SHA, round,
   route, start time, and absolute deadline from the registry's or the user's
   shorter bound. That clock starts before creating the disposable worktree.
3. Create the disposable worktree and invoke the skill on the review route with
   the task, assignment, deadline, trust decision, and worktree path, following
   the Round contract. Stop it at the deadline. Once it exits, follow Remove; if
   exit cannot be confirmed, keep and report the worktree.
4. Check the report with
   `--kind review --reviewer blast-radius --target <reviewed-worktree>` and
   recheck that the live head is still pinned. Record `ran`, with the completion
   time and report digest, only with a valid completed report, evidence
   retention result, and safe worktree cleanup within the deadline. A late
   initial run is `stopped: time bound`; setup, cleanup, or report errors fail
   it. On resume, an intent without an outcome is `ran` only on recorded
   evidence of all these, otherwise `failed: interrupted`; finish safe owned
   cleanup. Never invoke the skill again on that key or use its result on
   another head.
5. Pass only findings from a checked `ran` result to
   [Assess findings](#assess-findings). Reuse recorded confirmations on the same
   head. Show the `ran` status and coverage limits in the decision summary.

### Remaining proof work

Before creating a parent rerun's disposable worktree and immediately before each
pending restoration or proving command, check the user's current authorization,
opt-out, and time bound. This covers every `blast-radius` parent rerun,
including one on a new head under that head's intent. Use the earlier of its
recorded deadline and its recorded start time plus any current shorter bound.
Keep that start time when reusing a result or resuming.

An opt-out, missing authorization, or an expired deadline stops the pending
proof work. Record the reason, assess any unfinished confirmation as unproven
from its trace, and finish safe owned cleanup. Keep completed evidence, the
original `ran` outcome, and its once-per-key accounting.

## Triage classes

Classify each finding as `material`, `minor`, or `pre-existing`. Reviewer
labels (High/Medium/Low, P0-P3, critical-low, or none) are hints.

- **Material:** a concrete failure affecting acceptance criteria, correctness,
  security, data integrity, regressions, a public contract, or mandatory
  repository rules, whatever its label.
- **Pre-existing:** the same failure, with the same impact, occurs at the
  merge-base. Verify by tracing the failure path at the merge-base, including
  callers and inputs this change adds; `git blame` on the reported line is only
  a hint. This class takes precedence.
- **Worsened:** an older defect that this change makes newly reachable or more
  severe. It is `material`, not pre-existing.
- **Minor:** any other finding.

## Assess findings

Assess each local or hosted finding against the task, code, and evidence.
Apply Record each round even with zero findings:

- **Triage:** Classify each finding under [Triage classes](#triage-classes). Fix
  material findings or leave them open for the user.
- **Run evidence:** Rerun each `ran` finding under Repro Runs'
  [Parent rerun](repro-runs.md#parent-rerun) and record the result with its
  disposition. Assess any other proof, or a run not reproduced, as unproven from
  its traced failure path. Treat a `Do not ship` verdict as a blocker only after
  the rerun reproduces its finding or your trace confirms it.
- **Blast radius:** Assess its findings individually under the same triage and
  evidence rules, after Remaining proof work. Its status and verdict neither
  give required coverage nor close findings.
- **Minor:** Record and defer by default, since every fix adds a review round.
  Fix only a trivial, local one bundled with a material fix in the same round.
- **Pre-existing:** Do not fix pre-existing findings in this delivery; record
  them as follow-up candidates and report them to the user, never silently
  creating an issue or Work Item.
- **Follow-up candidates:** Record deferred minor, pre-existing, and
  out-of-scope problems with the source target, phase, round or thread,
  evidence, and a recommendation to create or drop.
- **Bug class:** When fixing a finding, fix all instances of its class in the
  task diff in the same round.
- **Repeats:** A finding already dispositioned in an earlier round is a
  `duplicate` unless new evidence changes the assessment. Pass earlier local and
  hosted dispositions to hosted follow-up.
- **Recurrence:** When a new finding shares its finding class with a finding
  from an earlier round, counting local and hosted rounds as one sequence, apply
  `principle-attack-the-premise` before the next fix. Record a `[premise P<n>]`
  progress-record entry with both findings' round, finding, and disposition ids
  and quotes; their class; the premise their fixes share (or, without an earlier
  fix, that of their shared approach, from the available evidence); the
  observation that tested it and its result; the options, including removing the
  responsibility behind them; and the chosen option and who chose it. The
  affected dispositions reference its id, and an update reuses it. Choose an
  option yourself only within the agreed decisions, scope, and contracts;
  otherwise leave it open for the user. When the `principles` index is
  installed, read the leaf in full and name it on the line that reports the
  decision it changed; it is never a prerequisite.
- **Self-closures:** Keep a self-closure list in the progress record for the
  user to check: each finding that ends without a reviewer-verified fix, is not
  left open for the user, and was triaged `material` by the owner, labelled
  `unknown` or at the blocking level by its reviewer (High from `change-review`
  or `change-adversarial-review`, P0 or P1 from a hosted reviewer), or tagged
  `introduced` or `worsened`. A fix is reviewer-verified only when a later
  reviewer round confirms it against this finding. Keep one entry per finding
  with its source reviewers and rounds or threads, label, tag, disposition, and
  reason. Publication and merge approval cover the list, and a finding the user
  reopens is open again. `change-security-review` findings never enter this
  list; they close only under [Risk Tier](risk-tier.md).

Apply worthwhile fixes and record a concise reason for each explained,
duplicate, stale, pre-existing, or skipped finding. Leave disputed material
findings and design decisions open for the user. Keep fixes backed by a finding
and under
[Restraint in Implementation and Fixes](../SKILL.md#restraint-in-implementation-and-fixes).

At the round limit, classify the remaining findings before reporting: mostly
pre-existing (recommend proceeding with follow-up candidates); repeated in one
area or approach, under the same condition as Recurrence (apply it, report its
`[premise P<n>]` entries, and offer to revisit the design in design-preflight;
open duplicates keep their dispositions); or genuinely new material defects
(recommend extending the budget).

## Focused follow-up

Pin the new head. Run each selected normal and adversarial reviewer whose area
of coverage the changes affect with
`--base <preceding reviewed head> --scope branch`, and `change-security-review`
with the base Risk Tier sets when Risk Tier selects it. Pass the accepted
findings and dispositions as focus text. Reviewers verify the fixes, read enough
surrounding context to trace behavior, and check affected paths for regressions
across all changes since that head.

Earlier evidence stays valid for unaffected areas unless Repeat and advance
requires another full review.

Rerun a fixed `ran` finding's retained command on the new head under Repro Runs;
for a `blast-radius` finding, only inside the eligible Blast radius workflow for
the new head. If it cannot run or finish, report the gap and verify the fix
through the required review and checks.

## Run the full review

A full review is one pass of every selected reviewer over the entire task diff,
not only the last fix commit, each with the same target and
`--base <base-sha> --scope branch`.

Keep every review skill execution read-only on the reviewed worktree;
adversarial repros stay within Repro Runs' Boundary. Only the implementation
phase applies fixes, after the required results arrive. Never substitute or add
the plugin's `/codex:review` or `/codex:adversarial-review`.

## Repeat and advance

Start with a full review on the task's first committed snapshot. After fixes,
run relevant checks and use focused follow-up. Repeat the full review only when
the design or change scope shifts materially, or new evidence makes its
coverage insufficient.

Advance as soon as acceptance criteria are met, verification is current, no
required new full review is still pending, the most recent full review and the
follow-ups completed since it cover the current head with the reviewers the Tier
procedure selects, and no material actionable finding or human decision remains
open. A `change-security-review` the user excepted for the current head under
[Risk Tier](risk-tier.md#select-the-security-review) counts as neither pending
nor missing coverage here. A required new full review counts as the most recent
one only after it completes. Recorded deferrals of minor or pre-existing
findings need no other round. Failed, unavailable, empty, or partial output is
not a pass.

Record each full review and each focused follow-up on a fixed snapshot as one
round per target across the delivery, including resumes, and take the remaining
rounds from Risk Tier's
[Resolve the procedure](risk-tier.md#resolve-the-procedure). At the limit with
required work remaining, preserve progress, report Assess findings'
classification, and ask before extending the budget.

Keep in the progress record the full-review and follow-up head SHAs, their
coverage, and the local round count.