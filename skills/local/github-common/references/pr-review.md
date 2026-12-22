# GitHub PR evidence

Confirm the GitHub host and owner/repository against the local remote.
Use `gh repo view --json nameWithOwner,url,defaultBranchRef` and check
the result before PR reads. Scope all calls to the verified host and
repository. With no number or URL use
`gh pr view --json number,url,headRefName,baseRefName` on the current branch.
Confirm the source branch and repository before accepting a match.

1. Resolve and fetch the target PR.
   - Use `gh pr view <number> --json number,headRefOid,baseRefOid,title,body,author,baseRefName,headRefName,isDraft,mergeable,reviewDecision,labels,assignees,comments,reviews,url,state,createdAt,updatedAt,additions,deletions,changedFiles,files,commits,statusCheckRollup`.
   - Fetch the diff with `gh pr diff <number> --patch`.
   - If GitHub authentication, permissions, or network access blocks the read,
     report the blocker and stop.
2. Fetch CI state.
   - Use `gh pr checks <number>` when available.
   - Treat failing required checks, failing tests, build failures, or unknown
     required CI as review evidence.
3. Fetch review comments with thread state when possible.
   - Do not rely only on flat PR comments when thread state matters.
   - Use a read-only GraphQL query through `gh api graphql` to fetch
     `reviewThreads` with `isResolved`, file path, line, and comments when
     available.
   - If thread state cannot be fetched, state that thread resolution state was
     not verified.
4. Inspect linked issues.
   - Parse same-repository issue references from the PR body, branch name,
     commit messages, comments, and closing keywords.
   - Fetch linked issues one level deep with `gh issue view`.
   - Do not traverse links found inside linked issues.
