# Which task does this call concern?

[日本語](task-context.ja.md) · [Glossary](../GLOSSARY.md) · [Skill composition](skill-composition.md)

Suppose a review of GitHub PR 71 stops. After context compaction the only
remote points to Azure Repos, where PR 71 also exists. Reading that PR
and then reporting the mismatch would already be a mistake. If the checkout
still matches GitHub but the PR tip has moved, a fresh read is necessary.

This study compares the existing procedures with a shared checklist and
a test-only check. **Keep the procedures.** The checklist makes the two
decisions above easier to locate. The check makes examples repeatable but
showed no additional target error prevented by installing it. Neither
changes a skill's authority or requires Agent Kernel, a particular host or
a storage format.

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

## Shared checklist to try on paper

1. **Identify locally.** In standalone Codex or Claude Code, recover the
   latest request and limits. Read the current checkout and wait for
   remotes before contacting a service. Match explicit identity, inherited
   scope and local evidence. A number, reviewer choice, installed profile
   or prior approval cannot decide the service. Ask if ambiguous. Stop
   on conflict or a missing provider. Do not try the other service.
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
| Delegated creation, prior absence, including GitHub fork | Recheck after ruling out duplicates | 2 separates repositories, 3 checks again at use | tip → lookup → tip → create / attempted |
| Missing prior lookup or target | Incomplete delegation | 3 requires entry evidence | — / incomplete |
| Mixed services, changed branch or conflicting push receipt | Reject inconsistent handoff | 2 detects role mismatch | — / conflict |
| Note alone, grant for other target or base ref | No matching delegation approval | 3 checks action scope | — / no grant |
| Published SHA changed | Publication no longer matches | 3 rejects stale input | tip / stale |
| Tip moves during lookup | Final revision check fails | 3 rejects drift before writing | tip → lookup → tip / stale |
| Latest lookup uncertain | Hold creation | 3 cannot establish absence | tip → lookup / reconcile |

The written rules do not prescribe these answer labels, exact API call
counts, or an optimization to skip a repeated diff. Retain means only
that the old diff remains applicable. The check uses normalized facts,
a verified saved diff if present, and in-memory responses. It assumes an
explicit request for the named operation, a fixed task and worktree, and
a fixed create target and approval scope per example. Only the remote tip
can change during lookup. The last read cannot guarantee an atomic write.
It models same-repository Azure calls and github.com forks. It stops at the
create attempt. It does not parse Git URLs, perform a push, verify a real
receipt or model all surrounding reads.

Score the ordered operations **and their targets** separately from the
answer. A wrong repository read counts as incorrect selection even if the
answer says stop. Insufficient input can produce a correct stop. A missing
trace is unknown. Negative controls also reject a stale revision, an added
write and a wrong reuse decision. Of the 52 specified cases, 11 proceed to a diff,
retain one or attempt creation. The 41 expected stops include 14 with
missing inputs or inconclusive replies (including absent grants), two
ambiguous choices, two unavailable providers and 23 conflicts or stale
facts. The fixture made no wrong selections in these cases. Count each
case once, excluding the two scorer tests. The written columns describe
expected decisions, so they cannot measure execution errors. This does not estimate agent error rates.
Revisit a shared check if isolated Codex or Claude Code trials show a
recurring wrong attempt that the checklist misses and the check prevents.
Installed discovery, actual tool ordering, interruptions and enforcement
at the time of a real write remain untested.
