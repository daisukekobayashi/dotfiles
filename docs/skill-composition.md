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
while its basis holds. If the scope moves from documentation to installation
code, it revisits the map for `skills-runtime.test.mjs` and checks the
base revision's sensitive paths when recommending reviews.

### Asking about reviews

For a specific change, consult [Review requirements](../skills/local/delivery-common/references/risk-tier.md#review-requirements)
to report the comparison base, target, required reviews and unknowns.
Advice alone starts no tests, reviews or delivery. A request to implement
and run `$change-review` ends before publication. If the CLI still prints
the old value after a successful build, report the failed output check.

Suppose the author then edits a task file without committing it.
[Reusable evidence](../skills/local/delivery-common/references/completion.md#reusable-evidence)
keeps the agreed design and review of the committed change. The edited
file needs fresh verification. On explicit delivery resume, a one-time
security review exception expires even if HEAD has not moved.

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

## Choosing a name and a target

Give a new local skill a short name for the outcome callers want. Add a
provider when it distinguishes the work. Keep existing entry points and
external names intact. A common prefix on every local name or an alias for
an external skill would make callers learn a second naming scheme.

For example, [`base`](../skills/profiles/base.json) already supplies `triage`
from `mattpocock/skills`. That workflow can update issues. The local
[`github-issue-triage`](../skills/local/github-issue-triage/SKILL.md)
recommends work without changing issues or starting implementation.
`task-triage` is a candidate for a shared recommendation skill. It avoids
the name collision but still needs to say that it only recommends work.
It is not an installed entry point.

Suppose a future caller asks for a recommendation across the open items
in the current project. These examples describe target selection for that
candidate. They leave argument syntax and storage open.

| Input | What the caller can do |
| --- | --- |
| The user specifies GitHub, or a delegating workflow already established a GitHub repository. | Keep the named provider and any bound repository. Verify the target against repository evidence before reading issues. |
| Neither is specified and the checkout identifies just one verified GitHub target. | State that target and proceed with the permitted reads. Return a recommendation, leaving the issues unchanged. |
| No target can be established, or several remain possible. | Ask for the missing provider or project, or ask which candidate to use, before contacting one. |
| The request, delegated target or repository evidence conflict. | Stop and report the discrepancy. Never switch providers or transfer approvals. [Provider checks](../skills/local/azure-devops-common/references/context.md#repository-resolution) still apply, even for a named target. |

### Which uses are allowed?

- **Explicit only.** Even with a verified GitHub remote, the agent can use
  `github-issue-triage` only when the user names it.
- **Agent selection.** When the test command is unclear, the agent can select
  `repo-execution-context` within the task, as in the test example above.
- **Delegation.** An explicit publication request lets `github-pr-publish`
  call `github-pr-create` with the original request, exact branch, base,
  resolved repositories and existing approvals. Creation still cannot push.
- **Reference only.** The triage skills read ranking rules from
  [`triage-common`](../skills/local/triage-common/SKILL.md). It has no direct
  invocation. Reading rules grants no permission to act.

### What must travel with a skill?

Trace the publication example in both directions. Publication **invokes**
creation to get a verified PR. Creation **refers** back to the
[delivery screenshot policy](../skills/local/github-issue-delivery/SKILL.md#verification-screenshots)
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

- Preserve names, invocation limits, callers, relative paths to rules and
  helpers, and profile resolution alone and in combination. Check fresh and
  existing user and project installs, including links and refreshed copies.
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

## Which skills already fit?

The [comparison](testing.md#skill-compatibility-before-migration) starts at
`d90b79d`. Removing `beads`, `beads-issue-create`, `beads-issue-triage`,
`beads-issue-worktree` and `beads-merge-cleanup` leaves 11 profiles, 68 local
entries and 64 external source/name pairs. GitHub and Azure DevOps still
share `triage-common`. [Current expectations](../setup/test/skills-current.mjs)
apply the retirement to the [fixed inventory](../setup/test/skills-baseline.mjs).
`workbench` includes `base`, `docs`, `browser` and `research`.

### Local responsibilities

Read the first column as entries with a common purpose or boundary. Each
has its own outcome or supplies a rule to existing callers. The two start workflows
share the same preparation decisions, as shown below.

- **Task** allows selection for matching user intent within the skill's scope.
  **Named** needs explicit invocation. **Full request** selects the whole
  workflow for named targets.
- **Delivery** or **delegated** adds only the authorized calling paths.
  Respect the [tier](../skills/local/delivery-common/references/risk-tier.md#tier-procedure)
  and [optional triggers](../skills/local/delivery-common/references/optional-workflows.md#registry).
  **Reference** means reading material. The [host flags](../setup/test/skills-baseline.mjs)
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

| Local entries | Use | Responsibility and dependencies |
| --- | --- | --- |
| `repo-execution-context`, `local-runtime-port-isolation` | Task | Core guidance for choosing a supported command or isolating ports before launch. Each reads the project’s own setup. |
| `find-unknowns` | Task | Read-only discovery before design. Codex requires explicit selection. |
| `how`, `why` | Task | Read-only capabilities. Use the other when explaining behavior requires history or history requires a current trace. |
| `learning-partner`, `writing-partner` | Task | Coach practice or writing when requested. The user supplies the reasoning. Learning has its own subject guides. Writing comes from `docs`. |
| `shared-understanding` | Named, delivery | Read back intent before design. Point unresolved goals to `find-unknowns` or `grilling`. |
| `design-preflight-with-docs` | Task, delivery | Combine `design-preflight` and `domain-modeling` in one interview. |
| `design-preflight` | Named, delegated | Constrain `grilling` to design risks. The documentation workflow and full deliveries can select it. |
| `architect` | Task, delivery | Design interfaces using `how`, `why` and available `codebase-design`. A design can stand alone. |
| `arena` | Named, delivery | Compare independent alternatives. Delivery limits this to High-tier design sketches. Read the proof principle for synthesis. |
| `principles` | Task | Index the leaves below and point to existing guidance, including `codebase-design`, `domain-modeling`, `karpathy-guidelines` and `tdd`. Reading a reference cannot activate a workflow. |
| `principle-attack-the-premise`, `principle-fix-root-causes`, `principle-encode-lessons-in-structure`, `principle-prove-it-works`, `principle-explain-the-number` | Named, reference | Guidance on failures and evidence. Encoding a lesson refers to proof. Links to formal verification and benchmarking leave their invocation gates intact. |
| `principle-build-the-lever`, `principle-experience-first`, `principle-laziness-protocol`, `principle-minimize-reader-load`, `principle-redesign-from-first-principles`, `principle-subtract-before-you-add` | Named, reference | Independent guidance on scope, tooling and design trade-offs. |
| `principle-boundary-discipline`, `principle-model-the-domain`, `principle-type-system-discipline`, `principle-make-operations-idempotent` | Named, reference | Independent guidance on input, state and repeated operations. |
| `change-review`, `change-adversarial-review`, `change-security-review` | Named, delivery | Distinct correctness, failure and security judgments. Use `delivery-common` rules for handoff and applicable repros. Codex review cleanup uses only the review process rules in `worktree-runtime-cleanup`. |
| `interrogate` | Named | Read-only synthesis. Read available normal and adversarial criteria without invoking those reviewers or running probes. |
| `blast-radius` | Named, delivery | Isolated probes use `how`, `why`, the proof principle and `delivery-common` evidence rules. Delivery selects it only at High. No repair. |
| `benchmark-checklist`, `evaluate-skill` | Named, delivery | Check a measurement against the number principle or compare a skill using its eval cases. Delivery triggers on a performance claim or a Medium/High skill or instruction change respectively. |
| `verification-audit`, `worktree-build-warmup` | Named | Tooling workflows for a single repository audit or measured build reuse. Each needs project evidence before changing setup. |
| `create-verification-skill`, `maintain-verification-skill` | Named | Create or refresh a project verifier using the creator’s verification contract and the proof principle. |
| `create-formal-verification-skill`, `maintain-formal-verification-skill`, `statechart` | Named | The creator and maintainer use project storage rules from `create-verification-skill`. Generated TLA+ procedures must name `statechart` for every result. If it is not installed, read the checker’s own output. `statechart` also explains Lean proofs. |
| `worktree-runtime-cleanup` | Named, delegated | Tooling for confirmed runtime resources, called in full by both cleanup workflows. Codex and Claude Code restrict implicit use. |
| `delivery-common` | Reference | Own shared workflow rules, checks and recovery. The caller retains its target and approvals. Review and repro rules also reference runtime cleanup. |
| `azure-devops-common`, `triage-common` | Reference | Azure target resolution and shared readiness and ranking rules respectively. Neither accepts a direct request. |
| `github-issue-create`, `azure-devops-work-item-create` | Task | Provider workflows preview issues or work items. Creation requires confirmation. |
| `github-issue-review`, `azure-devops-work-item-review`, `github-pr-review`, `azure-devops-pr-review` | Named | Read-only judgments about scope before implementation or changes before merge. No posting. |
| `github-issue-triage`, `azure-devops-work-item-triage` | Named | Read-only recommendations use `triage-common` for ranking, detail reads and parallel groups. |
| `github-issue-start`, `azure-devops-work-item-start` | Task, delivery | Collect provider evidence and assign workers. Share worktree preparation below and use `repo-execution-context` for unclear setup. |
| `github-issue-delivery`, `azure-devops-work-item-delivery` | Full request | Coordinate the matching start, preflight with docs, publication and cleanup through `delivery-common`. Only GitHub adds the Codex cycle. |
| `github-pr-create`, `azure-devops-pr-create` | Named, delegated | Create or reuse a PR for a published branch, directly or via publication. GitHub refers to delivery’s image rules. |
| `github-pr-publish`, `azure-devops-pr-publish` | Named, delegated | Use shared publication, conditional `git-commit` and matching PR creation. Delivery may delegate. GitHub also accepts the two composing workflows below. |
| `github-pr-review-request` | Named, delegated | Request selected reviewers for an existing PR. Either composing workflow below may delegate. |
| `github-pr-publish-and-ai-review-request` | Named | Compose publication and review request. Preserve partial results. |
| `github-pr-codex-review-cycle` | Named, delivery | Combine publication, request, actual review and `github-pr-ai-review-followup`. Keep provider writeback ordered. |
| `github-pr-ai-review-followup` | Task, delegated | Assess feedback, prepare fixes and handle writeback under the caller’s authority. Use `delivery-common` for triage and evidence. |
| `github-worktree-cleanup`, `azure-devops-worktree-cleanup` | Task, delivery | Verify provider merge evidence and exact approvals. Use `delivery-common` checks and `worktree-runtime-cleanup` before removal. |

### External responsibilities

[Profiles](../skills/profiles/) own these selections. The roles describe
their intended use here. Keep upstream entry points intact. For each pair
the repository establishes only the local calls and limits described here.
Upstream invocation rules, transitive requirements and availability remain
unverified. Check the installed version before relying on it. A selection
alone authorizes no call or write.

| Source | Selected names | Role in this repository |
| --- | --- | --- |
| `anthropics/skills` | `frontend-design`, `webapp-testing` | UI design and testing in both `base` and `frontend`, counted once. |
| `anthropics/skills` | `docx`, `pdf`, `pptx`, `xlsx` | Office file tools. |
| `github/awesome-copilot` | `git-commit` | Commit when required by publication or delivery, under existing approvals. |
| `github/awesome-copilot` | `azure-devops-cli` | Azure DevOps guidance. The CLI extension remains a separate prerequisite. |
| `mattpocock/skills` | `grilling`, `domain-modeling`, `codebase-design` | Preflight interview, vocabulary and architecture guidance for the local callers above. |
| `mattpocock/skills` | `triage`, `implement`, `handoff`, `to-spec`, `to-tickets`, `grill-me`, `grill-with-docs` | Independent planning and execution workflows. Local triage stays read-only. Local preflight uses `grilling` once. |
| `mattpocock/skills` | `ask-matt`, `code-review`, `diagnosing-bugs`, `improve-codebase-architecture`, `prototype`, `research`, `tdd`, `teach`, `wayfinder`, `writing-for-agents`, `setup-matt-pocock-skills` | Investigation, implementation, teaching and setup aids. `code-review` cannot satisfy the delivery review gate. |
| `forrestchang/andrej-karpathy-skills` | `karpathy-guidelines` | Engineering principles. |
| `upstash/context7` | `context7-cli` | Documentation lookup. |
| `microsoft/playwright-cli` | `playwright-cli` | Browser automation. |
| `vercel-labs/agent-browser` | `agent-browser` | Browser automation. |
| `browser-use/browser-use` | `browser-use` | Browser automation. |
| `chromedevtools/chrome-devtools-mcp` | `chrome-devtools` | Browser inspection. |
| `microsoft/azure-skills` | `appinsights-instrumentation`, `azure-ai`, `azure-compliance`, `azure-compute`, `azure-deploy`, `azure-diagnostics`, `azure-enterprise-infra-planner`, `azure-prepare`, `azure-quotas`, `azure-resource-lookup`, `azure-resource-visualizer`, `azure-storage`, `azure-upgrade`, `azure-validate` | Azure service operations and planning. No deployment approval follows from selection. |
| `redis/agent-skills` | `redis-core` | Redis guidance. |
| `supabase/agent-skills` | `supabase-postgres-best-practices` | PostgreSQL guidance. |
| `ibelick/ui-skills` | `baseline-ui`, `fixing-accessibility`, `fixing-metadata`, `fixing-motion-performance` | UI review and repair. |
| `remotion-dev/skills` | `remotion-best-practices` | Video guidance. |
| `coreyhaines31/marketingskills` | `seo-audit` | Search visibility audit. |
| `sleekdotdesign/agent-skills` | `sleek-design-mobile-apps` | Mobile design. |
| `wshobson/agents` | `tailwind-design-system` | Design system guidance. |
| `vercel-labs/agent-skills` | `vercel-composition-patterns`, `vercel-react-best-practices`, `vercel-react-native-skills`, `web-design-guidelines` | Component, React, mobile and web design guidance. |
| `karpathy/nanochat` | `read-arxiv-paper` | Paper reading. |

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

Both start skills use [worktree preparation](../skills/local/delivery-common/references/worktree-preparation.md)
for ownership, base, creation and upstream decisions. For example, both stop
on an unexpected upstream even if the tracking ref is missing. Each keeps
its own dependency lookup, open PR checks, approvals, setup and worker
handoff. A triage recommendation cannot start work.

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
