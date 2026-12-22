# Azure DevOps evidence for task-start

## Target

Read [Azure DevOps Context](context.md) first. Resolve the current
organization, project and repository. Require a Work Item ID and parse
every requested ID. In step 1 of task-start, verify local remotes,
extension and defaults before any service operation. Stop before fetching
if the requested target conflicts with that context. Use the targeted read
below to verify access. Stay in this project.

## Evidence

Fetch each Work Item once from the organization resolved above with
`az boards work-item show --id <id> --org <org-url> --expand all`.
Verify the project and its completed states. Hand off the item ID, revision, dependencies and
touched areas so later phases need not fetch an unchanged item again.

- Collect dependencies from `Predecessor` relations and from
  `Blocked by #<id>` lines in the description.
- Collect children from `System.LinkTypes.Hierarchy-Forward` relations.
  For each child and blocker, reuse a current result or read
  `az boards work-item show --id <linked-id> --org <org-url> --expand none --fields System.TeamProject,System.State`.
  Verify the project and its completed states. Hand off each link's kind, ID and state.
- Collect each Work Item's `Touched Areas` section when present. When it is
  absent, infer likely areas from the description and repository, and label
  them as inferred.
- List active PRs with `az repos pr list --org <org-url> --project <project> --repository <repo> --status active --top 100 --skip <offset>`.
  Page from zero through the last result. Do not request PR paths until
  both commit IDs match their respective live refs as described below.
  Never diff branch names or batch the diff with those checks.
  Match PR descriptions and source branches with the Work Item's pull
  request artifact links in this repository.
  Before ruling out a match on a possibly truncated description, read
  the full PR with `az repos pr show --org <org-url> --id <pr-id>`. If
  required evidence is missing, report the match as unresolved.
  For each PR, check its source and target names as
  `az repos pr list` returns them before running any command with them.
  When either name uses any character other than ASCII letters, digits,
  `/`, `.`, `_`, and `-`, it is not a **safe branch name**: skip that PR's
  comparison without writing the names into any command, report the PR and
  its branch as not compared, and continue. Otherwise run
  `node <script> -- '<target>' '<source>'`, where `<script>` is
  [`check-branch-name.mjs`](../../delivery-common/scripts/check-branch-name.mjs)
  resolved from this guide's directory. When it exits 3, or exits non-zero
  with stderr of one or more `unsafe branch name: ` lines and nothing else,
  skip and report that PR the same way and continue. On any other non-zero exit, including
  when the check cannot run, stop and report it. On exit 0, compare
  the active PR's source and target using `az repos ref list`. Match each
  exact ref name in its own authorized repository, including for forks.
  Never substitute a same-named branch or the last merge calculation.
  Use the environment in the local history check below for these local reads.
  Find the corresponding branches available as local or remote-tracking
  refs in `git show-ref`. Only if both full commit IDs match their respective
  live `objectId` values and the
  [local history check](../../triage-common/references/readiness.md#local-history)
  passes (non-shallow and no grafts), run
  `git diff --name-only --no-renames -z <target-id>...<source-id> --`
  with those IDs and read NUL-delimited paths.
  For missing, ambiguous or stale refs or IDs, or a failed
  or incomplete diff, report the comparison as unverified for parallel
  work only. Do not fetch or check out branches for this comparison.
