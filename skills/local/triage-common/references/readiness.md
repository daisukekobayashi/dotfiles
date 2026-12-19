# Readiness

Use the caller's resolved target and observations. Stop and report a mismatch
between the request, repository context and supplied evidence. Ask if the
target is ambiguous. Return a decision for each item and, when requested,
a separate assessment of the group. This read-only check never selects a
workflow, ranks items, changes files or starts work.

## One item

Keep the provider, repository, project when applicable, item ID and revision
(GitHub update time or Azure revision, if known) with the evidence. Exclude
closed issues and completed Work Items and report them separately.
Use the union of text and native blockers. Report any disagreement.
Keep GitHub blockers and children keyed by repository and number.
For Azure, interpret predecessor and child states using the project's
completed states.
Keep the caller's fallback on a failed read and identify the missing source.
Report a known incomplete dependency as blocked, and a dependency whose
state cannot be established as unresolved.

An open GitHub child or incomplete Azure child makes its parent a tracker
even when the text says nothing about children. Keep this separate from
blockers. If the child list is unavailable or incomplete, or a child's state is unknown,
retain known exclusions and mark an otherwise actionable item unresolved.
Identify ambiguous requests separately. Neither a tracker nor an unresolved
item is ready.

Report the classification and its reasons, outstanding dependencies, touched
areas (declared, inferred or unknown), conflicting work and missing evidence.
Keep provisional list evidence provisional. Specification quality is a
separate judgment. Review can find a clear specification for a tracker.

When a later request depends on an earlier result, recheck the target,
dependency and child links, their states and active changes even at the same
item revision. Keep still-valid evidence and revise affected decisions before
acting. An earlier decision grants no approval.

For advice only, use the touched areas and project instructions to identify
the requested checks. Keep a still-valid command on repeat requests. If a
new blocker prevents starting work, give the reason and the applicable
command for use after resolution. If scope changes, revisit verification and
review advice against the new paths. Return commands or recommendations
without running tests, launching reviews or invoking explicit-only workflows.

## Active work

Check open PRs and local worktrees, including the current one, for each item
before recommending or starting it. Match the exact target and requested
behavior against implementation links, PR descriptions and worktree changes.
A mention, similar title, branch name or shared path alone is only a lead.
Inspect plausible matches, including committed and local changes using the
commands below. Include worktrees with no task ID in their names. Keep
confirmed matches even if a file comparison fails.

Apply these results to an otherwise actionable item, even if its revision
is unchanged. Retain all known exclusions when more than one applies.

| Current evidence | One item | Parallel work |
| --- | --- | --- |
| No change after rechecking | Actionable | Assess the group |
| Open PR implements this task | Already represented | Exclude |
| Another worker implements this task | In progress | Exclude |
| New incomplete blocker | Blocked | Exclude |
| Active child | Tracker | Exclude |
| Unknown child state | Unresolved | Exclude |
| Incomplete PR or worktree list, or uncertain task match | Unresolved | Exclude |
| Unrelated work touches a shared file | Actionable | Conflict |
| Only the path comparison is missing | Actionable | Unverified |

An unavailable or truncated list cannot establish absence. Report the gap
and hold Start before any workspace change if duplicate work remains possible.
Never create a second workspace for the same task. Report multiple matching
workspaces as unresolved. When the only match is
one idle workspace for an otherwise actionable item, it remains actionable
for reuse only. Require Start's worktree preparation checks and stop if
reuse cannot be verified.

## Local history

For local PR and worktree comparisons set `GIT_NO_LAZY_FETCH=1`,
`GIT_NO_REPLACE_OBJECTS=1` and `GIT_OPTIONAL_LOCKS=0`. Never fetch, check
out branches or change a workspace to complete a comparison.

A shallow boundary or a graft can hide a nearer merge base even when both
commit IDs match and the diff succeeds. Before each three-dot diff, check
the repository or worktree that will supply it, using the same environment.

- Run `git -C <path> rev-parse --is-shallow-repository`. Skip the diff unless
  it succeeds and returns exactly `false`.
- Run `git -C <path> rev-parse --git-path info/grafts` to account for
  `GIT_GRAFT_FILE` and linked worktrees' shared metadata. Resolve a relative
  result against `<path>`. Check only metadata with `lstat` or equivalent.
  Never read or display the contents. Skip the diff unless the command
  succeeds, the path is unambiguous and the file is confirmed absent
  (`ENOENT`).

For a skipped diff, ambiguous merge base or other uncertainty about history,
report the gap and mark that comparison unverified for parallel work.
Keep independent provider evidence and local changes. A missing path
comparison alone does not block a single item.

## Group

Only assess a group when the caller is comparing items for parallel work.
Use the caller's open PR evidence and `git worktree list --porcelain`.
For each potentially overlapping worktree, pass its path as one argument.

- Only with a verified full base commit ID and a passing
  [local history check](#local-history), compare committed paths with
  `git -C <path> diff --name-only --no-renames -z <base>...HEAD --`.
- Even if the diff is skipped, fails or is empty, collect local changes with
  `git -C <path> status --porcelain=v1 --no-renames --untracked-files=all -z`.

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
