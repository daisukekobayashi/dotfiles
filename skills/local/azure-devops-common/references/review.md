# Azure DevOps evidence for task-spec-review

Only for the explicit, read-only review of one Work Item.

## Target

Apply [Azure DevOps Context](context.md) before resolving the target.
Require a Work Item ID, Azure DevOps Work Item URL or unambiguous user
reference. Compare local remotes with `az devops configure --list`.
Reject another organization or project. Use the target Work Item read
to verify access, the ID and the project. Keep its revision.

## Evidence

- Fetch the Work Item with
  `az boards work-item show --id <id> --org <org-url> --expand all`.
- Inspect directly related Work Items and pull requests in this project
  only. Include `Predecessor` relations, `Blocked by #<id>` lines in the
  description and `System.LinkTypes.Hierarchy-Forward` children. Read
  each linked state with
  `az boards work-item show --id <linked-id> --org <org-url> --expand none --fields System.TeamProject,System.State`.
  Verify each project and its completed states before interpreting the
  results. Report missing sources.
- Check for duplicate or already-active work. Query active Work Items
  with relevant title terms when useful. List active PRs with
  `az repos pr list --org <org-url> --project <project> --repository <repo> --status active --top 100 --skip <offset>`.
  Page from zero through the last result. Match PR descriptions and
  source branches with the Work Item's pull request artifact links in
  this repository. Before ruling out a match on a possibly truncated
  description, read the full PR with
  `az repos pr show --org <org-url> --id <pr-id>` and check its identity.
  Report a match as unresolved if required evidence is missing.
