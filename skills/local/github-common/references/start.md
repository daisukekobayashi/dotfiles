# GitHub evidence for task-start

## Target

Resolve the current repo and its host from local git context. Require an
issue number. Parse every `#<issue>` and stay in this repository. Use the
local remotes verified in step 1 of task-start. Stop before fetching if the
requested target conflicts with that context.

## Evidence

Fetch each issue once from the repository resolved above, with the GitHub plugin or `gh issue view <number> --repo <host>/<owner>/<repo> --json number,title,body,state,url,updatedAt`. Hand off the URL, update time, dependencies and touched areas so later phases need not fetch an unchanged body again.

- Collect dependencies from `Blocked by #<n>` lines in each body and from `gh api --hostname <host> --paginate repos/<owner>/<repo>/issues/<number>/dependencies/blocked_by`. If the blocker API fails, use the body lines and report the gap.
- Separately read children with `gh api --hostname <host> --paginate repos/<owner>/<repo>/issues/<number>/sub_issues`. Hand off each relationship's kind, repository, number and state. Keep successful reads if another source fails.
- Collect each issue's `Touched Areas` section when present. When it is absent, infer likely areas from the body and repository, and label them as inferred.
- Resolve each text blocker's current state with `gh issue view <n> --repo <host>/<owner>/<repo> --json number,state` unless already known from this read.
- List open PRs with `gh pr list --repo <host>/<owner>/<repo> --state open --limit 100 --json number,title,headRefName,body,url,closingIssuesReferences`.
  Check implementation claims and linked issues against the resolved repository.
  If the limit is reached, increase it until coverage is complete or report the gap.
- For potential overlaps, compare `gh pr view <number> --repo <host>/<owner>/<repo> --json files,changedFiles` and flag incomplete file lists.

## Preparation

For both new and reused worktrees, if the user has not specified a base,
only a documented repository convention qualifies in step 2 of the shared
procedure.
