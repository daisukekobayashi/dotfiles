# GitHub PR publication

Use only with `pr-publish`. Its **Resolve the target** section defines the
branch checks and `<push-script>`. Use its **Push the branch** unchanged.

### Resolve the target

- Resolve the remote repository with `gh repo view --json nameWithOwner,url,defaultBranchRef`.
- Resolve the push remote and the **head repository** by the **push target rule**: push only to the remote the user names, or the single remote that names the repository, with an explicit `<branch>:refs/heads/<branch>` refspec; with more than one remote and none named, ask. Run `node <push-script> resolve --github '<host>' '<owner>/<repo>'` with the resolved repository's `url` host and `nameWithOwner`, writing the host into the command only when it uses solely ASCII letters, digits, `.`, and `-`, optionally followed by `:` and digits, and `<owner>/<repo>` only when it uses solely ASCII letters, digits, `.`, `_`, `-`, and one `/` (otherwise stop and report), adding `--remote '<name>'` when the user names a remote that uses solely ASCII letters, digits, `/`, `.`, `_`, and `-` (ask again for any other name). On exit 0, line 1 is `<remote>` and line 2 is the head repository `<owner>/<repo>`. On exit 3, stop and ask the user to name the remote, listing the candidates it reports; stop and report any other status.

### Create or reuse the PR

- Use the `pr-create` skill for the target branch on GitHub. Pass the actual
  publication request, approvals, both repositories and refs, full pushed SHA
  and prior PR lookup result (number or confirmed absence).
- Only for `task-delivery` or `agent-workflow`'s `delivery`, forward its screenshot selection under **Verification screenshots**, digest and explicit approvals unchanged. Stop on a target or revision change. Standalone publication never discovers or attaches files.
- Pass the push remote and the head repository `<owner>/<repo>` from **Resolve the target**; that skill uses them as given and opens a PR from another repository than the base as `--head <owner>:<branch>`.
- That skill should use a pull request template when present and a minimal generic body when no template exists.
- That skill should apply its related issue rules: `Closes #123` for issues fully completed by the PR, and `Refs #123` for parent trackers, partial work, follow-ups, or context.

### Confirm the PR

- Return any screenshot outcomes, missing roles and uncertainty in the delegated report's `Verification:` rows, separately from the exact verification summary. A partial or uncertain create goes back to the coordinator for reconciliation before any other action. Never repeat creation to recover attachments.
- Run `gh pr view <number> --json number,url,title,state,baseRefName,headRefName,headRefOid,headRepository,headRepositoryOwner` with the PR number returned by `pr-create`. Verify the head repository from **Resolve the target** as well as the published SHA.
