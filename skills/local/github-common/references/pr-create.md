# GitHub PR creation

Apply the `pr-create` entry checks before step 1.
A delegated call without the prior PR lookup result must stop here.
Never perform a replacement lookup to complete a missing handoff.

Keep every GitHub operation scoped to the
resolved host and repository. Never accept a prompt to push.

1. Resolve the repositories.
   - Resolve the remote repository with `gh repo view --json nameWithOwner,url,defaultBranchRef`. This is the PR **base repository**; `<base host>` is the host of its `url`.
   - Resolve the **head repository**, the `<owner>/<repo>` the branch was pushed to. Use the push remote and `<owner>/<repo>` that `github-pr-publish` passes, as given. For direct creation use a head `<owner>/<repo>` the user names if supplied. Otherwise, when the skill is invoked directly, resolve it by the push target rule in `github-pr-publish` (Resolve the target): run `node <push-script> resolve --github '<base host>' '<owner>/<repo>'` with the base repository's `nameWithOwner`, writing the host into the command only when it uses solely ASCII letters, digits, `.`, and `-`, optionally followed by `:` and digits, and `<owner>/<repo>` only when it uses solely ASCII letters, digits, `.`, `_`, `-`, and one `/` (otherwise stop and report), adding `--remote '<name>'` when the user names a remote that uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`, where `<push-script>` is [`check-push-target.mjs`](../../delivery-common/scripts/check-push-target.mjs) resolved from this guide's directory. On exit 0, line 2 is the head repository. Otherwise stop and ask the user to name the head `<owner>/<repo>` or the remote; do not fall back to a bare `--head <branch>`.
   - Stop and report the head owner unless it is a **safe owner name**, using only `[A-Za-z0-9-]` and not starting with `-`. Check it before any command uses it, including an owner that `github-pr-publish` passes.
   - The PR is **cross-repository** when the head repository differs from the base repository, compared case-insensitively.
   - Verify the published branch on the base host in that head repository.
2. Find an optional pull request template.
   - Check these paths in order:
     - `.github/pull_request_template.md`
     - `.github/PULL_REQUEST_TEMPLATE.md`
     - `.github/PULL_REQUEST_TEMPLATE/*.md`
   - If multiple files exist under `.github/PULL_REQUEST_TEMPLATE/` and the right one is not obvious from the user request, stop and ask which template to use.
3. Apply the related issue rules.
   - In the related issues section, use `Closes #123` when this PR fully
     satisfies the issue acceptance criteria and the issue should close when the
     PR merges.
   - Use `Refs #123` for parent trackers, umbrella issues, design/context
     issues, partial implementation, follow-up work, or related issues that are
     not fully completed by this PR.
   - Prefer `Closes` as the canonical auto-close keyword. Use `Fixes` only when
     the repo or user explicitly wants bug-fix wording. Do not use `Relates to`;
     use `Refs` for non-closing relationships.
   - For multiple completed issues, repeat the keyword for each issue, for
     example `Closes #123` and `Closes #124`, then add any parent tracker as
     `Refs #316`.
   - Do not use an auto-closing keyword for a parent tracker unless this PR
     completes the whole tracker.
4. Avoid duplicate PRs.
   - Scope all PR commands to the resolved base host and repository.
   - Check open PRs in the base repository for this source repository and
     branch across all bases. Inspect the matching PR with `gh pr view <number> --json number,url,state,headRefName,baseRefName,headRefOid,headRepository,headRepositoryOwner`.
   - Apply the shared identity and prior lookup checks before reuse.
   - If a PR exists and its head repository is the head repository (`headRepositoryOwner.login`/`headRepository.name`, compared case-insensitively), return that PR and do not create another one.
   - If a PR exists with another head repository or none, stop and report its number, URL, and head repository; do not create or reuse a PR.
5. Create the PR.
   - With a delivery screenshot selection from `github-issue-delivery` (Verification screenshots), follow **Create with screenshots** below in place of the ordinary command. Without one, including standalone use, never attach files.
   - Use `gh pr create --base <base> --head <branch> --body-file <tmp-file>`.
   - For a cross-repository PR, pass `--head <owner>:<branch>` with the head repository's owner instead of `--head <branch>`.
   - If a title is not provided, derive a concise title from the branch name and recent commits.
6. Verify the result.
   - Run `gh pr view <number> --json number,url,title,state,baseRefName,headRefName,headRefOid,headRepository,headRepositoryOwner` with the PR number from step 4 or the URL `gh pr create` printed.
   - Stop and report unless the PR's head repository is the head repository.

## Create with screenshots

Only accept the coordinator's separate approvals through `github-pr-publish`
for a new PR. Match the checked selection and its digest to those approvals,
the resolved repositories, refs, published SHA and verified files. Recheck
the delegation, log the intent with the selection path and digest, and run
[create-with-screenshots.mjs](../scripts/create-with-screenshots.mjs) once:

```text
node <script> -- <selection.json> <selection-sha256> <title> <tmp-file>
```

Pass literal arguments. Keep the safe body from step 3 free of local image
references, even as placeholders. The helper adds an ordering key and lets
`gh pr create --attach` append Markdown using approved copies with public-safe
names and role labels. It checks the source SHA and binds the CLI's PR URL
to one GraphQL snapshot of the creator, target, unedited body and appended
references, including after a nonzero CLI exit.

- Exit 0: record the PR and each role and asset ID, then verify under step 6.
- Exit 2 with `unavailable`: no transmission (for example Enterprise Server, no `--attach`,
  insufficient push access, more than 50 images or an image over 10 MiB).
  Report the limitation. Only for optional attachments, recheck the source
  head, existing PR and prior intents before ordinary summary-only creation.
- Otherwise stop, record observed outcomes and return them to the coordinator.
  Preserve the private `.attempt` directory beside the selection. Never
  recreate the selection to bypass it or fall back after an uncertain write.
