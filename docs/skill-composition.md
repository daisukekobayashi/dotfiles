# How agents compose skills

[日本語](skill-composition.ja.md) · [Glossary](../GLOSSARY.md)

An agent can change its plan. Can it add a push when a pull request cannot
be created? The answer depends on what the user asked for, even when the
same agent, checkout and GitHub tools are available.

This is a design model for reading the existing skills. The linked procedures
govern actual calls. The model leaves their names, permissions and installation
intact and leaves the choice of execution mechanism open.

## Who decides?

The user sets the outcome and target and makes decisions reserved for them.
The agent chooses a plan to reach that outcome. A selected workflow constrains
the plan wherever it specifies an order, a required result, an approval or
a reason to stop. The agent can also plan a task without a named workflow.

A capability answers a caller's need with a usable result. It owns the
operations that produce that result, including any provider-specific
interpretation of success. The caller decides what that result means for the
larger task. On a [delegated call](../skills/local/delivery-common/SKILL.md#delegated-authorization),
the original request, exact target and existing approvals travel together.
The called skill's own limits still apply. Finding a skill grants no authority.

### A user selects issue delivery

1. The user requests [`github-issue-delivery`](../skills/local/github-issue-delivery/SKILL.md)
   for one issue. The coordinator tracks the issue, branch and worktree.
   The worker drafts the design and the coordinator brings material questions
   to the user. Once settled, the worker plans implementation and verification.
2. A required local review finds that a fix also affects a second caller.
   The coordinator assesses the finding. Within the agreed scope, the worker
   can cover both callers and add a regression check. A change to the agreed
   contract goes back to the user first. The coordinator checks
   [review coverage](../skills/local/delivery-common/references/local-review.md#repeat-and-advance)
   on the new head. A contained fix can get focused follow-up. A material
   scope change requires full review again. Exhausted rounds with required
   work outstanding stop progress.
3. After the checks for publication pass, a delegated agent publishes the
   branch and PR. The coordinator verifies the published head and decides
   whether hosted review is due. Publication alone cannot authorize a merge.
   The user confirms the specific merge and exact cleanup targets, together
   only where [the procedure allows](../skills/local/delivery-common/references/completion.md#merge-confirmation).

### An agent builds a plan

The user asks which test to run after changing references between skills
in a profile. The agent can use [`repo-execution-context`](../skills/local/repo-execution-context/SKILL.md)
to check the [test map](testing.md#where-to-add-setup-tests) and recommend
`node --test setup/test/skills-wiring-profiles.test.mjs` at the repository
root after the [documented setup](../AGENTS.md#verification). That answers
the question without running a test.
If the user also asks for execution, the agent can reuse the choice
while its basis holds. If the change now concerns installation, it revisits
the map and considers `skills-runtime.test.mjs`.

### The same PR capability in two plans

With a published branch, a direct [`github-pr-create`](../skills/local/github-pr-create/SKILL.md)
request can return a verified new or existing PR URL. Looking for a duplicate
and checking the head repository are internal operations. GitHub specifics,
such as qualifying the head with its owner for a cross-repository PR, belong
here. An existing PR whose head repository cannot be matched stops creation.

If the branch has not been pushed and that blocks creation, the agent reports
the blocker and stops.
An explicit [`github-pr-publish`](../skills/local/github-pr-publish/SKILL.md) request
covers verification, a commit if needed and an ordinary push for the requested
branch subject to the applicable approvals. Publication coordinates these steps,
passes the resolved remote and head repository to creation and verifies the
result. Review requests and merging are outside both requests.

## Testing the six roles

A [profile](skills-profiles.md) selects what to install. These roles describe
responsibilities that can overlap within one skill.

| Candidate role | What the examples tell us |
| --- | --- |
| Core | Shared constraints include how approval travels. `delivery-common` also contains delivery-specific review rules. A test run outside delivery does not inherit those rules just because the skill is shared. |
| Principles | Guidance helps choose among allowed plans. A preference for small changes cannot waive a required review. An obligation written into a workflow still holds without the [principles index](adr/0004-adopt-pstack-principles-through-an-index.md#dependency-policy). |
| Capabilities | Choosing an execution path is independently useful even when the caller does not run the command. |
| Workflows | Publication is a workflow for its constituent steps and provides a usable result to delivery. |
| Providers | GitHub head identity is part of PR creation. The decision to advance delivery stays with the coordinator. |
| Tooling | Installing profiles and exporting skills support many tasks. Maintenance is itself a task when requested, with its own target and approvals. |

## What survives a change of context?

| Scope | Owner and lifetime | Reuse boundary |
| --- | --- | --- |
| Project | Maintainers own repository instructions and supported commands across tasks, at a particular revision and scope. | Check the applicable checkout and instructions. Revisit a command when its wrapper, environment, scope or evidence changes. |
| Session | The host maintains conversation context and available tools for a session. | Recheck availability after a handoff. Sharing a conversation cannot transfer approval from one target to another. |
| Task | The responsible agent owns progress across invocations and interruptions. In delivery only the coordinator writes the task's [current state](../skills/local/delivery-common/references/completion.md#progress-record). | Keep decisions, review rounds and action history with their target. Check actual local and remote state before reusing evidence. |
| Invocation | The caller supplies the target and input for one call. The callee owns its work and result until handoff. | Local working assumptions end with the call. A checked report or an external effect can outlive it. The caller records what applies to this task. |

For example, if delivery stops after sending a PR creation request but before
recording the result, the coordinator [reconciles the action](../skills/local/delivery-common/references/completion.md#resume)
against the provider before any retry. It checks the head, identity, timing
and previously known artifacts alongside the workflow's specific checks.
A unique verified match lets it record success. A changed head for that
pending action or an ambiguous match stops recovery. The record preserves
evidence. It cannot grant permission.

## What does the host supply?

[Recorded CLI experiments](adr/0004-adopt-pstack-principles-through-an-index.md#keeping-the-principles-in-context)
observed Codex and Claude Code providing skill descriptions and including
explicitly selected instructions in the tested conversation. They did not
establish what survives compaction or how the model will decide.
Where available, the host also provides [agent dispatch](../skills/local/delivery-common/references/phase-delegation.md#choose-the-agent).
Dispatch alone does not specify what the worker may do.

The examples still need a shared understanding of the request and target,
who may decide, what counts as evidence, which effects are confirmed or
uncertain, and who resumes or stops. Those responsibilities apply whether
the same agent continues or a new session takes over.
