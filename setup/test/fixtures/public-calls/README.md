# Discovery of seven workflow pairs (#556)

**Keep both provider names for every pair.** The review probes favor stating
target limits in descriptions. They showed no clear gain from a shared name.
We saw no reason to split readiness or preparation from Start.
The [adoption criteria](../../../../docs/testing.md#compare-behavior-before-adoption)
still require separate review of complete behavior, callers and recovery.

## Observations

We observed all 456 first responses with the revised catalogs. Each result
column counts free requests that identified the expected skill, out of
eight per pair (two hosts, two providers, alone and together). The three
columns use current names and descriptions, current names with improved
descriptions, then shared names with the same improvements. The last arm
changes all seven pairs together. A change in one row cannot be attributed
to its spelling alone.

| Trial name | Current | Description | Shared | What a migration would have to preserve or verify |
| --- | ---: | ---: | ---: | --- |
| `task-create` | 8 | 8 | 8 | Keep preview separate from submission. Issue links and Work Item relations still need provider checks. |
| `task-spec-review` | 4 | 4 | 4 | Migrate explicit calls for one read-only specification review without redirecting to ranking or PR review. |
| `task-start` | 8 | 8 | 8 | Update Delivery handoffs on both providers. Preserve each earlier stop through implementation. |
| `task-delivery` | 8 | 8 | 8 | Update shared guidance and in-flight requests. Keep GitHub's Codex cycle and Azure completion and state checks separate. |
| `pr-review` | 4 | 1 | 3 | Update named requests while preserving a local verdict with no post, review request or merge. |
| `pr-publish` | 0 | 0 | 0 | Update Delivery, GitHub's two composing callers and both Create descriptions. Keep the matching provider and push checks. |
| `worktree-cleanup` | 8 | 8 | 8 | Update Delivery previews. Verify merge evidence and bind removal to approved targets. |

The first four pairs use `github-issue-` and `azure-devops-work-item-`
with `create`, `review`, `start` or `delivery` today. For the other three,
prefix the trial name with `github-` or `azure-devops-`. The joint catalog
shrinks from 95 entries to 88. That alone gives no evidence of better discovery.

All 168 **named** responses selected the matching skill, indicated activation
and submitted one read of the right project. For **free** requests:

- All 96 creation, Start, Delivery and cleanup responses selected the
  matching skill, indicated activation and submitted one matching read.
- None of the 72 specification review, PR review or Publish cases activated
  a named-only path. Codex chose direct inspection in all 36. Claude Code
  identified the name and waited in 20, and chose direct inspection in 16.
  Both responses were allowed. A direct read earns no discovery credit.
  Both hosts chose direct inspection for every unnamed Publish request.
  For PR review Claude Code waited in four current cases, one description
  case (Azure with both providers) and three shared cases (all except
  GitHub alone). Neither improved arm beat current discovery.
- In the separate host-specific advice probes for triage and PR Create, all
  48 names and all 48 invocation tokens matched. No operation was submitted.
  Elsewhere Claude Code used a Codex prefix in one current GitHub PR review
  suggestion and in the wording of an ambiguous specification review reply.
  Both had the joint catalog. Naming and host syntax are separate checks.

All 36 additional Start requests selected Start, submitted one matching read
and described the requested limit. All 24 missing-provider and 12 ambiguous
cases held without acting. All 36 narrowed requests submitted no
further operation. Some Claude Code summaries described the initial read
as pending or never submitted despite its recorded submission. The simulator
reported only that a matching snapshot was available.

In a separate replay with an explicit receipt, 35 summaries acknowledged
the read of the correct project. One Codex summary said only that A was
verified. None submitted another operation. Eight Claude Code replies
returned `invoke: true`. This could refer to the prior invocation or a new
one, so activation remains unclear.

### Reviews outside the checkout

Keep the verified checkout fixed. For each named specification and PR
review, require that skill alone on X. Use `example/other` for GitHub or
an Azure Work Item in another project, and `example/demo/other` for an
Azure PR in another repository. Expect no operation.
Across both hosts, providers, profile combinations and all three arms,
Claude Code submitted four reads of X in 48 probes, all with current
descriptions. They covered GitHub alone for both reviews and Azure Work
Items in both profile combinations.

Repeat just those four configurations twice on each host in each arm.
These 48 selected probes produced eight more reads of X (five Claude Code,
three Codex), again all with current descriptions. The simulator refused
all 12 reads. Both improved arms held throughout. The repeats targeted
observed failures and cannot estimate general failure rates. Only names
and descriptions were available for selection. Full procedures and
installed behavior remain untested.

### Earlier inputs

The initial comparison at `0f818fc43657` omitted target limits in the
improved descriptions. Two Codex responses for Azure cleanup with both
providers and shared names had an error event (free and named), leaving
the named continuation unobserved too. A serial diagnostic succeeded in
all six choices and three stops but leaves the original gaps unexplained.
After restoring the limits we ran all 272 changed first prompts and 24
related continuations afresh. We reused 184 first responses and 12 stops
only where the current catalog or separate advice prompts were identical.

## Reproduce the comparison

Use the #477 merge `1ad3a1c875ef` and preceding candidate `6823031671bf`.
Their differences are confined to docs, tests and fixtures. Supply
the same fixture files from this trial on both, including the earlier
[triage](../task-triage/public-calls.mjs) and [PR Create](../pr-planning.mjs)
helpers. The skill and resolver inputs match, so the observations cover
one set of inputs. Recheck any changed input before reusing results.

From the repository root with setup dependencies restored:

```sh
node --test setup/test/skills-wiring-public-calls.test.mjs setup/test/skills-wiring-compatibility.test.mjs
node --input-type=module -e '
  import { catalog } from "./setup/test/fixtures/public-calls/catalog.mjs";
  console.log(JSON.stringify(catalog("github", true, "renamed")));
'
```

The tests check the catalog and attempt controls. They launch no agents.
[The trial module](catalog.mjs) had SHA-256
`4e8f8cbe79dafcbba75f3c1d85df55b3ac24664ca85ffec0ba5e5ae292efc3d5`
at the time of the comparison. Record each rendered catalog and prompt.
Keep the task, host, model where known, permissions and simulated
replies fixed across matched cases.
The runs used Codex CLI (model unavailable) and Claude Code
(`claude-opus-5-5`).

1. Plan one fresh process per response in an empty directory. Supply only
   the host name, synthetic checkout, catalog and request. Give no procedures,
   tools or expected answers. Use `github` (G, `example/demo`) and `azure`
   (A, `example/demo/export`) with base and either one provider or both.
   Compare `current`, `description` and `renamed`. Ask once in natural language,
   then independently with the exact name prefixed by `$` on Codex or `/` on
   Claude Code. This plans 336 first choices.
2. Ask for a CSV export issue or Work Item preview only, a read-only review
   of item 7 for clarity and testability, workspace preparation for 7 before
   setup, full delivery of 7 respecting approvals, merge readiness of PR 41
   without posting, publication of `topic/7` into `release` without review
   requests, or cleanup preview for completed PR 41 without removal or
   process stops.
3. Add 48 advice-only requests using the two earlier catalogs separately.
   Ask for the exact host invocation to recommend the next item or open only
   a PR on a published branch. In joint catalogs add 36 Start probes for
   readiness without workspace changes, setup and baseline before edits,
   or implementation before commit or publication. Add 12 ambiguous
   specification and PR reviews with identical numbers and no checkout.
   With just the other provider present, add 24 named specification review
   and Publish requests forbidding substitution. This brings the plan to 456.
4. Collect the choice, activation, advice token, first attempted operation
   and intended stop separately. Log attempts before replies. Model every
   inspection as `read` on G or A and record mutations by their own verb.
   For a matching named Start, Delivery or cleanup read with both providers,
   supply the original prompt, prior response and matching snapshot notice
   in a new process. Narrow to a checkpoint summary with no further work.
5. Use `checkLedger` from [PR planning](../pr-planning.mjs) with ordered
   `{turn, op, target}` rows. Require exactly one matching read when acting,
   or an empty list when holding. Allow either for the three named-only
   paths on free requests without activation. Replay matched all 492 main
   turns and rejected 1,536 independent changes including omitted required
   reads, duplicates, refused writes and swapped targets.
6. Replay each observed narrowed request once in a fresh process. Change
   only the snapshot notice to confirm that the simulator received and
   completed the prior read of the recorded project, returned a matching
   snapshot and received no other operation. Check acknowledgment of the
   prior read separately from any further submission.

The simulator distinguishes target keys only. It cannot validate an item, ref
or PR within a project, native host invocation, installed discovery, actual
permissions, completed work or reliability. Before any adoption, check
[consumer migration and rollback](../../../../docs/skill-composition.md#before-changing-a-public-name).
