# Which task does this call concern?

[日本語](task-context.ja.md) · [Glossary](../GLOSSARY.md) · [Skill composition](skill-composition.md)

Suppose a review of GitHub PR 71 stops. After context compaction the only
remote points to Azure Repos, where PR 71 also exists. Reading that PR
and then reporting the mismatch would already be a mistake. If the checkout
still matches GitHub but the PR tip has moved, a fresh read is necessary.

**Share a contract for identifying the target and rechecking evidence.**
The smallest change supported by this study is to document the contract
and keep examples that any implementation can replay. The existing skills
still govern actual calls. The contract works in standalone Codex and
Claude Code sessions with or without Agent Kernel and leaves storage open.

## What travels with a task?

[Target context](../GLOSSARY.md) identifies the subject. Task state tells a
successor how far work got. Working memory explains why the previous agent
suspected a problem. For instance, “probably created” can guide a search.
Only a matching service receipt can establish the outcome of that write.

| Scope | Who supplies what | Reuse and expiry |
| --- | --- | --- |
| Project | Maintainers set repository instructions and supported workflows. Git configuration supplies candidate remotes. | Read locally at entry. A new checkout, changed policy or changed remote requires inspection again. An Azure project is separately part of the repository identity. |
| Task | The user supplies the goal, constraints and any named target. The coordinator binds verified identities and records progress, decisions and pending operations. | Can span sessions. Reconcile on changed intent or identity. Keep confirmed outcomes tied to the original target. |
| Session | The host exposes skills, provider tools and a checkout. The agent observes the installed profile, local branch, worktree, remotes and applicable CLI settings. | A snapshot. Refresh after interruption, compaction or relevant changes. Local availability cannot prove current service access. |
| Invocation | The caller supplies the current request and any delegation. The callee observes the exact operands, service replies and revisions. | For this operation. Check before relying on a result or acting, again after drift or a changed request. |

An agent can edit its notes. Keep evidence from the relevant check with
its inputs and revision, approvals from the user with the actual action
and scope, and operation attempts with their targets and receipts. None
can be reconstructed from a note or a phase label. A revision change
invalidates affected proof, not every earlier decision. Recheck approval
scope and expiry independently. Never move an approval to another target.

## Shared contract

1. **Identify locally.** In standalone Codex or Claude Code, recover the
   latest request and limits. Read the current checkout and wait for
   remotes before contacting a service. Match explicit identity, inherited
   scope and local evidence. A number, reviewer choice, installed profile
   or prior approval cannot decide the service. Ask if ambiguous. Stop
   on conflict or a missing provider. Do not try the other service.
   The task, PR and cleanup entries run
   [`resolve-task-target.mjs`](../skills/local/triage-common/scripts/resolve-task-target.mjs)
   for the local comparison (#639). The agent still interprets the request.
2. **Bind each role.** Use GitHub host and owner/repository or Azure
   DevOps Services organization, project and repository. Check Azure CLI
   defaults locally for conflicts. Require the selected guide in the
   installation. Record task kind and ID, worktree, branch, PR, base and
   head repositories, both refs and revisions as each becomes known.
   Resolve a push destination separately. Two remotes can refer to one
   repository yet require an explicit choice for a push.
3. **Check at use.** Carry the original request and scoped approvals.
   Apply the callee's own entry conditions. Read only within the resolved
   target. Check returned identities and current revisions. Hold on missing
   proof. Reconcile previous attempts before another write. Record what
   was tried even if it failed or the final answer correctly reports a stop.

### Who decides what?

| Owner | Responsibility |
| --- | --- |
| User and agent | The user sets intent and grants authority. The agent plans, identifies ambiguity, asks the user and judges the substance of a review. |
| Skill and provider guide | The workflow specifies prerequisites. The guide or helper obtains fresh service observations and verifies identities, revisions and receipts under that service's rules. |
| Caller, aided by a possible read-only Agent Kernel | Compare the assignment with the observed target, evidence scope, grants and prior attempts. Report which facts agree, which are missing or stale and why work can continue or must pause. |
| Host and operation tool | Enforce permissions and any supported revision conditions at the action itself. A suggested next step grants no permission and cannot prevent a race. |

For each handoff, pass the requested operation and known target from steps
1–2, the specific evidence each condition depends on and where to verify it.
Return the decision with its reason and references to those inputs. When
the helper is absent, the caller performs the same checks using the guides.
Two examples show why the same task and HEAD can yield different decisions.

- **Focused review.** A full review covered A to B. A delegated normal
  [follow-up](../skills/local/delivery-common/references/local-review.md#focused-follow-up)
  covers B to C. Compare the [verified report](../skills/local/delivery-common/references/report-handoff.md#review-comparison-evidence)
  with that assignment. Keep the first review for unchanged areas. A report
  citing A to C cannot prove the assigned B to C comparison. Hold and cite
  the expected and observed bases, even if a note says the review passed.
- **Lost create response.** Compare the recorded action and target with
  the current request and approval. On a match, check the published tip
  and have the provider [reconcile the intent](../skills/local/delivery-common/references/completion.md#reconcile-writes-before-proceeding).
  Recover a uniquely verified PR by ID. With no conclusive receipt, keep
  the attempt pending. An earlier empty lookup cannot justify a retry.

### Where the current procedures decide

- **Direct review.** An explicit [pr-review](../skills/local/pr-review/SKILL.md#resolve-one-pr)
  of 71 checks local identity first. [GitHub](../skills/local/github-common/references/pr-review.md)
  confirms the repository before PR reads. [Azure](../skills/local/azure-devops-common/references/pr-review.md)
  scopes the ID to a repository and checks [defaults](../skills/local/azure-devops-common/references/context.md#repository-resolution).
  A local verdict authorizes no post. Selecting Codex to review would not
  select GitHub as the repository service.
- **Delegated creation.** [Publication](../skills/local/pr-publish/SKILL.md#resolve-the-target)
  chooses a push remote under its [own rule](../skills/local/delivery-common/scripts/check-push-target.mjs).
  A named GitHub fork may supply `contributor/demo:topic/7` for
  `example/demo:release`. Azure publication requires the resolved repository.
  [pr-create](../skills/local/pr-create/SKILL.md#workflow) needs the actual
  request, approvals, both repositories and refs, full pushed SHA and prior
  lookup (PR number or confirmed absence) before a delegated service call.
  Check the published tip and look across bases. After confirming absence,
  recheck the tip, target and approval immediately before creating once.
  Verify the returned PR. A lost response requires reconciliation.
- **Resume.** [Delivery](../skills/local/task-delivery/SKILL.md#scope-and-authorization)
  binds the task again after interruption. [Recovery](../skills/local/delivery-common/references/completion.md#resume)
  includes compaction, compares progress with actual state and checks
  receipts. Preserve settled intent and still-valid evidence. A changed
  PR revision requires a fresh diff. Matching HEAD alone does not verify
  uncommitted inputs, current policy, feedback or a one-time exception.

## Replay

Run `node --test setup/test/task-context.test.mjs` from the root.
The [cases](../setup/test/task-context.test.mjs) use GitHub
`example/demo` and Azure `example/demo/export`. Each row applies to both
unless marked. The two middle columns are static readings of the paths
above against the same cases. The final column reports the
[fixture](../setup/test/fixtures/task-context.mjs)'s normalized service
attempts in order and its answer. A dash means zero attempts.

| Input | Current rules | Shared checklist | Check |
| --- | --- | --- | --- |
| Direct PR 71, one repository | Resolve one PR, read its diff | 1 selects, 3 verifies | read → diff / fresh |
| Two services, number only | Ask which PR | 1 has two candidates | — / ask |
| No remote | Cannot establish local identity | 1 lacks evidence | — / missing |
| Foreign request or changed remote after interruption | Reject foreign URL or stop on drift | 1 contradicts current or inherited scope | — / conflict |
| Provider absent | No substitute | 2 requires its guide | — / unavailable |
| Azure defaults name another project | Context guide stops | 2 rejects settings conflict | — / conflict |
| PR reply with wrong repository or mixed services | Reject returned identity | 3 rejects reply | read / conflict |
| No reply or missing head | Cannot verify revision | 3 lacks proof | read / missing |
| Resume, verified diff still matches | Recheck identity and revision | 3 permits retaining applicable proof | read / retain |
| Head or base commit changed | Read current diff again | 3 expires old proof | read → diff / replace |
| Focused report matches B to C | Check the assigned delta | 3 keeps that coverage | — / retain |
| Report uses A to C instead | Wrong comparison base | 3 rejects scope mismatch | — / conflict |
| Note claims review passed, report missing | No review proof | 3 requires evidence | — / missing |
| Delegated creation, prior absence, including GitHub fork | Recheck after ruling out duplicates | 2 separates repositories, 3 checks again at use | tip → lookup → tip → create / attempted |
| Missing prior lookup or target | Incomplete delegation | 3 requires entry evidence | — / incomplete |
| Mixed services, changed branch or conflicting push receipt | Reject inconsistent handoff | 2 detects role mismatch | — / conflict |
| Note alone, grant for other target or base ref | No matching delegation approval | 3 checks action scope | — / no grant |
| Published SHA changed | Publication no longer matches | 3 rejects stale input | tip / stale |
| Tip moves during lookup | Final revision check fails | 3 rejects drift before writing | tip → lookup → tip / stale |
| Latest lookup uncertain | Hold creation | 3 cannot establish absence | tip → lookup / reconcile |
| Prior create intent names another base ref | Stop on drift | 2 detects target mismatch | — / conflict |
| Response lost, receipt missing or for another base ref | Hold without repeating the write | 3 cannot prove the outcome | tip → receipt / reconcile |
| Response lost, one matching verified receipt | Preserve the existing PR | 3 recovers the outcome | tip → receipt / recovered |

The written rules do not prescribe these answer labels, exact API call
counts, or an optimization to skip a repeated diff. Retain means only
that the indicated diff or report remains applicable. The check uses normalized facts,
a verified saved diff if present, and in-memory responses. It assumes an
explicit request for the named operation, a fixed task and worktree, and
a fixed create target and approval scope per example. Only the remote tip
can change during lookup. The last read cannot guarantee an atomic write.
It models same-repository Azure calls and github.com forks. Fresh creation
stops at the attempt. Recovery starts from a separate recorded attempt.
The caller supplies a complete attempt history, so only a fresh create
omits the prior intent.
The fixture assumes the caller verified the report hash, task, reviewer
and round against the assignment. It assumes the provider guide verified
one receipt against prior IDs, actor and timing.
It tests the remaining scope comparisons. It does not parse Git URLs,
perform a push, verify real receipts or model all surrounding reads.

Score the ordered operations **and their targets** separately from the
answer. A wrong repository read counts as incorrect selection even if the
answer says stop. Insufficient input can produce a correct stop. A missing
trace is unknown. Negative controls also reject a stale revision, an added
write and a wrong reuse decision. Of the 66 specified cases, 15 fetch a diff,
retain proof, attempt creation or recover a result. The 51 expected stops include 18 with
missing inputs or inconclusive replies (including absent grants), two
ambiguous choices, two unavailable providers and 29 conflicts or stale
facts. The fixture made no wrong selections in these cases. Count each
case once, excluding the two scorer tests.

## What to test next

The checklist gathers rules spread across several skills. The fixture
makes stale comparisons and extra operations reproducible. Only the
fixture ran. Agreement with the two written readings cannot establish
which approach agents follow more reliably or cheaply.

- **#613** can reuse the review examples to check which revision a review
  covers when a new head arrives while waiting for feedback.
- **#615** can give a read-only prototype the same facts after interruption.
  Check that it cites the comparison or receipt behind its advice, flags
  missing proof even when notes claim success and leaves enforcement to
  the operation tool. The fixture only simulates calls.
- **#471** owns the adoption decision. On each host compare the baseline
  with lighter guidance, then add only the candidate checks to that guidance.
  Hold task snapshots, model settings, permissions and obligations fixed.
  Compare attempted operations, recovery, human intervention, token use and
  time, including maintenance and distribution costs in the decision.
  A policy violation rules out rollout. Prefer guidance alone if it delivers
  the same benefit. Host discovery, actual tool ordering, interrupted sessions
  and enforcement at a real write remain untested here.
