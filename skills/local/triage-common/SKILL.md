---
name: triage-common
description: Shared ranking, detail reads and parallel work rules for GitHub and Azure DevOps triage. Do not invoke directly.
disable-model-invocation: true
---

# Triage Common

This is a helper skill for the triage skills. Do not use it directly.

Triage skills read `references/lenses.md` to choose the ranking lens and to
rank actionable items under it.
They read `references/detail-reads.md` to decide which items to read in
full.
They use `references/parallel-work.md` to report the current wave and
identify safe parallel groups.
