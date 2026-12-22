# Azure DevOps Work Item creation for task-create

## Target and draft

Read [Azure DevOps Context](context.md) before resolving the target.
For an offline draft use only the supplied organization, project,
repository and local files. Otherwise verify the extension, compare
local remotes with `az devops configure --list` and verify access.
Stop on any conflict or unresolved target. Show the organization,
project, repository, branch and intended Work Items before submission.
Scope operations explicitly to the verified organization and project.

- Use `docs/agents/azure-devops-work-item-template.md` when present.
- Prefer repository guidance for the Work Item type when present.
  Otherwise infer a candidate from available project types and the request.
  Never hardcode `Issue`. Ask if the type is unclear or unavailable.
- Preview title, type, description and any area, iteration, assigned-to,
  tags or custom fields. Include optional fields only with repository
  or user support. Require exact names and values for custom fields.
- Preview any tracker links as Parent/Child and dependencies as
  Predecessor/Successor.

## Submission

Use `az boards work-item create`. Verify each returned Work Item's
project and ID. Use the ID in `Blocked by #<id>` and relation endpoints.

Before the first link, including after resuming, require a separate
result from `az boards work-item relation list-type` confirming relation
names for this organization. A Work Item type check says nothing about
relation names. If only types are known, read the relation names first.

Use `az boards work-item relation add` only for approved relations with
verified endpoints. From a child link its Parent tracker. From a blocked
item link its Predecessor blocker. Do not add the inverse twice.
Do not mutate existing Work Items without an explicit request.
