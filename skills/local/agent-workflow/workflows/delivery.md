## Completion

Deliver each named GitHub issue or Azure DevOps Work Item of the current
repository through a merged PR. A target is `Complete` only when its acceptance
criteria, current verification and reviews, the actual merge with its review
record, task closure and the confirmed cleanup are all verified. Anything else
stays an open item under
[Report and complete](../../delivery-common/references/completion.md#report-and-complete).

## Required rules

**Target.** Name at least one issue or Work Item. The service name is optional.
Before any service access, and again on resume or a changed target, run
`node <target-script> --guide task-delivery` from the task's checkout and wait.
`<target-script>` is the absolute path of
[`resolve-task-target.mjs`](../../triage-common/scripts/resolve-task-target.mjs),
resolved from the installed skill without following links. Pass only a service,
repository or host the user named, as `--help` shows. Continue only on the
verdict `resolved`, with its target and guide alone. Ask on `ask`. Otherwise
stop with the reason. For Azure DevOps, also read its `references/context.md`.
Keep each target's identity, evidence and approvals separate.

**Guide.** Follow the resolved guide's steps, gates, screenshot rules and limits
at the matching points. Only GitHub has a hosted review. Azure DevOps also
stops while auto-complete is enabled or unknown, or while another writer can
change the source.

**Reading.** Read `delivery-common` with its
[section reader](../../delivery-common/scripts/read-sections.mjs), never whole.
Start with these sections:

```text
node "<reader>" --skill "<delivery-common>" --part 1 -- "SKILL.md#Phase sections" "SKILL.md#Delegated Authorization" "SKILL.md#Missing Prerequisites" "SKILL.md#Foreground Checks" "SKILL.md#Performance Claims" "SKILL.md#Restraint in Implementation and Fixes"
```

Before acting in a phase, read its row of Phase
sections. The steps below replace that file's Delivery workflow section. Call a
component skill after implementation only through an agent, under Phase
Delegation.

**Skills.** These stay steps of `delivery`, and may be called as such, even
where a project file replaces Suggested steps: `task-start`,
`shared-understanding`, `design-preflight-with-docs`, `design-preflight`,
`change-review`, `change-adversarial-review`, `change-security-review`,
`pr-publish`, `worktree-cleanup`, on GitHub `github-pr-codex-review-cycle`, and
`arena`, `benchmark-checklist`, `evaluate-skill` and `blast-radius` where their
registry entries apply.

**Dialogues.** Always settle the shared understanding, then the design
preflight, before implementation. Both are dialogues with the user by default.
Only the user can change that, with `--auto understanding`, `--auto preflight`,
`--auto understanding,preflight` or plain words such as "proceed without
questions". Never select it yourself. Treat a request to skip one, at any point,
as its `--auto`, whatever the shared text says about skipping. It leaves out the
questions, not the work:

- Still read back the task, examine the design and compare the options. Take
  your recommended choices, show them as a list with reasons before
  implementation, and go on without waiting. The user can stop or change any.
- The worker drafts as usual. Where the shared dialogue rules wait for the
  user's answers, send it your choices instead. Record them as your choices
  under `--auto`, never as the user's decisions. Close the step as
  `settled under --auto`, never as `confirmed` or `skipped`, and only when no
  point below is open.
- Still ask a material question that only the user can decide, whenever it
  arises, and for every approval. An unsettled goal still stops.
- For a High risk tier, run the preflight as a dialogue even with
  `--auto preflight`, and say why. If the tier becomes High later, run that
  dialogue before the next local review of any kind, or before publication if
  none is left. `--auto understanding` still applies.

**Reviews.** Every committed head needs the reviews the
[Tier procedure](../../delivery-common/references/risk-tier.md#tier-procedure)
selects, and no project file can remove one. Publish and advance only with
complete coverage under
[Repeat and advance](../../delivery-common/references/local-review.md#repeat-and-advance).
Stop while a review is incomplete or a material finding is open.

**Publication.** Check the branch with
[`check-branch-name.mjs`](../../delivery-common/scripts/check-branch-name.mjs)
before any command uses it: run `node <script> -- '<branch>'` and continue only
on exit 0. Write a name into a command only when it uses solely ASCII letters,
digits, `/`, `.`, `_` and `-`. The publisher's push target check also applies.
Afterwards, read the PR's remote source head yourself. Advance only when it
equals the reviewed head, under
[After publication](../../delivery-common/references/completion.md#after-publication).
A changed head returns to verification and review. Stop when a required
screenshot proof is missing, or when a GitHub trigger has no recorded hosted
review decision.

**Merge.** Follow
[Merge confirmation](../../delivery-common/references/completion.md#merge-confirmation)
and [Review decisions](../../delivery-common/references/review-decisions.md).
Stop if an already merged change does not match the reviewed one.

**Stops.** An unsettled goal, a task that is not ready, and an agent or target
that stalls also stop the affected target. Waits and open approvals stay open.
After a publication failure, publish no further target.

**Recovery.** Resume under
[Resume](../../delivery-common/references/completion.md#resume) at the earliest
incomplete phase. Keep these rules even where a project file replaces After a
failure:

- Check the recorded branch name before any command uses it. Before reusing a
  worktree, recheck its original base under
  [Worktree preparation](../../delivery-common/references/worktree-preparation.md).
  `task-start` rechecks readiness.
- Reuse only evidence that still covers the current head and inputs.
- Take a merged PR, including one someone else merged, straight to its merged
  record and the completion checks. Recover a pending review comment or edit
  under Review decisions.
- Resume a local review round without repeating finished reviews. Never
  relaunch an optional run whose outcome is unknown.
- Retry an invalid report once, then treat it as a missing prerequisite.
- Continue or replace a delegated agent only under
  [Phase Delegation](../../delivery-common/references/phase-delegation.md).
  Replace a worker that cannot continue. Resume a waiting agent once, then
  report it blocked.
- Never resume an interrupted delegated cleanup. A standalone cleanup resumes
  only with its original confirmation.
- Continue an interrupted publication at its first open action. The guide and
  the cycle recover hosted reviews, triggers, replies, fix evidence and
  screenshots. Never repeat an uncertain upload.
- On Azure DevOps, keep an unconfirmed Work Item completion pending and never
  retry it blindly.

## Approvals

The user's request for this workflow on named targets covers, for each one:

- its worktree and task branch, checks, and ordinary checkpoint commits;
- an ordinary push of that branch, creating or reusing its PR, and keeping the
  PR's verification summary and security line current;
- on GitHub, the Codex review request when the guide calls for one, and replies
  and clearly settled threads in that review cycle.

Stricter user or repository rules win. Ask for everything the shared rules in
`../SKILL.md` list, and for:

- a disputed finding or thread, and any choice outside the settled design;
- another route for the security review;
- images the user must confirm in the PR, where the guide asks for it;
- proof or verification commands outside the existing approvals;
- merging without the recommended human reviewers;
- creating follow-up tasks;
- more review rounds or waiting, apart from the two cases below.

Two extensions need no question. Use each once per target, log it, then ask.
Neither applies when the user set a lower limit.

1. **One more focused local round** past the limit of three, only when checking
   a fix is all that remains. Count it as one in
   `userLimits.extraLocalReviewRounds`, the tier resolver's input.
2. **One more wait for an acknowledged Codex review** (GitHub), as long as the
   first. Continue the same cycle and trigger. A new post still needs approval.

## Suggested steps

Handle each target in this order. Each step names the rows to read.

1. **Prepare** (Prepare and dispatch). Call `task-start` with this workflow as
   its implementation brief. It checks readiness, prepares the worktree and
   baseline, and dispatches one worker per target. Check that the component
   skills and reviewers are available.
2. **Settle the work** (Shared understanding and preflight). The worker drafts
   `shared-understanding`, then `design-preflight-with-docs`, which runs
   `design-preflight`. You ask the user, or list the choices under `--auto`.
   For a High tier, `arena` may run as a step of the preflight.
3. **Implement** (Implementation). The worker implements and verifies, with
   `benchmark-checklist` for a number its report claims.
4. **Review locally** (Local reviews and focused follow-up; for Codex, also
   Local reviews through Codex). Run `change-review`,
   `change-adversarial-review` and `change-security-review` as the tier
   selects. `evaluate-skill` and `blast-radius` run here when their registry
   entries apply. Fix, then follow up on the fix.
5. **Publish** (Publication). Show the decision summary. Have a fresh agent run
   `pr-publish`. Check the published head yourself.
6. **Hosted review** (Hosted review; GitHub only). Make the guide's decision.
   When a review is due, have the worker run `github-pr-codex-review-cycle`.
   Assess its findings yourself.
7. **Merge** (Merge). Check the guide's gates, show the review record and the
   merge request, and wait for the confirmation.
8. **Clean up and report** (Report and cleanup). Verify the merge and its
   record. Have a fresh agent run `worktree-cleanup` with the merge evidence
   and the confirmed targets. Check task closure under the guide. List
   follow-up candidates, and use `task-create` for the approved ones.

On resume, read the row Resume, including after context compaction, and the row
of the recorded phase. Before reporting a stop, read Stopping report.

## After a failure

| What happened | Return to |
| --- | --- |
| The goal is unsettled | Shared understanding, after the user updates the task |
| The task is not ready | Report the reasons and any safe subset |
| A new design question appears | The user, then the preflight decision it changes |
| Verification fails, or a material finding is confirmed | Implementation, then verification and a focused review |
| The design or scope shifts | A new full local review |
| A required reviewer is unavailable | The same review, after its recovery |
| Publication fails | The first open publication action |
| The published head differs, or hosted fixes change it | Verification and local review, then the same PR |
| A merge check is pending or failed | The merge checks, after it settles |
| The review record does not match | Review decisions, before the merge or cleanup |
| Cleanup is interrupted or unsafe | `worktree-cleanup` on its own, with a new confirmation |
