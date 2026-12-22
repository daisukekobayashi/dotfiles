# GitHub evidence for task-spec-review

Only for the explicit, read-only review of one GitHub issue.

## Target

Require an issue number (`#123` or `123`) or a GitHub issue URL for the
current repository. Reject a PR or another repository. Resolve the host,
owner and repository from the named remote or one unambiguous match.
Read local guidance such as `AGENTS.md`. Verify the host, owner, repository
and default branch with
`gh repo view https://<host>/<owner>/<repo> --json nameWithOwner,url,defaultBranchRef`.
Use `--repo <host>/<owner>/<repo>` on every issue and PR command.

## Evidence

- Fetch the issue with
  `gh issue view <number> --repo <host>/<owner>/<repo> --json number,title,body,labels,assignees,author,comments,url,state,createdAt,updatedAt,milestone`.
  Check the returned identity and keep the update time.
- Inspect direct same-repository issue and PR references from the body
  and comments with `gh issue view` and `gh pr view`. Use read-only
  `gh api` queries for missing relationship data. Do not follow external
  links or links inside linked items.
- Read native blockers with
  `gh api --hostname <host> --paginate repos/<owner>/<repo>/issues/<number>/dependencies/blocked_by`
  and children with
  `gh api --hostname <host> --paginate repos/<owner>/<repo>/issues/<number>/sub_issues`.
  Keep each repository, number and state. Check the state of each
  `Blocked by #<n>` in the body even if the blocker API fails. Report
  missing sources. Never substitute a local item for an external one.
- Check for duplicate or already-active work with
  `gh pr list --repo <host>/<owner>/<repo> --state open --limit 100 --json number,title,headRefName,body,url,closingIssuesReferences`.
  Increase a reached limit until complete or report the gap. Check
  implementation claims and linked issues against the resolved repository.

## Reporting

For revision, split or hold, include a short paste-ready **Suggested
GitHub Comment**. Never post it.
