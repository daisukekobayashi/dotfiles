# GitHub evidence

- Target. Verify the checkout, host and owner/repository before reading.
  Confirm github.com, nameWithOwner and defaultBranch in `repository`.
  Scope every subsequent request to the resolved host and repository.
- Overview. Page from 1 through open `issues` (number, title, labels,
  milestone, assignees, updatedAt, createdAt, URL) and open `pulls`
  (number, title, headRefName, body, URL, closingIssuesReferences).
  Check implementation claims and closing links in this repository.
  Continue past list limits or report incomplete coverage.
- Relationships. Page `blockers` and `children` for each issue from 1.
  Keep each linked repository and number, including external blockers
  with the same number. Only closed is complete. Open blocks or makes
  a parent a tracker. Unknown states stay unresolved. On blocker API
  failure use text blockers and keep successful child reads.
- Details. Read `issue` by number for state, body, comments and
  `Touched Areas`. Resolve `Blocked by #<n>` via `issue-state` for
  missing states. Check item identity and repository on every reply.
- Signals. Use labels and milestones for core features, labels for
  severity and priority, both plus body for regression and release risks.
- Paths. For potentially overlapping PRs read `pull-files` by number.
  Check file count against changedFiles and flag incomplete comparisons.
- Report open issues and PRs, use issue numbers and suggest
  `$github-issue-start #<n>` only if applicable.
