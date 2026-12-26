---
name: triage-common
description: Shared readiness checks for GitHub and Azure DevOps review, triage and Start, plus ranking, detail reads and parallel work rules for triage. Do not invoke directly.
disable-model-invocation: true
---

# Triage Common

Creation skills read [task planning](references/task-planning.md) to split
proposed work, order dependencies and plan acceptance checks.

Review, triage and Start share the [readiness check](references/readiness.md).
It returns evidence for a decision. Only the caller chooses what to do next.
Do not use this skill directly.

The task, PR and cleanup entries run
[`resolve-task-target.mjs`](scripts/resolve-task-target.mjs) before any service
access to identify the service, repository and guide. Its `--help` gives
the options, verdicts and exit codes.

Triage skills read `references/lenses.md` to choose the ranking lens and to
rank actionable items under it.
They read `references/detail-reads.md` to decide which items to read in
full.
They use `references/parallel-work.md` to report the current wave and
identify safe parallel groups.
