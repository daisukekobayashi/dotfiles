# GitHub issue creation for task-create

## Target and draft

Match the host, owner and repository against the local remotes. Scope
every service operation to this target. For an offline draft use only the
supplied target and local files.

- Check Markdown issue templates and issue forms in `.github/ISSUE_TEMPLATE/`
  before drafting. Select the best fit per issue. If the choice is unclear,
  ask before drafting. When forms fit equally, including when their
  defaults conflict, show the alternatives and wait for a choice. Even
  with no stated preference, never break a tie by filename, order or label.
  Convert form fields into equivalent Markdown. Use fitting template defaults.
  Include labels and assignees only from the template or explicit user
  approval. Preview them before creation.
- Prefer one issue for one clear outcome and implementation path.
- Always split issues for independent deliverables, different owners or
  subsystems, meaningful sequencing, or parts that can be implemented in
  parallel. This applies even when a combined review would be easier.
- Propose a tracker only when there are 3 or more child issues, or when dependencies/order
  make coordination useful. Preview sub-issues and blocked-by dependencies.

## Submission

Create an approved tracker before its children. Use returned issue
**numbers** in `Blocked by #<n>` lines and any approved body links.
For native relationships obtain and verify the issue's database `id`
separately. Register each approved child as a sub-issue of its tracker
and each blocker as a dependency of the blocked issue. The tracker or
blocked issue is addressed by number. Supply the child's database ID
as `sub_issue_id` or the blocker's database ID as `issue_id`.

Do not close, edit, label, assign or comment on existing issues without
an explicit request. Recommend the next command, such as `$task-start #<n>`
or `$task-start #<a> #<b>`, for ready issues.
