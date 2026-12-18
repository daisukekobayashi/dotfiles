# Readiness

Use the caller's resolved target and observations. Return a decision for
each item and, when requested, a separate assessment of the group. This check
does not rank items, create worktrees or start workers.

## One item

Keep the provider, repository, project when applicable, item ID and revision
with the evidence. Report a closed issue or completed Work Item separately
and exclude it from actionable work. Use the union of text and native blockers. Report any
disagreement. Keep GitHub dependencies keyed by repository and number.
For Azure, interpret predecessor states using the project's completed states.
Keep the caller's fallback on a failed read and identify the missing source.
Report a known incomplete dependency as blocked, and a dependency whose
state cannot be established as unresolved. Identify trackers and ambiguous
requests separately. Neither a tracker nor an unresolved item is ready.

Report the classification and its reasons, outstanding dependencies, touched
areas (declared, inferred or unknown), and any conflicting work. Distinguish
an item already being implemented from an unrelated change to a shared file.
Keep provisional list evidence provisional. A missing path comparison can
prevent parallel work even when the item could be handled alone.

When a later request depends on an earlier result, recheck the target and
facts that can invalidate it, including blocker states and active changes.
Do not transfer an earlier decision to another item or use it as approval.

## Group

Only assess a group when the caller is comparing items for parallel work.
Use the caller's open PR evidence and `git worktree list --porcelain`.
For each potentially overlapping worktree, compare the committed paths
against the relevant base and collect local changes even on an empty diff.
Use a verified full base commit ID and pass each worktree path as one argument.

```text
git -C <path> diff --name-only --no-renames -z <base>...HEAD --
git -C <path> status --porcelain=v1 --no-renames --untracked-files=all -z
```

Read NUL-delimited paths. Strip only the two status columns and following
space from each status record. Keep both sides of renames, including staged
changes, and include untracked files even when local settings hide them.
If the base, path list, touched areas or relevant PR comparison is unavailable
or incomplete, report that comparison as unverified. An empty comparison
requires a successful read. Count a verified workspace belonging to the same
task as its own work, never as a sibling's workspace.

Apply [conflicts](parallel-work.md#conflicts) to the proposed set. Return
which items conflict, why, and which comparisons remain unverified. Triage
may suggest a smaller group. Start needs a decision on the whole request.
