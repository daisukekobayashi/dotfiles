# Parallel Work

Report every actionable item with no outstanding blockers in the current
wave, including provisional placements from list data alone. Keep the full
wave visible even when no safe parallel group exists.

Group only verified items in both the current wave and the
[detail band](detail-reads.md#detail-band). Mark list-only items and items
whose areas remain unchecked as unverified for parallel work.

## Conflicts

- Flag conflicts with open PRs and other worktrees, including uncommitted
  changes. Leave affected items out of parallel groups. If a relevant
  comparison is unavailable, mark the item unverified.
- Require disjoint touched areas. Check parent and child paths and shared
  resources such as schemas, configuration, migrations, lockfiles, job
  orchestration and public interfaces. Include shared schema, config,
  workflow and policy decisions. Report likely overlaps.
- Exclude ordering dependencies even across different paths, for example
  when one item defines policy or workflow behavior another relies on.
