# Azure DevOps PR publication

Use only with `pr-publish`. Its **Resolve the target** section defines the
branch checks and `<push-script>`. Use its **Push the branch** unchanged.

### Resolve the target

Read [context](context.md). Resolve organization, project, repository and default branch.

- Resolve the push remote by the **push target rule**: push only to the
  remote the user names, or the single remote that names the repository,
  with an explicit `<branch>:refs/heads/<branch>` refspec; with more than one
  remote and none named, ask. Run `node <push-script> resolve --azure '<org>'
  '<project>' '<repo>'` with the resolved organization, project, and
  repository, percent-decoded (`My Project`, not `My%20Project`), writing
  each into the command only when it uses solely ASCII letters, digits,
  space, `.`, `_`, and `-` (otherwise stop and report),
  adding `--remote '<name>'` when the user names a remote that uses solely
  ASCII letters, digits, `/`, `.`, `_`, and `-` (ask again for any other
  name). It matches the accepted remote URL
  shapes from the common context. On exit 0, its output is `<remote>`. On
  exit 3, stop and ask the user to name the remote, listing the candidates
  it reports; stop and report any other status.

### Publication hold

Before committing or pushing, inspect any matching active PR for enabled auto-complete.
If its status is unknown, stop. If enabled, hold publication for an explicit decision: a push could merge
the PR before separate merge approval. Do not silently disable it.

### Create or reuse the PR

Use `pr-create` to create or resolve the PR on Azure DevOps. Include both
repositories and refs, full pushed SHA and prior PR lookup result (number
or confirmed absence).
Pass along the actual publication request, exact target, existing approvals,
  known Work Item IDs, completion scope, and the user's state-transition intent.

### Confirm the PR

Verify the PR with `az repos pr show`, including the source commit.
Check the authorized Work Item links and report any missing or uncertain
links separately from the PR outcome.
