# Comparing the task-triage trial

This fixture explores a common recommendation step for
[GitHub](../../../../skills/local/github-issue-triage/SKILL.md) and
[Azure DevOps](../../../../skills/local/azure-devops-work-item-triage/SKILL.md).
It is outside the installed profiles. To reproduce from the repository root
after [setup](../../../../docs/testing.md#skill-compatibility-before-migration), run

```sh
node --test setup/test/skills-wiring-task-triage.test.mjs setup/test/skills-wiring-compatibility.test.mjs
```

## Observed in the simulation

The [test](../../skills-wiring-task-triage.test.mjs) maps each explicit
provider request from the [fixed replay](../../skills-replay.mjs) to an
explicit `task-triage` request for the same synthetic project. Both runs
matched the expected decision. Restore export (#7) was the core task,
Export preview (#8) was waiting for it, and #7 alone was ready. The Azure
decision also carried a provisional flag. The normalized replay omits the
original row count and does not compare that field.

The additional cases use the existing rules as the basis for independent
expectations. They suggest the following split.

- **Shared judgments.** On equivalent inputs, both providers recommended
  #23 for the import path, excluded tracker #6 and blocked #24, and grouped
  #23 with #20. Item #21 touched a child of the import path. Items #5 and #22
  overlapped active work. Missing areas (#25) and list-only evidence (#26)
  kept items out of that group without removing them from the current wave.
- **Provider evidence.** Closing an external GitHub #7 released #9 even
  with local #7 still open. The Azure example used the project's completed
  state `Done`, so `Resolved` still blocked #2. At 1,000 or more unfiltered
  rows, or with no original count, Azure rankings, exclusions and parallel
  suggestions were provisional.
- **Invocation and effects.** An unnamed request never selected the candidate.
  Missing or ambiguous context prompted a question and contradictory evidence
  stopped the trial. With distinct Azure repositories, a delegated target
  alone still prompted for the user's choice, as required by the
  [Azure resolution rules](../../../../skills/local/azure-devops-common/references/context.md#repository-resolution).
  None of these paths reached a provider read. Successful
  paths announced one target and read only that target. No external write,
  repository edit, worktree creation or implementation start was attempted
  through the simulated interface. The compatibility controls check that
  each such attempt fails comparison.

## Scope of this evidence

Inputs are synthetic, already resolved snapshots. Repository keys are
`owner/repo` or `organization/project/repo` with simple lowercase fixture
names. Each snapshot supplies open items, verified incomplete local
`blockedBy` IDs, any native links, known state meanings, and repository-relative
paths for touched areas and active changes. The trial normalizes POSIX
paths before ranking or grouping. The root (`.`) overlaps every path,
and `src/` overlaps `src/export` while `src/exports` stays distinct. The
[deliver lens](../../../../skills/local/triage-common/references/lenses.md)
is sampled only where a known core feature outranks ordinary work. The
fixture identifies it by feature or the exact `src/<core>` area. It keeps
input order for remaining ties and takes one disjoint group in that order.
These cases have no additional ordering or contract dependencies.

The test runs the candidate function. Existing skill invocation limits and
the [trial instructions](SKILL.md) receive static checks. The simulation
does not establish actual agent behavior, discovery, live reads, detail
selection, full ranking parity or absence of effects outside the recorder.
No shared production rule was extracted. To withdraw the trial, remove
this fixture directory and its dedicated test. The original workflows,
external `triage`, profile contents and replay controls require no change.
