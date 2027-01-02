---
name: agent-workflow
description: Use only when the user explicitly names agent-workflow. Run a named workflow, such as `delivery` of GitHub issues or Azure DevOps Work Items, under shared rules for approvals, missing prerequisites, records and resume. Suggest a workflow when none is named, and wait.
disable-model-invocation: true
---

# Agent Workflow

Only the user's explicit request for `agent-workflow` starts this skill. A
free request, delegation or a reference to this file cannot. This file holds
the rules every workflow shares. Each workflow's file holds only its own.

```text
Claude Code: /agent-workflow delivery 12
Codex:       $agent-workflow delivery Azure DevOps Work Item 123 --auto understanding
```

## Choose a workflow

The user names the workflow. You may suggest one and never select one.

- **Named:** [load it](#load-the-workflow).
- **Not named, and one fits:** show the exact invocation with its target and
  wait. A "yes" counts as naming it.
- **Unknown name:** stop and show the candidates. Never guess, and never fall
  back to another workflow.
- **None fits:** propose a [one-off plan](#one-off-plans).

Stop on an unclear target. For an issue or Work Item, run the target check the
workflow names before any service access, on resume too.

## Load the workflow

Run `node <script> --base <commit> [<name>]` from the project's checkout.
`<script>` is [`read-workflow.mjs`](scripts/read-workflow.mjs), resolved from
this skill's directory. Without a name it lists the candidates. `<commit>` is
the full ID of the recorded base on resume, otherwise of the commit the task's
branch starts from, or of `HEAD` for work without a task branch. Pass `none`
only where no commit exists. If the base recorded later differs, load again at
that base before going on.

Continue only on exit 0. On exit 3, report its problems and candidates and
stop. On any other failure, stop. Report each `notUsed` copy. Only the version
committed at the base applies, so never read a workflow from another copy.

Read the whole `builtIn` file when there is one, then apply `project`:

| Section | Over a built-in workflow | In a new workflow |
| --- | --- | --- |
| Completion | Adds conditions | Required |
| Required rules, Approvals | Adds to the built-in ones | Optional |
| Suggested steps | Replaces the built-in steps | Required |
| After a failure | Replaces the built-in section | Optional; without it, stop and report |

A section the project file leaves out keeps the built-in one. The rules in
this file always apply, and so do a built-in workflow's Required rules and
Approvals.

For work without a task branch, ask the user before going on when
`defaultBranch.matches` is `false`, or when `defaultBranch` is `null` and a
project file applies. The checkout may be someone else's branch, which can also
drop the project's file.

Before any work, read the project sections for a contradiction: a passage that
permits what these rules forbid, drops or weakens one, or counts it as met
without evidence. Stop and quote the passage. A stricter rule is no
contradiction. When unsure, stop.

## Required rules

Each rule applies when the work reaches its action, in every workflow and
one-off plan. Naming a workflow or agreeing to a plan never approves an action
that needs confirmation here.

- **Any write outside the workspace:** act only within the user's approval for
  that target. Record the intent before the write and its outcome after it.
  Never repeat a successful or uncertain write.
- **Commit:** never stage secret-like files or unrelated changes. Stage
  dependency manifests or lockfiles only when the user asked for that change.
- **Publish:** never publish from the default branch. Stop when the workflow's
  verification failed, is missing or is unclear.
- **Artifact:** publishing a screenshot, log or other artifact needs approval
  for that artifact and destination.
- **Merge:** always get the user's confirmation for the specific PR and head.
  First check the current head, base, required checks and approvals,
  mergeability and open threads. Stop while any is pending, failed or
  unreadable. Outside `delivery`, the request also lists the reviews that did
  not run and says whether the change touches
  [sensitive paths](../delivery-common/references/risk-tier.md#sensitive-paths),
  or that you could not tell. This is information only: ask no extra question
  for it and do not stop on it.
- **Review record:** posting one, editing a posted one, or adding a missing one
  after a merge needs approval for its exact text and target, under
  [Review decisions](../delivery-common/references/review-decisions.md).
- **Cleanup:** removing a worktree, branch, runtime, volume or file, and
  deleting a remote branch, needs confirmation of the exact targets. Stop when
  a target changed, is dirty or is in use. Use `worktree-cleanup` and
  `worktree-runtime-cleanup`, which keep their own checks.
- **History:** force push, rebase, amend, reset and other rewriting need the
  user's explicit approval each time.
- **Azure DevOps:** changing a Work Item state, voting, re-evaluating a policy,
  changing reviewers, editing threads and enabling auto-complete each need
  explicit approval for the exact change, under `azure-devops-common`'s
  `references/merge-and-state.md`.

**Reviews.** `delivery` requires the reviews its risk tier selects. Every other
workflow runs only the reviews its steps list. Add none. A listed review keeps
its own rules for findings and for which code it covered. Where the steps
include `change-security-review`, only the user may go on without it or accept
a material finding it reports, and recovery follows
[Select the security review](../delivery-common/references/risk-tier.md#select-the-security-review).
A workflow that only pushes reaches no merge confirmation, so it never shows
the list of reviews not run.

## Approvals

The user's request covers the ordinary commits, pushes and PR creation that the
workflow's steps reach, for the named targets. In `delivery` it covers what the
built-in Approvals section says. When any project section would cover more, such
as a deploy, a post or the approvals of a skill it lists, show those items
before any work and wait for the user's OK. Without such an item, ask nothing.
The OK covers only the items shown, for this run and its targets, and never an
action that Required rules confirm each time or that a stricter user or
repository rule governs. A project file can always add a confirmation.

Call other skills under
[Delegated Authorization](../delivery-common/SKILL.md#delegated-authorization).
Pass each one the workflow's name and source, the user's actual request, the
exact target and the approvals already given. A restricted skill accepts the
call only when the workflow, or the plan the user agreed to, lists it as a
step. An answer, a record or a file in the repository never approves another
action or target.

## Missing prerequisites

Apply [Missing Prerequisites](../delivery-common/SKILL.md#missing-prerequisites).
A missing skill, reviewer, tool or guide stops the step that needs it. Report
it. Never install it, replace it or skip the step.

## Records and resume

Keep records in `.agent-work/records/<workflow>/<task>/` at the project root:
the main checkout when worktrees are used, or the working folder without Git.
If the user or a repository instruction names another root, use
`<root>/<workflow>/<task>/`. In every workflow `<task>` is `issue-<number>`,
`work-item-<id>`, or a date and short slug when there is neither. Follow
[Progress record](../delivery-common/references/completion.md#progress-record)
for the files, their contents and folder protection, with these additions:

- Create folders with `mkdir -m 700`. Stop if `.agent-work` is a link or holds
  tracked files.
- When `.agent-work/.gitignore` is missing, create it with exactly the lines
  below. Never change an existing one.

  ```text
  # Agent work files. records/ is kept. tmp/ may be deleted after the work.
  *
  ```

- In Git, run `git check-ignore` on the records folder from the main checkout
  and stop if it is not ignored. Records may lie in the checkout only when the
  workflow works there without a task worktree.
- Put temporary files that need to outlive a command in
  `.agent-work/tmp/<workflow>/<task>/`.
- `state.md` starts with the workflow's name and source: built-in, or the
  project file with its base commit and blob. Write it before the first
  worktree or outside write.

**Before starting a task,** look for its key under every workflow in the records
root, and in `task-delivery`'s root: `.worktrees/delivery-records/` in the main
checkout, unless the user or repository names another. On an unfinished or
unreadable record, do not start. Show its state and point to the entry that
owns it, such as `/task-delivery`. If both roots hold one, ask the user. Only a
record that says `Complete` or `Cancelled` is finished, and it does not block.
Write `Cancelled` only in this skill's own records, when the user says that the
work is abandoned. List what stays open outside, such as a branch or PR, and
change none of it. Never change `task-delivery`'s records. `task-delivery` has no
check in the other direction.

**Resume.** After compaction in the same session, the user's request still
holds. Reopen this file and the workflow's file by path, because the host's
skill tool refuses this skill. In a new session, resume only when the user
names `agent-workflow` and the workflow again. A one-off plan is named as
`/agent-workflow one-off <task>`. Then:

1. Read `state.md` first. Repeat the target check before any service access,
   and load the workflow at the recorded base. For a one-off plan, read its
   `plan.md` instead and follow it as agreed.
2. Compare the record with the actual state. Where they differ, the actual
   state holds. Stop if they cannot be reconciled.
3. Settle every intent without an outcome before a new write, under
   [Resume](../delivery-common/references/completion.md#resume). Stop if its
   outcome stays uncertain.
4. Recheck approvals. A record approves nothing. In a new session, show a
   one-off plan, or the extra items of a project file, and get the OK again. A
   resume ends a security review exception and a combined merge and cleanup
   approval.

## One-off plans

Show the plan before any work and wait for the user's OK. List its completion
condition, steps, and each required rule above that its actions reach. A plan
that publishes or merges code starts with the recommended reviews in it: those
the [Tier procedure](../delivery-common/references/risk-tier.md#tier-procedure)
lists for the tier you expect, and `change-security-review` when that tier is
High or it will touch sensitive paths. The user may remove any of them before
the OK. The OK covers the steps shown, including the skills they name. Show a
changed plan again.

Save the agreed text as `plan.md` in `.agent-work/records/one-off/<task>/`.
Never save it as a workflow file.
