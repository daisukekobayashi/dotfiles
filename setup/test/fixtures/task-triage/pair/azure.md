# Azure DevOps evidence

- Target. Apply installed `azure-devops-common/references/context.md`
  to the synthetic remotes, extension, defaults and authorized access.
  Respect the user-named remote. On distinct Azure targets only the
  user may choose, even with a delegated target. Ask before reading.
  Stop before reading on conflict between defaults, checkout, request
  or delegation. Confirm dev.azure.com, organization/project/
  repository and defaultBranch in `project`. Check scope on every reply.
- Overview. Use project query guidance and its projection or `query` for
  active candidates in the resolved project by name (never @project).
  Request ID, title, state, type, tags, iteration, severity and priority.
  Report possible missing fields beyond the 800-character projection
  budget. Prefer unfiltered JSON. At 1,000 or more raw rows before any
  filtering or if rawCount is unavailable, warn in Current State and mark
  ranking, blockers and parallel recommendations provisional.
- Relationships. Read `relations` per candidate for predecessors,
  children, parents and PR artifacts. Use known states or `linked-state`.
  Verify organization, ID and project. Interpret each in its project's
  `completed-states`. Never guess completion. Incomplete predecessors
  block and incomplete children make a tracker.
- Active PRs. Page `active-prs` in this repository from offset zero to
  the end. Match artifact links, branches and descriptions. Before ruling
  out a truncated match read the full `pr-description`. Missing evidence
  leaves it unresolved.
- Details. Read `fields` for state, description, repro steps, acceptance
  criteria and comment count. On TF51535 use `fields-except` without
  the named field. For positive counts read `comments` through all
  continuation tokens. Report unread comments and keep that item in the
  band. Collect `Touched Areas` and `Blocked by #<id>` from text.
- Signals. Use tags, iteration and parent Epics or Features for core work,
  reading `parent` as needed. Use severity then priority fields, and
  tags, iteration and description for regressions and release blockers.
- Paths. After the band stabilizes, check each possible overlapping PR's
  exact live source and target refs in their own authorized repositories,
  including forks. Match both full IDs to local refs before a separate
  comparison. Apply readiness's local history check to both. Never use
  branch names or a last merge result for the diff. Compare target...source
  by full ID with renames off and NUL-separated paths. Treat missing,
  ambiguous or stale evidence or failed diffs as unverified for grouping.
- Report candidate Work Items and active PRs. Explain unverified items
  on the current wave line. Suggest `$azure-devops-work-item-start <id>`
  only if applicable.
