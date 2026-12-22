# Azure DevOps PR evidence

Read [context](context.md) before resolving the target. Verify organization,
project and repository against git remotes and `az devops configure --list`.
Reject a URL outside that exact target. Scope each operation explicitly.
With no ID or URL use the current branch's unique active PR in this
repository. Verify that source identity before accepting the match.

Resolve the ID within the verified repository before any organization-wide
ID lookup. Confirm the returned repository and PR identity and track the
reviewed source and target commits.

1. Resolve and fetch the PR with `az repos pr show`.
2. Fetch linked Work Items with `az repos pr work-item list`.
3. Fetch policy state with `az repos pr policy list`.
4. Fetch reviewers with `az repos pr reviewer list` when useful.
5. Fetch comments/thread state with Azure CLI if available, otherwise use
   read-only Azure DevOps REST API fallback when target resolution is certain.
6. Inspect the diff.
   - Prefer Azure DevOps CLI or REST diff when available.
   - Otherwise use read-only git fetch and local diff without changing branches.
