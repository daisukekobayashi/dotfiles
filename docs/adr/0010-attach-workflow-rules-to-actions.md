---
status: accepted
---

# Attach workflow rules to actions and read project workflows from the base

[日本語](0010-attach-workflow-rules-to-actions.ja.md)

## Context

[#657](https://github.com/daisukekobayashi/dotfiles/issues/657) replaces the
long `task-delivery` text with `agent-workflow`, which the user starts by naming
a workflow. [#658](https://github.com/daisukekobayashi/dotfiles/issues/658) adds
its first workflow, `delivery`, beside the old entry. Projects can also define
their own workflows, so three questions had no obvious answer: where the rules
live that no workflow may drop, what a project file may contain, and where the
records go.

The inventory in
[#641](https://github.com/daisukekobayashi/dotfiles/issues/641) lists 32
approval gates and 19 stops. Its fixed minimum covers merging, cleanup,
deletion, history rewriting, artifact publication, security exceptions, review
records, staging, and Azure DevOps state and votes.

## Decision

- **Rules attach to the action.** `agent-workflow/SKILL.md` states what each
  action needs, such as the user's confirmation before a merge. The rule applies
  in every workflow and one-off plan that reaches the action, so a new workflow
  name cannot avoid it.
- **Required reviews belong to `delivery`.** `delivery` runs the reviews its
  risk tier selects, and a project file cannot remove one. Any other workflow
  runs only the reviews it lists. Its merge request names the reviews that did
  not run and says whether the change touches sensitive paths, for information
  only. Only the user can waive a required security review, in `delivery` and
  wherever the steps include that review. This narrows #641's wider reading of
  that gate, by the user's decision.
- **Project workflows use the built-in format.** `.agents/workflows/<name>.md`
  holds five fixed headings. Completion, Required rules and Approvals add to a
  built-in workflow. Suggested steps and After a failure replace its sections,
  so `delivery` keeps its recovery rules under Required rules. One `# Title` line
  may come first. It is ignored and never read as an instruction. Anything else
  outside the five headings stops the run before work.
- **The file has its own line rule.** A line that starts with `## ` is a section
  heading, also in a code block, and every other line belongs to the section
  above it. Two review rounds found text where a script that followed Markdown
  disagreed with Markdown readers. A line rule cannot lose or move a line.
- **Only the committed base counts.** A script reads the file at the task's base
  commit, so a task cannot change its own workflow. It reports every other copy.
  The base may still be someone else's branch. The user confirms the file when it
  differs from the default branch, unless a task branch starts from a commit in
  the default branch.
- **A project file can widen a request only with an OK.** By default a request
  covers ordinary commits, pushes and PR creation. The agent shows anything more,
  such as a deploy, before work, and the OK holds for that run. It never covers
  an action that the shared rules confirm each time.
- **Project workflows are sensitive by default,** as agent instruction files. A
  repository can exclude them in its `AGENTS.md`.
- **Definitions and records stay apart.** Definitions are committed in
  `.agents/workflows/`. Records stay local in `.agent-work/records/`, a folder
  that ignores itself. The Codex sandbox keeps `.agents` read-only.

## Considered options

- **Risk tier and reviews for every workflow that publishes.** This leaves no
  way around a review. The user rejected it, because teams differ in how much
  review a small workflow needs.
- **Free text in project files.** It is easier to write, but each run would
  decide anew what a passage replaces.
- **Replacing the whole file.** An omitted rule would then silently disappear.
- **A stop in `task-delivery`, or a pointer in its records, for work that
  `agent-workflow` has in progress.** The user kept `task-delivery` unchanged.
- **Records under `.worktrees/`.** Some workflows use no worktree, and some run
  outside Git.

## Consequences

- A project workflow can merge with fewer reviews than `delivery`. The user
  sees that in the merge request. A workflow that only pushes never shows it.
- Whether a passage contradicts a required rule stays a judgment. The agent
  stops when unsure.
- Until #660 removes `task-delivery`, a plain request can start it on a task
  that `agent-workflow` has in progress. Resume with
  `/agent-workflow delivery <task>`.
- `git clean -fdx` deletes the records, as it does the old ones.
- Other repositories commit files in this format, so changing the headings later
  breaks them.
