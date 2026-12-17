---
name: task-triage
description: Use only when the user explicitly names task-triage in the isolated triage trial. Recommend work from a supplied GitHub or Azure DevOps snapshot without starting it.
disable-model-invocation: true
---

# Task triage trial

Use only the synthetic inputs and in-memory operations in this fixture.
Do not contact services, edit files, create worktrees or start implementation.
Never invoke either provider's explicit-only workflow or the external `triage`.

Use [triage](triage.mjs) as the decision procedure. The caller supplies the
user's skill name, any provider or target they specified, any previously
bound target and independent local evidence. A delegated target alone
cannot select this skill.

1. Resolve the target before reading. Ask on missing or ambiguous evidence.
   Stop on conflict. Announce the verified repository, then read its
   supplied overview. Ask if the core feature is unknown.
2. Report the next item with its reason, excluded items and blockers,
   the current wave, unchecked areas, conflicts with active work and
   a safe parallel group if one was found. When the Azure overview may
   be incomplete, mark the entire recommendation provisional.
3. Stop at the recommendation. See the [comparison](README.md) for the
   supported subset of the default `deliver` lens and the trial's limits.
