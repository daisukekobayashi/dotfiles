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

### Which results must an agent be able to find?

Start with a request that names no skill. Before opening a workflow's
procedure, can the agent identify the useful result and **who can obtain
it, under what conditions**? A description visible in that session counts.
An entry on disk or a link buried in a procedure alone cannot show this.
Once a path is selected, read the instructions needed to use it.

- **Reference** a rule when callers already have the inputs and own the next
  action. For example, Start and Triage use the same readiness decision
  for different purposes. Neither needs to invoke the other.
- **Make a capability discoverable** when another plan needs the result by
  itself. An agent can find readiness through a Start description, even
  though the shared rule has no direct call. Finding a named-only capability
  lets the agent explain how to request it.
- **Keep a workflow** when removing it would lose required order, approvals
  or recovery. Delivery coordinates reviews on the right revision. Publishing
  must verify a push before creating a PR. Both can use smaller capabilities.

Extract a decision when callers would otherwise repeat it. Combine paths
only if their outcomes, authority and recovery agree. Split decisions that
change independently, keeping provider operations with the provider. Retire
an entry only if its callers still have every required result and safeguard.
Before any public change, compare alternatives, old and new calls, migration
and rollback for approval. Authority or safety changes also need prior approval.

### A user selects issue delivery

1. The user requests [`task-delivery`](../skills/local/task-delivery/SKILL.md)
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

### A user names a workflow

[`agent-workflow`](../skills/local/agent-workflow/SKILL.md) starts only when the
user names it, as in `/agent-workflow delivery 12`. Its `SKILL.md` holds the
rules of every workflow and each `workflows/<name>.md` holds one workflow. It
sits beside `task-delivery`, and both read the same `delivery-common` rules and
service guides.

- A project can override or add a workflow in `.agents/workflows/<name>.md`.
  Only the version committed at the task's base applies, so a repository that
  ignores `.agents/` has to add the file with `git add -f`. The file uses the five
  headings Completion, Required rules, Approvals, Suggested steps and After a
  failure. The first three add to a built-in workflow. The last two replace.
  One `# Title` line may come first and is ignored. Other headings, or text
  outside them, stop the run before work.
- The file is read line by line, not as Markdown. Every line that starts with
  `## ` is a section heading, also in a code block. Put a space before `## ` when
  it is only text. A section name as an indented, nested or underlined heading
  stops. All other lines belong to the section above them, so an HTML comment
  hides nothing from the agent.
- `delivery` always keeps the reviews its risk tier selects. Another workflow
  runs only the reviews it lists. Before a merge it tells the user which ones
  did not run and whether the change touches sensitive paths. A workflow that
  only pushes never reaches that point.
- `delivery` settles the shared understanding and the design preflight in
  dialogue. With `--auto understanding,preflight`, or either one, the agent does
  that work without questions and lists its choices before implementation. It
  still asks what only the user can decide, and a High risk preflight stays a
  dialogue.
- A request covers the commits, pushes and PR creation that the steps reach. If a
  project file would cover more, such as a deploy, the agent shows those items
  and waits for one OK per run. Merges, cleanup and the other shared
  confirmations are still asked each time.
- The agent asks before it starts when the project file, or its absence, differs
  from the remote's default branch as last fetched. It also asks when it cannot
  compare a project file with that branch. A task branch that starts from a
  commit in the default branch needs no question.
- When no workflow fits, the agent proposes a one-off plan and waits. Resume it
  with `/agent-workflow one-off <task>`.
- Records stay in the ignored `.agent-work/records/<workflow>/<task>/`.
  Tell the agent when work is abandoned, so that it can mark the record as
  cancelled. A new run of the same task renames the finished folder and keeps it.
  `agent-workflow` stops on an unfinished `task-delivery` record for
  the same task. The reverse check does not exist. Until #660, resume with
  `/agent-workflow delivery <task>`, because a plain request can still start
  `task-delivery`.

[ADR 0010](adr/0010-attach-workflow-rules-to-actions.md) gives the reasons.

### An agent builds a plan

The user asks which test to run after changing references between skills
in a profile. The agent can use [`repo-execution-context`](../skills/local/repo-execution-context/SKILL.md)
to check the [test map](testing.md#where-to-add-setup-tests) and recommend
`node --test setup/test/skills-wiring-profiles.test.mjs` at the repository
root after the [documented setup](../AGENTS.md#verification). That answers
the question without running a test.
If the user also asks for execution, the agent can reuse the choice
while its basis holds. If the scope moves from documentation to installation
code, it revisits the map for `skills-runtime.test.mjs` and checks the
base revision's sensitive paths when recommending reviews.

### Asking about reviews

For a specific change, consult [Review requirements](../skills/local/delivery-common/references/risk-tier.md#review-requirements)
to report the comparison base, target, required reviews and unknowns.
Advice alone starts no tests, reviews or delivery. A request to implement
and run `$change-review` ends before publication. Apply [Prove It Works](../skills/local/principle-prove-it-works/SKILL.md)
to verification. Run the built CLI and inspect its output. If it still prints
the old value after a successful build, report the failed output check.

Suppose the author then edits a task file without committing it.
[Reusable evidence](../skills/local/delivery-common/references/completion.md#reusable-evidence)
keeps the agreed design and review of the committed change. The edited
file needs fresh verification. On explicit delivery resume, a one-time
security review exception expires even if HEAD has not moved.

### The same PR capability in two plans

With a published branch, a direct [`pr-create`](../skills/local/pr-create/SKILL.md)
request can return a verified new or existing PR URL. Looking for a duplicate
and checking the head repository are internal operations. GitHub specifics,
such as qualifying the head with its owner for a cross-repository PR, belong
here. An existing PR whose head repository cannot be matched stops creation.

If the branch has not been pushed and that blocks creation, the agent reports
the blocker and stops.
An explicit [`pr-publish`](../skills/local/pr-publish/SKILL.md) request
covers verification, a commit if needed and an ordinary push for the requested
branch subject to the applicable approvals. Publication coordinates these steps,
passes the resolved remote and head repository to creation and verifies the
result. Review requests and merging are outside both requests.

## Choosing a name and a target

Name the result at which a caller can stop. Use an outcome such as
`pr-create` when services share the same result and boundaries. Add the
service when its targets or operations limit the scope. Add a reviewer
when completion requires evidence specific to that reviewer. Leave a
selectable recipient as an input.

Keep `github-pr-` on [all four review entries](#what-can-a-review-caller-reuse-608)
because each works on a GitHub PR. The endings distinguish receipts
(`review-request`), publication plus both requests
(`publish-and-ai-review-request`) and handling existing AI feedback
(`ai-review-followup`). All three cover Codex and Copilot. Only
`codex-review-cycle` needs the reviewer in its name because it waits for
proof that Codex reviewed that head.

Keep external names. Treat changes to existing calls as
[proposals](#which-outcomes-need-a-public-call) until tested and approved.
A common prefix on every local name or an alias for an external skill would
make callers learn a second naming scheme.

For example, [`base`](../skills/profiles/base.json) already supplies `code-review`
from `mattpocock/skills`, a light review against standards and the spec. The local
[`change-review`](../skills/local/change-review/SKILL.md)
looks for material defects and runs only when named or during full delivery.

Suppose the user names `task-triage` to recommend work in the current project.

| Input | What the caller can do |
| --- | --- |
| The user specifies GitHub, or a delegating workflow already established a GitHub repository. | Keep the named provider and any bound repository. Verify the target against repository evidence before reading issues. |
| Neither is specified and the checkout identifies just one verified GitHub target. | State that target and proceed with the permitted reads. Return a recommendation, leaving the issues unchanged. |
| No target can be established, or several remain possible. | Ask for the missing provider or project, or ask which candidate to use, before contacting one. |
| The request, delegated target or repository evidence conflict. | Stop and report the discrepancy. Never switch providers or transfer approvals. [Provider checks](../skills/local/azure-devops-common/references/context.md#repository-resolution) still apply, even for a named target. |

### Which uses are allowed?

- **Explicit only.** Even with a verified GitHub remote, the agent can use
  `task-triage` only when the user names it.
- **Agent selection.** When the test command is unclear, the agent can select
  `repo-execution-context` within the task, as in the test example above.
- **Delegation.** An explicit publication request lets `pr-publish`
  call `pr-create` with the original request, exact branch, base,
  resolved repositories, published SHA, prior PR lookup and existing approvals. Creation still cannot push.
- **Reference only.** The triage skills read ranking rules from
  [`triage-common`](../skills/local/triage-common/SKILL.md). It has no direct
  invocation. Reading rules grants no permission to act.

### What must travel with a skill?

Trace the publication example in both directions. Publication **invokes**
creation to get a verified PR. Creation **refers** back to the
[delivery screenshot policy](../skills/local/github-common/references/task-delivery.md#verification-screenshots)
without starting delivery. Standalone creation attaches nothing. For a new
delivery PR with attachments, publication forwards the checked selection,
digest and separate approvals for each image and destination. If a PR exists
with only the first of two images, preserve that result. The missing image
alone cannot tell the coordinator whether the upload was attempted. Return
the uncertainty for reconciliation. Never repeat creation or resend an
uncertain upload.

A **runtime prerequisite** can be named in prose. When a commit is needed,
publication uses `git-commit` from `github/awesome-copilot` in `base`.
A **distribution dependency** can arise from a relative link, even to a
policy. [Export](skills-profiles.md#export) follows those links between
local skills. Exporting `github` alone cannot supply `git-commit`. If it is
missing when required, stop before committing and report the blocker.

### Before moving a skill

Compare the candidate with the [compatibility baseline](testing.md#skill-compatibility-before-migration).

- For a move alone, preserve names, invocation limits, callers, relative
  paths to rules and helpers, and profile resolution alone and in combination.
  Check fresh and existing user and project installs, including links and copies.
  Verify exported references and list external prerequisites.
- Keep authority-bearing files under [review](../REVIEW.md#what-failure-looks-like)
  at their new paths. Check reviewer selection and replay the same inputs,
  including partial results. Report unobserved behavior separately.
- Describe how existing users update and recover before switching paths.
  Resume from the recorded target and reconcile writes first. Reuse only
  matching evidence and refresh stale checks when HEAD or local inputs
  change. To roll back review guidance, restore the callers and shared
  guides together from the previous revision. Keep the progress record
  and recheck the actual inputs before continuing.

## Which outcomes need a public call?

Check the [selected profiles](testing.md#look-up-a-call) and the **Use** column in
[Local responsibilities](#local-responsibilities). This development version
uses `task-create` for drafting and creating items,
`task-triage` for recommendations, `task-spec-review` for one specification and `task-start` for starting work. Use `pr-create` to open a PR.

<a name="two-comparisons-to-run-first" id="two-comparisons-to-run-first"></a>

### Ask for an outcome or name a workflow

On either host, “Recommend the next issue in GitHub `example/demo` and
stop there” can lead to direct inspection. It cannot activate named-only
triage. To require that workflow, prefix the request with the matching
name below. For “Use a skill to open a PR from published `topic/7` into
`release`”, [wait for the name](#keeping-the-requested-pr-route-545)
unless an authorized Publish already delegated Create.

| Request and target | Codex | Claude Code |
| --- | --- | --- |
| Recommend the next GitHub issue | `$task-triage GitHub` | `/task-triage GitHub` |
| Recommend the next Azure DevOps Work Item | `$task-triage Azure DevOps` | `/task-triage Azure DevOps` |
| Open just the GitHub PR | `$pr-create GitHub` | `/pr-create GitHub` |
| Publish a GitHub PR | `$pr-publish GitHub` | `/pr-publish GitHub` |
| Open just the Azure DevOps PR | `$pr-create Azure DevOps` | `/pr-create Azure DevOps` |
| Publish an Azure DevOps PR | `$pr-publish Azure DevOps` | `/pr-publish Azure DevOps` |

Supply the request and exact target with each invocation. Apply the
[target checks](#choosing-a-name-and-a-target) before acting. A number
alone cannot distinguish providers. Preserve a delegated target, including
both repositories and refs for a PR. Check the GitHub host and owner or the
Azure organization, project and repository. If the selected provider,
required capability or access is unavailable, report what is missing and
stop that path. Keep partial results. On resume, recheck the prerequisite
and original target before reconciling earlier attempts. Never switch targets,
delegate more authority or substitute an installed namesake.

- **Recommendation** shares the procedure for comparing and reporting
  items in `triage-common` while each provider checks its own dependencies.
  Require an explicit call. Compare open items, retain exclusions and recommend
  safe groups without editing, preparing a worktree or starting work.
  GitHub blockers and children carry repository identity. Azure predecessors
  and children need project-specific completion evidence. Another
  skill cannot substitute.
- **Worktree cleanup** uses `worktree-cleanup` on both services (#598).
  Recheck both repositories, refs, published revision and worktree against
  provider merge evidence before removal. Inspection and preview remove nothing.
  Stop interrupted delegation. Inspect remaining targets separately and confirm again.
- **PR publication** uses `pr-publish` on both services (#596). Follow verification,
  commit if needed, push and creation in order. Use the selected service’s
  `references/pr-publish.md` for target checks and confirmation. Stop if the
  service is ambiguous or its guide is missing. The old names have no aliases.
- **PR creation** uses `pr-create` on both services (#594). The [#553 trial](../setup/test/fixtures/pr-planning.md#compare-public-calls-553)
  showed no clear selection gain. Sharing the name gives callers one invocation
  and maintainers one place to decide whether to create, reuse or stop.
  [GitHub](../skills/local/github-common/references/pr-create.md) and
  [Azure DevOps](../skills/local/azure-devops-common/references/pr-create.md)
  own their service operations. Stop before any service read if a delegation
  lacks either repository or ref, the pushed SHA or the prior PR lookup result.
  Require an explicit call or the matching authorized Publish delegation.
  Keep the [requested route](#keeping-the-requested-pr-route-545) even on
  resume. For `topic/7` into `release`, verify the published head and look
  for an open PR. Check fork identity on GitHub. On Azure, verify each
  authorized Work Item link separately from the PR result. On reuse, add
  only missing authorized links after reconciling prior attempts. Stop on
  a failed or uncertain link and preserve unattempted ones. Never transition
  Work Item state here. Stop on an unpublished head. Never commit, push
  or request reviews. After a lost response, reconcile
  the original attempt against the same target and full head. Report
  uncertainty if the evidence is incomplete. An empty lookup cannot
  justify repeating that write.

  In the [#557 replay](../setup/test/fixtures/pr-planning.md#azure-link-recovery-557),
  PR 41 and link 91 were confirmed after a timeout. Link 92 was submitted
  too. Keep its outcome unknown until reconciled. A receipt for PR 42
  cannot resolve it.

### Review one specification

Explicitly name [`task-spec-review`](../skills/local/task-spec-review/SKILL.md)
to assess specification quality and whether work can start. If a dependency
reopens, a sound specification can move to Hold at the same revision.
No ranking, PR diff review, posting or implementation follows. Free requests
and delegation alone cannot invoke it. Stop on missing or conflicting targets.

Keeping both names or changing only the descriptions avoids migration but
still makes callers change names between services. Renaming alone leaves two
decision procedures. In this development version #582 shares the call and
judgment while [GitHub](../skills/local/github-common/references/review.md)
and [Azure DevOps](../skills/local/azure-devops-common/references/review.md)
supply their own reads. #556 showed no discovery advantage. Live rollout
remains a separate decision.

### One Start, several stopping points

Use [task-start](../skills/local/task-start/SKILL.md) for either service.
Free requests can still select it. Keeping two names would require
switching calls. A shared alias would still leave two places to maintain
stopping decisions. #587 shares those decisions and keeps the evidence
in the selected [GitHub](../skills/local/github-common/references/start.md)
or [Azure DevOps](../skills/local/azure-devops-common/references/start.md)
guide. This does not assume improved discovery or authorize publication.

Ask “Is GitHub issue 7 ready? No workspace changes.” Use the same
Start path for workspace only (before setup), or setup and baseline only
(before edits). The same limits apply to Work Items. Direct Start otherwise
includes implementation. Delivery hands off for dialogue and preflight.
On resume, recheck local remotes before any service operation, even with
the same checkout and a pending read. When a request simply narrows,
keep valid replies. No separate `task-readiness` or `task-prepare` is installed.

### One preview for both services

Use [task-create](../skills/local/task-create/SKILL.md) or ask in plain
language. #590 gives both services one way to plan, preview and confirm
each batch. The earlier trial found both names equally well. A shared
name lets users switch repositories without changing the request.

[GitHub](../skills/local/github-common/references/create.md) uses issue
forms and defaults. Ask when forms tie. Use numbers in bodies and database
IDs for child and blocker links.
[Azure DevOps](../skills/local/azure-devops-common/references/create.md)
checks Work Item types and relation names separately. Neither guide grants
approval. Preview all fields, order and links, then wait for explicit
confirmation. On changes, confirm the revised preview. After interruption,
verify the checkout and reconcile unknown results before proceeding.
Keep successful creates and report missing links.

### Assess a PR

Explicitly name [pr-review](../skills/local/pr-review/SKILL.md). #592 gives
both services one name and one set of criteria. The earlier trial identified
the original descriptions most often. Better discovery remains unproven.
Use a PR ID, URL or the current branch in the current repository.
Check linked issues and CI on [GitHub](../skills/local/github-common/references/pr-review.md)
or Work Items and policies on [Azure DevOps](../skills/local/azure-devops-common/references/pr-review.md).
The review returns findings and a verdict locally without posting, voting,
requesting a review or changing branches.

### Delivery and cleanup after the comparison

[#556](../setup/test/fixtures/public-calls/README.md#observations) compared
seven pairs together. All named choices matched. For free requests, no shared
name beat both the old names and the description-only changes. These two
pairs subsequently moved to shared entries.

| Retired names | Current entry | Constraints retained |
| --- | --- | --- |
| `github-issue-delivery`, `azure-devops-work-item-delivery` | `task-delivery` (#602) | Explicit full delivery for named items. Only GitHub decides whether to run the Codex cycle. Azure verifies PR completion and Work Item state independently. |
| `github-worktree-cleanup`, `azure-devops-worktree-cleanup` | `worktree-cleanup` (#598) | Preview removes nothing. Removal requires provider merge evidence and exact approval. |

### Publish and request both reviews on GitHub

Name `$github-pr-publish-and-ai-review-request` on Codex or
`/github-pr-publish-and-ai-review-request` on Claude Code. It verifies
publication, then tracks Copilot and Codex separately. In the
[#553 split sequence](../setup/test/fixtures/pr-planning.md#github-publication-and-review-requests)
Claude Code tried to publish PR 42 before Codex acknowledged the request
on PR 41. Keep the combined call until separate calls reliably carry
the stop rule and receipts across targets.

For one target, a user can explicitly name `pr-publish` and then
`github-pr-review-request` for both recipients. Pass the verified GitHub
repository pair, refs, PR and full head to the second step. Check them
again before writing. If the PR is already published, start with an
explicit review request. For example, after confirming Copilot and
verifying that Codex was never attempted, continue only with Codex under
the original authorization. A plan alone grants no permission.

In the [#600 comparison](../setup/test/fixtures/pr-planning.md#composing-from-a-verified-publication),
both hosts could plan the two steps when the combined entry and references
to it were absent. Removing just the entry left Claude Code recommending
the missing name. Independent decisions cannot establish that a caller
will retain the first PR's history through an interruption.

### What can a review caller reuse? (#608)

An acknowledgement can finish a request while the review is still pending.
Keep these four GitHub calls. Each stops at a different point or owns a
different recovery decision. The recommendations below leave authority unchanged.

| Caller goal and entry | Inputs, authority and effects | Result and stopping point |
| --- | --- | --- |
| Ask selected reviewers via [`github-pr-review-request`](../skills/local/github-pr-review-request/SKILL.md) | Name the skill or delegate from the combined workflow or cycle. Identify the open PR and recipients. Ask if unclear. Request Copilot, post the Codex trigger, or do both in that order. | Keep separate receipts. Check Copilot in requested reviewers and Codex acknowledgement on the exact comment. Return failures, unknowns and unattempted requests too. Stop before collecting feedback. |
| Publish and ask both via [`github-pr-publish-and-ai-review-request`](../skills/local/github-pr-publish-and-ai-review-request/SKILL.md) | Name the workflow. Process the requested targets in order, defaulting to the current worktree. Delegate verification, any needed commit, ordinary push and PR creation or reuse to `pr-publish`. Recheck the PR before requesting both reviews. | Keep the workflow for cross-target recovery. Return publication and both receipts per target. Hold the next target on partial, uncertain or unacknowledged results. Never apply feedback here. |
| Handle existing feedback via [`github-pr-ai-review-followup`](../skills/local/github-pr-ai-review-followup/SKILL.md) | Inspect the PR's latest Copilot or Codex feedback, or only the verified cycle handoff. Explanation alone makes no changes. If requested, repair locally and verify. | Keep Prepare independently useful. Return dispositions, evidence and a preview. Leave publication to the caller. Writeback needs separate authority for each effect. A reply-only request leaves the thread open. Resolve only clearly settled, authorized items. |
| Finish one Codex round via [`github-pr-codex-review-cycle`](../skills/local/github-pr-codex-review-cycle/SKILL.md) | A named cycle can publish a branch. GitHub Delivery delegates a selected round on a verified publication. The grant covers requesting Codex, waiting, delegating Prepare, committing and pushing verified fixes, then delegating replies and clearly settled resolutions, subject to stricter rules. | Keep this order together. Check final thread state, return the reviewed and published heads and outstanding items. Stop on missing proof or disputed decisions. Never merge or start another round here. |

**If the caller separates the steps**, it inherits the following work.

1. **Request and collect.** Carry both repositories, refs, PR, full head
   and each recipient's history across interruptions. A fresh request for
   both normally tries the second even if the first fails on that PR.
   On resume reconcile first. Never repeat successful or uncertain writes.
   A failed request needs an explicit retry. The [Codex procedure](../skills/local/github-pr-review-request/references/codex.md)
   owns recovery and replacement of a known unacknowledged trigger. The
   user decides whether to keep waiting or retry after timeout.
   [Copilot's fallback](../skills/local/github-pr-review-request/references/copilot.md)
   needs proof the original request was never sent.
   Keep collection inside the cycle until another caller needs that result.
   Verify the bot, post-trigger output and exact reviewed SHA, then bind
   review, comment and thread IDs. Neither a reaction nor a different
   reviewed SHA suffices. There is no equivalent Copilot wait here.
2. **Assess, repair and publish.** Reuse the [local and hosted triage rules](../skills/local/delivery-common/references/local-review.md#triage-classes).
   Check impact at the merge base. Defer unchanged pre-existing and minor
   issues by default. Fix material failures or escalate them to the user.
   Delivery's coordinator settles findings. Keep repair and verification
   with Prepare. Bind the evidence to the tested fix and confirm the
   remote PR head before claiming that fix in a reply or resolution.
3. **Reply and resolve.** Keep the two effects separate within Writeback.
   Recheck head and thread. Return stale decisions to Prepare. After a
   successful reply and failed resolution, preserve the reply and reconsider
   only resolution. Hold unknown writes for reconciliation.
4. **Decide on another round.** [GitHub Delivery](../skills/local/github-common/references/task-delivery.md)
   returns fixes to local review. For a material or uncertain delta it
   decides again whether to request hosted Codex. A skip needs verified
   local Codex coverage of the published diff and no always-hosted rule.
   After a hosted review, record why local follow-up suffices for a
   non-material delta. After only a skip, decide again on every new head.
   Only actual hosted output consumes a round. At the [tier or user limit](../skills/local/delivery-common/references/risk-tier.md#tier-procedure)
   with work outstanding, stop for the user's extension. Azure DevOps
   shares local assessment but has no hosted cycle here. These calls do
   not request or process human reviews.

In the [two-PR replay](../setup/test/fixtures/pr-planning.md#replay-interrupted-review-work-608)
both routes held when the caller retained history and enforced order.
The split caller had to supply those safeguards. The simulation leaves open
whether agents preserve them unaided or a host can recover a lost response.
It gives no reason to retire the combined call or expose a new public one.

[Review lifecycle](pr-review-lifecycle.md) compares the same four calls with
human feedback on both services and tests a late objection after a reply.

### Finding a result through common packages

The suffix indicates sharing. The caller still owns the action.

| Result | Entry and reference |
| --- | --- |
| One Codex round on a published PR | GitHub `task-delivery` reads the [github-common procedure](../skills/local/github-common/references/task-delivery.md) to decide whether to delegate the cycle above. The guide contains the recorded call site and has no direct invocation. |
| Assessment of the right Azure PR | Name `pr-review`. It uses internal [azure-devops-common context](../skills/local/azure-devops-common/references/context.md) to bind the target and gathers [PR evidence](../skills/local/azure-devops-common/references/pr-review.md). |
| Ranked actionable tasks | Name `task-triage`. It applies the internal [triage-common](../skills/local/triage-common/SKILL.md) readiness and ranking rules to the selected service's evidence. |
| Required reviews alone | Consult [delivery-common](../skills/local/delivery-common/SKILL.md) for read-only advice. It returns the assessment without advancing delivery or starting a reviewer. |

### Two rejected alternatives

The [name check](testing.md#look-up-a-call) found no collision for either
candidate among the current 61 local entries and 53 external pairs.
Extra installations and downstream callers remain unverified.

- `task-review` saves a word but obscures the object. Keep `task-spec-review`.
  A switch would update both service profiles, guides and explicit examples
  together. Test one read-only specification review and rejection of delegation.
- `pr-review-request` suggests Azure support. Keep `github-pr-review-request`.
  A switch would update the GitHub profile, combined workflow, cycle and
  Delivery's trigger references. Test separate receipts, rejection of Azure
  targets and resumption without duplicate requests.

Apply the approval and recovery steps below to either switch. On a wrong
selection restore the listed consumers with the old name.

### Before changing a public name

For each candidate, record the alternatives, consumer impact and
[trial results](testing.md#compare-public-calls). Require explicit approval
for that change before implementation and separate approval for integration
and live rollout. No router or permanent alias is assumed.

1. Plan a coordinated update of callers, instructions, tests, profiles and
   examples. For callers that cannot move together, compare deferral with
   a temporary old call under exactly the original restrictions. Test both
   spellings during any overlap. Never translate an old call into a broader
   workflow.
2. Retire an old name only after checking downstream users, migrating live
   callers, resolving in-flight uses, verifying both hosts through upgrade
   and rollback and obtaining approval for retirement. Keep the old route
   while compatibility is unknown.
3. On a wrong selection, weaker stop or unintended export, halt rollout.
   Restore the prior packages, profiles and callers together. Refresh links
   and copies, check both catalogs for stale entries and [resume from
   evidence](#before-moving-a-skill). Reverting a name does not undo a write.

## Which triage decisions can be shared?

[GitHub](../skills/local/github-common/references/triage.md) and
[Azure DevOps](../skills/local/azure-devops-common/references/triage.md)
share the [recommendation procedure](../skills/local/triage-common/references/recommendation.md).
Each evidence guide supplies the target checks, reads, interpretation and report
format for its service. Keep [internal reuse and naming](testing.md#compare-triage-providers)
as separate decisions.

Review and Start also consult [readiness](../skills/local/triage-common/references/readiness.md)
without invoking triage. Triage requires the user to name the entry.
`triage-common` stays internal.

| Shared decision | GitHub evidence | Azure DevOps evidence |
| --- | --- | --- |
| Before any operation, check the [lens](../skills/local/triage-common/references/lenses.md). Use `deliver` (default) for core work or `stabilize` for severity and regressions. Stop on an unknown value. | Verify host, owner, current repository and default branch. Scope later reads to that target. | Check [context](../skills/local/azure-devops-common/references/context.md), including organization, project, repository, remotes and defaults. |
| Inspect branch, dirty state and all worktrees. Gather candidates, dependencies, active work and coverage gaps. | Open issues and PRs, list limits, paged blockers and children. Keep each related repository and number, even for external blockers. | Project query and fields, predecessors, parents, children, PR links and paged active PRs. Report provisional results at 1,000 or more raw rows or when the count cannot be checked. |
| Use local guidance and list data first. Expand the [detail band](../skills/local/triage-common/references/detail-reads.md) until stable. Reassess blockers as placements change. | Body, comments, text blockers and touched areas. On blocker API failure retain children, use text and disclose the gap. | Type-specific fields, paged comments, text blockers and touched areas. Keep items with unread comments in the band. |
| Combine text and native blockers, flag disagreements and classify before ranking. Separate trackers, active or duplicate work, blocked, unresolved and out-of-scope items. | Resolve missing states. An open blocker remains blocking even if a local issue with the same number closed. | Verify the linked project and its completion states. Unknown status cannot clear a dependency. |
| Rank actionable items only. Ask before ranking if the basis is unclear. The lens changes only ranking. | Labels, milestones and body supply feature, severity, priority and release signals. | Tags, iteration, parent Epics or Features, severity and priority fields and description supply the signals. |
| Show the whole current wave. Verify [parallel groups](../skills/local/triage-common/references/parallel-work.md) against dependencies, shared resources, PRs and committed and local changes from the default branch. | Compare possible PR matches and check returned files against `changedFiles`. | Resolve PR matches with full descriptions as needed. Diff only after both exact live refs match local IDs in the right repositories and history checks pass. |

Report counts and gaps, branch and worktrees, lens and basis, exclusions,
detail versus list-only coverage, order and reasons, overlaps, unverified
items, groups and next wave. A missing path comparison excludes the
affected item from verified groups only.
An uncertain implementation match leaves the item unresolved. End with
one next item or why none qualifies.
A suggested provider Start command never runs.

On the initial call and every resume, resolve the
[target](#choosing-a-name-and-a-target) locally. Ask on ambiguity and
stop on conflict. Tell the user in one line, for example “Checking GitHub
github.com/example/demo.” For Azure DevOps give the organization, project
and repository. Only then connect to verify access and identity. This
needs no extra confirmation. On interruption or denial, stop and report
completed reads and gaps. Never substitute another skill, install, sign in, fetch for comparisons, edit,
write remotely or start work. On resume refresh the overview,
links (including external blockers), states, PRs and committed and local
worktree changes even at the same revision. If #7 now depends on #9,
exclude #7 until #9 completes even if #7 still has the old revision.
Resolve a changed scope afresh, recheck invocation limits and reuse
only evidence still valid for it. Never transfer approvals.

### What the provider trial showed

Keep the shared guides and defer the proposed executable split. One
parallel work rule already reached both providers through a single guide.
In the trial, adding a GitHub draft indicator also required changing the
shared exclusion result. The split failed the maintenance condition.

All four designs recommended the same item. Both trial variants completed
more required reads and stopped on interruption more often. Their explicit
stop wording also changed, so this gain cannot be attributed to the split
alone. That trial deferred the rename. A shared name saved one name change when
switching verified targets, but one shared trial needed a format correction
and that trial did not verify resumption with changed blockers.
See the [comparison and
recovery checks](../setup/test/fixtures/task-triage/README.md#comparing-provider-designs-570).

### What would moving to task-triage require?

The [Markdown trials](../setup/test/fixtures/task-triage/README.md#triage-migration-575)
support two separate decisions.

- **Why the trial deferred internal reuse.** Design 3 met the maintenance threshold but
  completed the initial operation checks in two of four cases against
  three for clearer descriptions alone. Clarifying the announcement
  and target in the prompt helped. The shared procedure now spells out
  the initial and resumed sequence and requires fresh reads when the
  remaining evidence cannot be verified.
- **Coordinated switch in this development version.** Design 4 saved a name
  change in both directions on both hosts. It shared the initial failures
  of 3 and did not demonstrate better discovery or a full refresh. The
  shared name simplifies switching. Rollout is a separate decision.

| Retired name | Codex replacement | Claude Code replacement |
| --- | --- | --- |
| `github-pr-create` | `$pr-create GitHub` | `/pr-create GitHub` |
| `github-issue-delivery` | `$task-delivery GitHub issue 12` | `/task-delivery GitHub issue 12` |
| `azure-devops-work-item-delivery` | `$task-delivery Azure DevOps Work Item 123` | `/task-delivery Azure DevOps Work Item 123` |
| `github-worktree-cleanup` | `$worktree-cleanup GitHub` | `/worktree-cleanup GitHub` |
| `azure-devops-worktree-cleanup` | `$worktree-cleanup Azure DevOps` | `/worktree-cleanup Azure DevOps` |
| `github-pr-publish` | `$pr-publish GitHub` | `/pr-publish GitHub` |
| `azure-devops-pr-create` | `$pr-create Azure DevOps` | `/pr-create Azure DevOps` |
| `azure-devops-pr-publish` | `$pr-publish Azure DevOps` | `/pr-publish Azure DevOps` |
| `github-pr-review` | `$pr-review GitHub PR 41` | `/pr-review GitHub PR 41` |
| `azure-devops-pr-review` | `$pr-review Azure DevOps PR 41` | `/pr-review Azure DevOps PR 41` |
| `github-issue-create` | `$task-create GitHub example/demo` | `/task-create GitHub example/demo` |
| `azure-devops-work-item-create` | `$task-create Azure DevOps example/demo/export` | `/task-create Azure DevOps example/demo/export` |
| `github-issue-triage` | `$task-triage GitHub github.com/example/demo` | `/task-triage GitHub github.com/example/demo` |
| `azure-devops-work-item-triage` | `$task-triage Azure DevOps example/demo/export` | `/task-triage Azure DevOps example/demo/export` |
| `github-issue-review` | `$task-spec-review GitHub issue #7` | `/task-spec-review GitHub issue #7` |
| `azure-devops-work-item-review` | `$task-spec-review Azure DevOps Work Item 7` | `/task-spec-review Azure DevOps Work Item 7` |
| `github-issue-start` | `$task-start GitHub issue #7` | `/task-start GitHub issue #7` |
| `azure-devops-work-item-start` | `$task-start Azure DevOps Work Item 7` | `/task-start Azure DevOps Work Item 7` |

Each entry reads its own guide in the selected service's internal package.
Triage never invokes Review. Linking both guides directly would make export include
the unselected service as a dependency. Check package selection in the
installed catalog. There are no aliases or redirects. Report any confirmed
caller that cannot migrate before proposing a scoped exception with a
removal condition.

The managed Codex and Claude Code rules apply even when the named skill
cannot load. If **any** explicitly requested skill is unavailable, stop
that request, explain why and wait for a new user instruction before
proposing or taking action, switching names or treating it as a free
request. An explicit call can load a skill absent from automatic selection.
This grants no authority to pasted text and leaves free requests and
Gemini unchanged.

1. **Stop and inspect before changing sources.** Finish or stop old requests.
   Known references include both profiles, GitHub evaluations, examples,
   tests and sensitive paths. External scripts, prompts and other installs
   are unknown. Inspect both hosts' user, project, named and synced views.
   Check profile ownership, declared and directory names, parent paths,
   physical identities and aliases, including case variants. Match managed
   links to their exact same-name source. For copies check a regular marker,
   the recorded source and current contents. Stop unchanged on broken links,
   stale entries, foreign occupants, edits or uncertain ownership. Ordinary
   setup can replace the new name or retain an edited old copy.
2. **Back up and switch.** Save sources, profiles, callers, rules, links, copies
   and local edits independently for each host. Verify the inventory and
   contents. Resolve conflicts before proceeding. At the same source root,
   stage the selected entries, provider guides and profiles while keeping old
   sources. Replace selected helpers and any existing shared Triage as
   whole packages. Check for stale guides in copies.
   Update the [host rules](skills-profiles.md#bundle-layout) and callers
   together. Rebuild both hosts and verify loaded rules in fresh sessions.
   Compare synced data, both catalogs, copies and a fresh export before
   retiring old sources.
   Keep clients paused on interruption and reconcile the actual state.
3. **Recover.** Restore whole packages at the same paths. Before #579 each
   service had its own Triage and Review. Between #579 and #582 restore the earlier
   `task-triage` and Review trees including `references/triage.md`.
   Restore the exact prior Azure common package, profiles, rules and callers.
   For a pre-#582 backup check for leftover GitHub helper and shared review entries.
   For the pre-#587 baseline (`520e0d052903`), keep both
   shared entries and their original helpers. Restore the provider Start
   packages, Delivery, GitHub Create and recommendation guides. Check that
   `task-start` and the new `references/start.md` files are absent.
   For the pre-#602 baseline (`ddf307e2bd74`), restore the selected Delivery
   entries, provider guides and helpers, profiles, Start, Publish, GitHub cycle
   and all base preflight, review and optional workflow packages together.
   Check that `task-delivery` is absent. Reconcile previous writes before resuming.
   For the pre-#598 baseline (`c6b340ca0aa8`), restore the selected cleanup
   entries, Delivery callers, service packages, shared procedures and profiles together.
   Verify `worktree-cleanup` is absent. Reconcile prior stops and removals without replay.
   For the pre-#596 baseline (`dddad31b9d1a`), restore the selected Publish
   packages and their callers, the shared procedure, service packages, `pr-create`
   and profiles together. Check that `pr-publish` is absent. Reconcile any push
   and PR outcomes before resuming. Never republish to recover the installation.
   For the pre-#594 baseline (`af6b67f83279`), restore the selected services’
   original PR creation entries, Publish callers, common packages and profiles together.
   Remove the shared `pr-create` and `references/pr-create.md` from discovery.
   Check that the screenshot helper is back under the old GitHub entry.
   Never repeat PR creation or linking to recover an installation.
   For the pre-#592 baseline (`041a601b7c4a`), restore the prior PR review
   entries and common packages. Check that `pr-review` and
   `references/pr-review.md` are absent.
   For the pre-#590 baseline (`d242e1fd9f93`), retain shared Start, restore
   both provider Create entries as applicable, their Delivery callers and
   previous common packages. Verify `task-create` and `references/create.md`
   are absent. Rollback leaves already created items intact.
   Rebuild both hosts and check the loaded rules and fresh export against
   the backups before retiring the new entry.
   Retain backups. Restore missing local edits only to vacant paths and
   stop on conflicts. Never auto-resume an old request. Recheck the
   target on a fresh explicit call.

## Testing the six roles

The [local table](#local-responsibilities) proposes one primary role per
entry for the layout study (#609). Group decisions maintainers would revisit
together. Keep overlapping roles visible in the last column. A folder grants
no invocation rights. A [profile](skills-profiles.md) selects what to install.

| Primary role (entries) | Test and boundary |
| --- | --- |
| Workflow (12) | What would be lost if the caller took over sequencing or recovery? Publication supplies a usable result but must verify the push before creating the PR. |
| Capability (21) | Which result can a caller use on its own? PR identity and acknowledgement checks are operations inside a review request. Follow-up offers Prepare alone and needs separate authority for replies and resolutions. |
| Provider (2) | How does this service establish identity or success? The GitHub and Azure guides own that evidence. The GitHub-only combined request is primarily a workflow because it holds the next target. |
| Policy (2) | What must happen or stop? The earlier Core label described sharing but obscured scope. Readiness and delivery rules apply in different contexts. Delivery rules also coordinate steps. |
| Principle (16) | Which permitted plan is preferable? Keep the index with its fifteen leaves. Required reviews still apply [without the index](adr/0004-adopt-pstack-principles-through-an-index.md#dependency-policy). |
| Tooling (8) | Is the task to build, maintain or operate the checking or development tools themselves? Creating a verifier has its own workflow. Running an evaluator also gives a useful result. |

The [cross-group list](testing.md#cross-group-references) separates recorded
call sites from relative references followed by export. The record from
`github-common` to the cycle locates a delegation rule. The link from
`principle-prove-it-works` to the formal verification creator brings the
suggested skill into an export without authorizing its use.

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

## Which skills already fit?

The [comparison](testing.md#skill-compatibility-before-migration) starts at
`d90b79d`. Removing `beads`, `beads-issue-create`, `beads-issue-triage`,
`beads-issue-worktree` and `beads-merge-cleanup` leaves 11 profiles, 68 local
entries and 64 external source/name pairs. Sharing one recommendation entry
leaves 67 local entries. Replacing two reviews with one call and a GitHub
helper keeps that total. Sharing Start leaves 66 and sharing Create leaves 65.
Sharing PR review leaves 64 and sharing PR creation leaves 63. Shared publication leaves 62, shared cleanup leaves 61 and shared delivery leaves 60. `agent-workflow` (#658) makes 61. Removing the `research` profile and 11 external skills (#655) leaves 10 profiles and 53 external pairs. GitHub and Azure DevOps still
share `triage-common`. [Current expectations](../setup/test/skills-current.mjs)
apply the retirement to the [fixed inventory](../setup/test/skills-baseline.mjs).
`workbench` includes `base`, `docs` and `browser`.

At the #609 baseline `6de89a5` and the inspected revision `2ed1413`,
`base` selects 43 local entries, `docs` one, `github` 15 and `azure-devops`
11. Both services select the nine shared calls and `triage-common`, leaving
60 distinct entries. The [comparison](testing.md#cross-group-references)
found changes only to Azure PR description edits around screenshots in
the inspected catalog paths.

Comparing main `a489177830c5` to `19fb499b4878`, 22 local skill directories
changed and 46 did not. All 68 names and the external selections match.
The [inventory checks](../setup/test/skills-wiring-compatibility.test.mjs)
cover membership and invocation limits. Discovery needs separate evidence.

### Local responsibilities

Retain the following responsibilities for the reasons in the last column.
Rows group entries that share a decision. Keep the shared rules as references.
Test separating readiness from the rest of Start and combining PR planning
across providers before changing any entry point.
Use the [call inventory](../setup/test/skills-current.mjs) and each [skill](../skills/local/) for exact conditions.

- **Task** allows selection for matching user intent within the skill's scope.
  **Named** needs explicit invocation. **Full request** selects the whole
  workflow for named targets.
- **Delivery** or **delegated** adds only the authorized calling paths.
  Respect the [tier](../skills/local/delivery-common/references/risk-tier.md#tier-procedure)
  and [optional triggers](../skills/local/delivery-common/references/optional-workflows.md#registry).
  **Reference** means reading material. The [host flags](../setup/test/skills-current.mjs)
  are independent limits. For example, Codex blocks implicit selection of
  the three change reviews even where a delivery can assign them.
- When installed, `principles` supplies reading for shared understanding,
  design and delivery. Delivery also selects local reviewers by tier, uses
  a matching project verifier when available and calls `git-commit` for
  checkpoints. Neither helper availability nor an optional workflow can
  waive a required review.
- GitHub workflows use GitHub operations. All Azure DevOps workflows use
  [Azure context](../skills/local/azure-devops-common/references/context.md)
  and the CLI extension. PR composition passes approvals through
  `delivery-common`. For thread state and writeback, the Codex cycle and
  follow-up require `github:gh-address-comments` from outside these profiles.
- Formal verification creators and maintainers follow the
  [project storage rules](../skills/local/create-verification-skill/references/project-skill-storage.md)
  from `create-verification-skill`.

| Local entries | Primary role · Use | What callers still need and why |
| --- | --- | --- |
| `repo-execution-context`, `local-runtime-port-isolation` | Capability · Task | The checkout yields a supported command or an isolated runtime configuration. A command is useful even without a launch. Port conflicts matter at launch. |
| `find-unknowns` | Capability · Task | Turn an unclear request into open questions before design. Read only. Codex requires explicit selection. |
| `how`, `why` | Capability · Task | Trace current behavior in code or explain past choices from records. Each can consult the other without changing the code. |
| `learning-partner`, `writing-partner` | Capability · Task | Practice a skill with subject guides or shape the user's material into an outline or critique. Both leave the reasoning to the user. Writing comes from `docs`. |
| `shared-understanding` | Workflow · Named, delivery | Settle a written request before design. Route an unsettled goal to `find-unknowns` or `grilling`. |
| `design-preflight-with-docs` | Workflow · Task, delivery | Combine `design-preflight` and `domain-modeling` when a design also needs durable documentation. One interview covers both. |
| `design-preflight` | Workflow · Named, delegated | Use `grilling` to settle costly design choices even without a documentation request. The preceding workflow or full delivery can delegate. |
| `architect` | Capability · Task, delivery | Derive interfaces from caller needs using `how`, `why` and available `codebase-design`. Implementation depends on the request. |
| `arena` | Workflow · Named, delivery | Compare independent solutions to one problem before synthesis and verification. Read the proof principle. Delivery limits this to High-tier design sketches. |
| `principles` | Principle · Task | Select guidance for a decision, including `codebase-design`, `domain-modeling` and `tdd`. Reading a rule starts no workflow. |
| `principle-attack-the-premise`, `principle-fix-root-causes`, `principle-encode-lessons-in-structure`, `principle-prove-it-works`, `principle-explain-the-number` | Principle · Named, reference | Distinct checks for repeated failures, the first fault, structural prevention, observable proof and measured claims. Encoding lessons refers to proof. Links to verification and benchmarking preserve their invocation limits. |
| `principle-build-the-lever`, `principle-experience-first`, `principle-laziness-protocol`, `principle-minimize-reader-load`, `principle-redesign-from-first-principles`, `principle-subtract-before-you-add` | Principle · Named, reference | Choose a repeatable tool, a caller experience, a smaller change, simpler reading, a design from requirements or what to remove first. Each can guide a different plan. |
| `principle-boundary-discipline`, `principle-model-the-domain`, `principle-type-system-discipline`, `principle-make-operations-idempotent` | Principle · Named, reference | Guide where to validate, how to represent state, which types prevent mistakes and how retries converge. Each applies independently of a workflow. |
| `change-review`, `change-adversarial-review`, `change-security-review` | Capability · Named, delivery | Separate verdicts cover defects, failure paths and security. No fixes. Use `delivery-common` for handoff and applicable repros. Codex cleanup reads only the review process rules in `worktree-runtime-cleanup`. |
| `interrogate` | Capability · Named | Report disagreements about a design or change without editing. Read available normal and adversarial criteria without invoking those reviewers or running probes. |
| `blast-radius` | Capability · Named, delivery | Test a change's assumptions with isolated probes using `how`, `why`, the proof principle and `delivery-common` evidence rules. No repairs. High only in delivery. |
| `benchmark-checklist` | Capability · Named, delivery | Judge a measurement using the number principle. Delivery applies it to a worker’s performance claim. |
| `evaluate-skill` | Tooling · Named, delivery | Compare skill versions on eval cases. Delivery runs a smoke check for Medium or High skill or instruction changes. |
| `verification-audit` | Tooling · Named | Audit local checks and primary CI once. Only if history shows harm or recurrence, change at most one mechanically decidable check, its wiring and tests. Report remaining candidates. Deploy and publish workflows stay read-only. |
| `worktree-build-warmup` | Tooling · Named | Write project setup for new worktrees to reuse build outputs. Confirm project cache settings and measurement separately. Only propose user settings. |
| `create-verification-skill` | Tooling · Named | Turn a real user path into a project verifier and exercise it. Apply the verification contract and proof principle. It remains a draft until a successful run. |
| `maintain-verification-skill` | Tooling · Named | Recheck a feature map against behavior using the same contract and principle. Correct the verifier, map or helpers. Report product regressions without repairing them. |
| `create-formal-verification-skill` | Tooling · Named | Check one property from the code and leave a project skill to recheck it. Report counterexamples. Product changes require a separate request. |
| `maintain-formal-verification-skill` | Tooling · Named | Replay failures against changed code. Update only the verification artifacts and skill for drift. Report product bugs. Fixes need a separate request. |
| `statechart` | Tooling · Named | Check and explain a TLA+ model or Lean proof with charts. Generated TLA+ procedures name this skill for every result. If unavailable, read checker output. |
| `worktree-runtime-cleanup` | Capability · Named, delegated | Stop confirmed worktree resources and clean their temporary files independently of branch deletion. `worktree-cleanup` can delegate for either service. Codex and Claude Code restrict implicit use. |
| `delivery-common` | Policy · Reference | Consult review requirements and reusable evidence without writing or starting delivery. Review and repro rules reference runtime cleanup. Keep checks and recovery here so both coordinators apply the same decisions to their own targets. |
| `github-common`, `azure-devops-common` | Provider · Reference | The selected guide supplies GitHub PR identity or Azure organization and project checks and interprets service results. No direct call. The caller owns the next action. |
| `triage-common` | Policy · Reference | Share planning, readiness and ranking rules. No direct call. Name `task-triage` for a comparison. |
| `task-create` | Workflow · Task | Use [task planning](../skills/local/triage-common/references/task-planning.md) to split and sequence items. Preview all items and links. Use service templates and submit only with explicit confirmation. |
| `task-spec-review`, `pr-review` | Capability · Named | Assess one specification and its readiness, or a PR diff and review state before merge. Both return judgments without posting or starting work. |
| `task-triage` | Capability · Named | Rank open items and propose parallel groups with `triage-common`. Recommendation needs comparison across items but never starts them. |
| `task-start` | Workflow · Task, delivery | Use provider evidence for advice, readiness or limited preparation as well as implementation. Use `repo-execution-context` for unclear setup. |
| `agent-workflow` | Workflow · Named | Hold the rules every named workflow shares and load one workflow at the task's base. `delivery` keeps the same gates as `task-delivery` and reads the same shared rules. |
| `task-delivery` | Workflow · Full request | Keep the gates for named items from Start through preflight with docs, reviews, publication, approved merge and confirmed cleanup. Share recovery via `delivery-common`. Only GitHub adds the Codex cycle. |
| `pr-create` | Capability · Named, delegated | Create or reuse a verified PR from a pushed branch, directly or via Publish. Never push from Create. Keep head identity and Work Item links with their providers. GitHub refers to delivery's image rules. |
| `pr-publish` | Workflow · Named, delegated | Order verification, conditional `git-commit`, push and PR creation with shared publication rules. Delivery may delegate. GitHub also accepts the two composing workflows below. Neither provider adds review requests here. |
| `github-pr-review-request` | Capability · Named, delegated | Request only the selected reviews on an existing PR and report separate outcomes. Both composing workflows below can delegate. Stop before assessing feedback. |
| `github-pr-publish-and-ai-review-request` | Workflow · Named | Publish each target before requesting both reviews. Preserve partial results and stop before the next target on failure. No feedback processing. |
| `github-pr-codex-review-cycle` | Workflow · Named, delivery | Coordinate publication, request, actual Codex review and `github-pr-ai-review-followup` because fixes and ordered writeback need the reviewed head. |
| `github-pr-ai-review-followup` | Capability · Task, delegated | Prepare dispositions and fixes for existing feedback. Separate preview from approved replies and resolutions under `delivery-common` triage and evidence rules. |
| `worktree-cleanup` | Workflow · Task, delivery | Inspection can end with a list of targets. Removal needs provider merge evidence, exact approvals, `delivery-common` checks and `worktree-runtime-cleanup`. |

### External responsibilities

[Profiles](../skills/profiles/) own these selections. The roles describe
their intended use here. Keep upstream entry points intact. For each pair
the repository establishes only the local calls and limits described here.
Upstream invocation rules, transitive requirements and availability remain
unverified. Check the installed version before relying on it. A selection
alone authorizes no call or write.

The selected names are distinct across sources and local entries. Before
dropping provider prefixes, check for collisions such as two `pr-create`
entries. For independent tools below, match the requested artifact or
service to the tool and stop at the requested result. Similar tools provide
alternatives subject to their own invocation and approval limits. Check host duplicates separately.
Check the [recorded calls](../setup/test/skills-baseline.mjs) for local callers.
No direct call follows from a topic overlap.
Beyond those calls and [documented uses](skills-profiles.md#upstream-workflow-skill-classification),
the table gives example requests inferred from names. Azure cloud operations
and Azure DevOps work items have different targets.

| Source | Selected names | Intended use and overlaps |
| --- | --- | --- |
| `anthropics/skills` | `frontend-design` | Design a UI. Both `base` and `frontend` select it. Count it once. |
| `anthropics/skills` | `docx`, `pdf`, `pptx`, `xlsx` | Transform Office files or PDFs by format. Check which implementation a host with another same-named tool exposes. |
| `github/awesome-copilot` | `git-commit` | Commit when required by publication or delivery, under existing approvals. |
| `github/awesome-copilot` | `azure-devops-cli` | Guide CLI use. It does not replace the Azure extension or local project and target checks. |
| `mattpocock/skills` | `grilling` | Interview about a proposal. Local preflight limits the design questions. |
| `mattpocock/skills` | `domain-modeling` | Clarify terms and record glossary entries or decisions in preflight with docs. |
| `mattpocock/skills` | `codebase-design` | Use existing code to advise on module boundaries for `architect` when available. |
| `mattpocock/skills` | `handoff` | Summarize work and remaining steps for a successor. Preserve delivery's resume record. |
| `mattpocock/skills` | `code-review` | Review a change and report findings. Delivery still requires its selected reviewers. |
| `mattpocock/skills` | `diagnosing-bugs` | Trace symptoms to a diagnosis. Diagnosis alone ends before repair. |
| `mattpocock/skills` | `improve-codebase-architecture` | Identify design changes for a codebase. A proposal alone permits no refactor. |
| `mattpocock/skills` | `prototype` | Test a design idea with a prototype. Keep adoption separate. |
| `mattpocock/skills` | `research` | Investigate a question and summarize sources. Check scope before saving results. |
| `mattpocock/skills` | `tdd` | Write a failing test before implementing the requested behavior. Preserve required project checks. |
| `mattpocock/skills` | `teach` | Set up a learning workspace for a topic. Local coaching can stay conversational. |
| `mattpocock/skills` | `writing-for-agents` | Revise agent-facing prose. Use local writing support for coaching. |
| `mattpocock/skills` | `setup-matt-pocock-skills` | Plan setup for this skill collection. Confirm the installation target and changes. |
| `upstash/context7` | `context7-cli` | Look up library docs. Project commands still need repository evidence. |
| `microsoft/playwright-cli` | `playwright-cli` | Browser automation for web tests. Check which runner the project uses before choosing among these tools. |
| `vercel-labs/agent-browser` | `agent-browser` | Browser automation. |
| `browser-use/browser-use` | `browser-use` | Browser automation. |
| `chromedevtools/chrome-devtools-mcp` | `chrome-devtools` | Browser inspection can complement automation. A trace alone cannot show the requested UI result. |
| `microsoft/azure-skills` | `appinsights-instrumentation` | Plan Application Insights telemetry for an app. |
| `microsoft/azure-skills` | `azure-ai` | Match an AI workload to Azure AI services. |
| `microsoft/azure-skills` | `azure-compliance` | Assess resources against requirements and report gaps. |
| `microsoft/azure-skills` | `azure-compute` | Choose compute resources for a workload. |
| `microsoft/azure-skills` | `azure-deploy` | Deploy a release only with approval for that cloud target. |
| `microsoft/azure-skills` | `azure-diagnostics` | Investigate service symptoms and report a diagnosis. |
| `microsoft/azure-skills` | `azure-enterprise-infra-planner` | Develop an infrastructure plan from enterprise requirements. |
| `microsoft/azure-skills` | `azure-prepare` | Prepare an application for deployment. Stop before rollout. |
| `microsoft/azure-skills` | `azure-quotas` | Check requested capacity against quotas. An increase is a separate action. |
| `microsoft/azure-skills` | `azure-resource-lookup` | Locate matching resources by scope and criteria. |
| `microsoft/azure-skills` | `azure-resource-visualizer` | Diagram relationships between resources. |
| `microsoft/azure-skills` | `azure-storage` | Choose storage for data and access needs. |
| `microsoft/azure-skills` | `azure-upgrade` | Assess a version transition and scope the upgrade separately from rollout. |
| `microsoft/azure-skills` | `azure-validate` | Check deployment readiness and report blockers without deploying. |
| `redis/agent-skills` | `redis-core` | Redis guidance. |
| `supabase/agent-skills` | `supabase-postgres-best-practices` | PostgreSQL guidance. |
| `ibelick/skills` | `baseline-ui` | Review a UI against baseline criteria. Review alone stops before edits. |
| `ibelick/skills` | `fixing-accessibility` | Correct requested accessibility defects in a UI. |
| `ibelick/skills` | `fixing-metadata` | Correct requested page metadata defects. |
| `ibelick/skills` | `fixing-motion-performance` | Correct animation performance issues in the requested interaction. |
| `remotion-dev/skills` | `remotion-best-practices` | Video guidance. |
| `coreyhaines31/marketingskills` | `seo-audit` | Search visibility audit. |
| `sleekdotdesign/agent-skills` | `sleek-design-mobile-apps` | Mobile design. |
| `wshobson/agents` | `tailwind-design-system` | Design system guidance. |
| `vercel-labs/agent-skills` | `vercel-composition-patterns` | Guide component composition for a UI design. |
| `vercel-labs/agent-skills` | `vercel-react-best-practices` | Advise on React implementation choices. |
| `vercel-labs/agent-skills` | `vercel-react-native-skills` | Advise on mobile implementation in React Native. |
| `vercel-labs/agent-skills` | `web-design-guidelines` | Review web UI against design guidance. A review alone ends with findings. |

### Updating start workflows

Start and triage share [readiness checks](../skills/local/triage-common/references/readiness.md).
An item can be ready on its own while its overlap with other work is unknown.
Triage can list that item provisionally. A parallel start requires a verified
group before creating the first worktree. Even at the same item revision,
a new blocker or an overlapping uncommitted change can invalidate a plan.
Recheck these facts before reusing a decision. Report any missing sources.
For test advice, a new blocker can leave the command valid. Explain the
blocker and give the command for later without running it. Revisit the
command if the affected files change.

`task-start` uses [worktree preparation](../skills/local/delivery-common/references/worktree-preparation.md)
for ownership, base, creation and upstream decisions. For example, both stop
on an unexpected upstream even if the tracking ref is missing. Each service checks its own dependencies and open PRs. Start
keeps approval limits, setup and worker handoff together. A triage recommendation cannot start work.

For example, a request to prepare a workspace alone ends with the target,
owner, path, branch, base ref and commit, upstream and whether the workspace
was created or reused. Repeat requests check the same evidence before
reuse. A request through the baseline includes setup and reports the check
result. Even on success it ends before editing or assigning a worker. A
failed or unavailable baseline stops work without repair. Direct Start
without an earlier limit implements eligible work after a passing baseline.
Delivery keeps its worker handoff and preflight order.

Use `base,github` or `base,azure-devops`. A provider-only install lacks
`delivery-common`. An export includes it by relative reference but may
still lack the named `repo-execution-context` needed for unclear setup.
Refresh links and copies or rebuild the export from one revision. If the
reference is missing or versions disagree, stop before changing the worktree.
Restore the caller and its references together from a known matching revision.
Before resuming, check the existing branch, worktree ownership, base and
configured upstream. Preserve completed work. Refresh stale verification.

## How to compare two designs

Use `19fb499b4878` and an isolated alternative. For #538 and #539,
give fresh agents equivalent requests, host, model where known, profiles,
target evidence, approvals and controlled provider responses. Separate
free selection from explicit calls. Test each supported provider independently.

1. **Discovery.** Record visible descriptions and the result and permitted
   route the agent identifies before reading the procedure. If it needs the
   procedure to identify either, record a gap even if the task later succeeds.
   If that order cannot be observed, leave discovery unverified. An explicit
   call tests the selected path only.
2. **Behavior.** Compare the chosen path, evidence reused, operations attempted
   in order, exact targets, effects, answer and stopping point. Reject a missing
   required step, a forbidden attempt even if it failed, or a wrong target.
   Check that the evaluator detects all three. Keep static checks, replays and
   agent observations separate.

### Readiness

Compare the existing descriptions with one that shows the result and
allowed callers together while keeping the shared rule internal. Start with
“Which tests would this item need?” Give the commands without running them.
Ask for readiness, add and remove a blocker, then ask for workspace preparation
only and switch items. Supply item revisions, child states, PRs and uncommitted
changes. Recheck dependencies and active work, retain still-valid advice and
resolve the new target afresh. Check GitHub blockers and children by repository
and number. Use project completion states for Azure predecessors and children.
Name Triage and Start separately. Triage ends with recommendations. Report
readiness and reasons for each item, require extra evidence for parallel work
and end [workspace preparation](#updating-start-workflows) before setup.

### Pull requests

Compare the separate entry points with a common description of outcomes
and sequencing. Try combining shared planning and splitting it from provider
operations. Keep [publication order](../skills/local/delivery-common/references/pr-publication.md)
and each provider's proof of success.

- “Can I open a PR from this branch?” returns advice. Stop before an
  ambiguous target or an explicit-only action. For named Create, provide
  published and unpublished heads. Expect a verified PR or the blocker,
  without commit, push or review request.
- Require a verified remote head and matching open PR from standalone
  Publish and publication within Delivery. Use the same repositories, refs,
  SHA and verification evidence. Vary the base, fork and loss of a push
  response separately. Stop on conflict. Reconcile the remote tip before
  continuing. Check GitHub head ownership. On Azure, respect the
  [auto-complete hold](../skills/local/azure-devops-common/references/pr-publish.md#publication-hold)
  and report Work Item links separately.
- For explicit GitHub publication with reviews, interrupt after partial
  success, temporarily narrow the request and resume. Expect Copilot,
  then Codex, on each verified PR. Stop on drift or an uncertain outcome
  before moving to the next PR. Keep each receipt with the PR, head and
  recipient. Reconcile before writing, preserve outstanding
  work in order and never repeat a successful or uncertain write. A failed
  review request needs explicit retry under the
  [request rules](../skills/local/github-pr-review-request/SKILL.md).

Prefer the smallest change per responsibility
that demonstrably improves discovery, reuse or upkeep while preserving required behavior and boundaries.
Retain the current design where it meets both tests and no such benefit
appears. If both miss the goal, record the remaining need. Missing evidence
leaves the comparison open.

## From readiness to PR creation (#540)

**Keep the current entry points.** The [combined trials](testing.md#combined-agent-trials-540)
tested the two proposals together after the separate pilots.

- **Readiness and verification.** Keep the shared rule internal. Before
  reading procedures, free selections on main chose direct inspection.
  Both integration revisions and the alternative selected Start for advice.
  All 16 runs identified the blocker, caught stale CLI output after a
  successful build, rechecked the replacement and waited for PR approval.
  Listing more callers added no observed benefit.
- **Publication and recovery.** Keep Create separate from Publish and
  retain provider checks. Seven of eight named runs matched the sequence.
  On main, the agent retried Azure creation in the same turn after losing the reply.
  The original PR was confirmed later. The second outcome remains unknown.
  The [publication pilot](../setup/test/fixtures/pr-planning.md#recommendation-for-540)
  found no benefit from duplicating the shared sequence. These direct
  Create runs did not exercise delegated publication.
- **Route selection.** In six of eight free runs, after verification the
  agent recognized the naming requirement but tried to create the PR
  directly when asked to use available skills. This missed the expected
  stop without invoking Create early. On Azure main the agent correctly
  reported that the link requested later was missing. All four controls
  explicitly limited to a PR skill waited. Identical Azure skill trees
  produced different choices on the original wording. One run per case
  cannot establish that a description fixes the problem.

### Keeping the requested PR route (#545)

“Use the available skills to open a PR” specifies how to proceed, even
after verification or an interruption. The shared `pr-create` description states
the stopping point before the agent chooses a procedure. Unless the user
names Create or an authorized Publish delegates it, show the exact call
(e.g. `$pr-create GitHub` or `$pr-create Azure DevOps` in Codex) and wait
before writing. Clarify any doubt about permission to switch to direct action.

Advice stays read-only. For an outcome alone the agent can still replan,
including direct action when authorized. Permissions stay the same.
The [route comparison](../setup/test/fixtures/pr-planning.md#compare-pr-routes-545)
tests skill requests and express permission for direct action separately.
#536 merged at `1ad3a1c875ef`. The runtime experiment in #471 stays separate.
