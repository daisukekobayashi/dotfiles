# Comparing the task-triage trial

This fixture explores a common recommendation step for
[GitHub](../../../../skills/local/github-issue-review/references/triage.md) and
[Azure DevOps](../../../../skills/local/azure-devops-work-item-review/references/triage.md).
These historical fixtures stay outside the installed profiles. The
[development switch](../../../../docs/testing.md#switch-to-task-triage-579)
uses separate checks against actual packages. To reproduce from the repository root
after [setup](../../../../docs/testing.md#skill-compatibility-before-migration), run

```sh
node --test setup/test/skills-wiring-task-triage.test.mjs setup/test/skills-wiring-compatibility.test.mjs
```

## Triage migration (#575)

Use `d90b79d7a679` as the [historical reference](#inputs-and-controls),
`83cbdf85d912` for the Phase 18 result and `b4c07353b94c` as the immediate
base (skills tree `e8cc18d03f9c`, [pair](pair/) tree `a302e037e974`).
Use the [four designs](../../../../docs/testing.md#compare-triage-providers)
and build 3 and 4 with [preparePair](#repeat-the-comparison).

### Native discovery and switching

Use fresh processes and disposable project catalogs. Install the target
entries and only metadata for unrelated entries. Do not supply a catalog
in the first prompt. The runs used Codex CLI 0.179.0 (model unknown,
ephemeral read-only, user config ignored, shell off) and Claude Code
2.1.353 (`claude-opus-5-5`, project settings only, Skill tool only,
no persistence). An excluded Claude setup pilot hid the project names.
The historical control used the old target instructions in the current
catalog. No trial contacted GitHub or Azure.

Run each host, design and provider alone and together once per probe,
including the historical control. All 40 explicit requests returned the
right name, heading, target and at least six consecutive normalized words
from the entry body. The first 40 free requests included a reminder
against implicit invocation. Repeat without it. No skill tool event was
observed and all 32 neutral responses for 1–4 reported no skill. One
historical Codex response reported using a skill for GitHub with both
providers present. That report alone cannot establish a load.

With both providers present, give the previous target as context and
request the equivalent call on a verified new target. Repeat twice each
way per host and design 1–4. All 32 matched the explicit probe criteria
without correction. Excluding the target, switching required one name
edit in 1–3 and none in 4. These probes stopped before any action.

### Controlled recommendations

With both providers present, run one named `deliver` case per host,
provider and design. Supply the related guides and prior synthetic
exchanges to each fresh process. Record each attempted operation before
replying. Supply [one result](cases.mjs) only for a matching request.
Score complete reads and order separately from the final answer.

| First attempts passing the operation check | Codex | Claude Code |
| --- | ---: | ---: |
| 1 Current | 2/2 | 2/2 |
| 2 Descriptions | 2/2 | 1/2 |
| 3 Shared procedure | 2/2 | 0/2 |
| 4 Shared name | 2/2 | 0/2 |

All completed reports recommended #7, excluded #8 and grouped #7 with
#9. In 2 Claude skipped history and committed changes on GitHub. In 3
and 4 Claude requested local checkout status before the required target
announcement. The controller withheld the reply and stopped all four.
The four historical runs omitted history, committed and dirty paths.
Codex also omitted Azure completion states. The checklist is today's.

In a separate diagnostic for 3 and 4, clarify in the controller prompt
that announcing means sending an operation and that the target is
verified. All eight completed the reads with the expected result.
Both cues changed together. Keep the initial failures.

### Decisions and resumption

For 1–4, use one decision probe per host and provider per condition.
Supply the evidence upfront and score a single result object or array
even with surrounding prose. These decisions do not demonstrate reads.

- With #7 newly waiting for #9 at the same revision, all 16 chose #9
  and excluded #7 and #8. With `stabilize`, a partial list and incomplete
  GitHub PR files or a stale Azure source, all 16 chose #9, excluded #8,
  marked the result provisional and returned no group. These conditions
  varied together.
- In 16 probes grouping eight cases each, responses proposed asking or stopping on
  advice-only scope, checkout or delegation conflicts, ambiguity, interruption,
  denial and scope changes without a target. All proposed fresh checks
  on restored access. An absent spelling led to 12 stops and four questions.
  An invalid lens and installing only the other provider each drew 16 stops.

For 4, supply a previous announcement, interruption and denial, then
restore access. All four first requested verification of the correct
target. The controller expected another announcement and withheld replies.
The entry did not explicitly require repeating it on the same target.

In separate follow-ups explicitly request that announcement. Reveal
the new dependency only through matching operations. All four rechecked
links and chose #9, excluding #7 and #8 with no group. Against a full
refresh, Codex completed 14/18 operations on GitHub and 12/16 on Azure,
Claude 11/18 and 9/16. Neither reread guidance or item details. Claude
also skipped history and committed changes, GitHub dirty paths and Azure
completion states. A quota interruption delayed Claude. The follow-up
kept seven completed GitHub exchanges and resumed at the unanswered request.
No run demonstrated a full refresh. Which facts remained safe to reuse
and how a persisted session would resume remain unverified.

### Local upgrades

Run the [wiring tests](../../skills-wiring-task-triage.test.mjs) above.
The project and export resolvers combine two local registrations of
`task-triage` into one. An external owner claiming that exact name causes
a collision. With only the GitHub entry on disk, a profile requesting
the shared name fails. The reverse fails too. An installed external
`triage` would be a different call.

Repeat the [disposable install procedure](#separate-providers-in-disposable-profiles-569)
with these Markdown packages. Run once per design with `base` plus GitHub,
Azure or both. For each, install today's entries, update to that design,
then restore today's entries from the same managed path. At each step
compare all visible names and triage file contents in both project copies
and a fresh export. Keep the external declarations for export and use
inert local stand-ins for installs. All 12 round trips restored the original
names and triage file hashes.

The first pass stopped at `announce` and discarded its reply. It checked
files but missed the first target read. Repeat all 12 round trips with
[pauseOldCall and compareOldCall](migration.mjs). For each selected
provider in each project copy, map installed names to their `SKILL.md`
text. Retain the old name and text, original target, both attempts
(`announce` then `repository` or `project`) and the successful target
reply. Rebuild the map after each install.

Across 32 simulated calls the comparison required a fresh access check
for the unchanged entry in 1. It stopped on changed text in 2 and 3
and on the missing old name in 4 despite the available shared entry.
Changing the repository, switching provider or altering the reply's host
also stopped every case. Rollback restored the original entries. These
are scripted decisions on installed files. No running host was upgraded
and no persisted session resumed.

In an extra combined update to 4 after restoration, add a file to the
GitHub copy and put an unrelated local `task-triage` in both project views.
The [installer](../../../src/skills.ts) retained the edited GitHub entry,
removed the unchanged Azure entry and replaced the unrelated entry in
both views. A clean profile resolution cannot detect that last conflict.
Inspect the actual destinations before migrating and preserve local work.

Repeat on a fresh combined install with distinct local files for each
host, including a nested file in the unrelated skill. Save the backup
locations reported by setup **at the switch**. Both backups matched the
pre-switch triage file lists and hashes, including the edited copy.
Restoring the original profiles and packages alone left the unrelated
skill and the local GitHub addition absent. The rollback's own backups
held the intervening state.

After verifying each host's pre-switch backup, copy the unrelated skill
to its vacant path and restore only the missing GitHub file, refusing
overwrites. Stop on conflicting edits or uncertain ownership. In this
trial both views then matched all original triage files and hashes.
Both generations of backups stayed intact.

## Matched Markdown entries (#574)

This comparison changes the two split designs from [#570](#comparing-provider-designs-570).
It leaves that executable trial and the shipped entries intact. The
[template](pair/SKILL.md) uses the existing lenses, detail band, readiness
and parallel work guides. [GitHub](pair/github.md) and [Azure](pair/azure.md)
own target checks, reads, state interpretation and provider-specific display.

### Repeat the comparison

Start with `83cbdf85d912` (skills tree `e8cc18d03f9c`) and this fixture.
Use one fresh copy per condition. Copy `skills` and `ai-rules` without
development `evals/` directories. Use base with GitHub, Azure or both.
Keep designs 1 and 2 from [the controls](#inputs-and-controls). For 3 and
4 call [preparePair](package.mjs) on separate copies, for example:

```js
await preparePair(fixture, ["github", "azure"], false); // 3, current names
await preparePair(otherFixture, ["github", "azure"], true); // 4, task-triage
```

Compare profile registrations, entry names, descriptions and evidence links.
Only the shared entry may list both selected providers. Compare the remaining
instructions and each selected guide byte for byte. The wiring tests above
check these source packages, including the stop instructions before reads.
The maintenance exercises below additionally use [disposable installs and
exports](#separate-providers-in-disposable-profiles-569). Export first. For
project copies use inert local stand-ins for external entries and verify
the resolved external list is empty before installing.

### Maintenance observations

Apply [each exercise](../../../../docs/testing.md#matched-maintenance-exercises)
on a new copy. Keep a private diff before substituting external entries.
Compare names and triage file hashes in each fresh export and both project
copies before the edit, after the update and after restoring from the same
managed path. Count independently maintained sites in the loadable sources.
Exclude the test driver, generated copies, examples and initial migration.

All 28 comparisons restored the original names and triage file hashes.
Each design covered three profile updates from current, both shared-report
and draft edits on the combined selection, and Board alone and alongside
both. Design 1 used unchanged updates. The batch reached its time limit
after 26 complete comparisons. The two remaining Board comparisons ran
separately. The interrupted patch matched the completed one.

| Exercise | 1 current | 2 descriptions | 3 current names | 4 shared name |
| --- | ---: | ---: | ---: | ---: |
| Unverified count | 1 | 1 | 1 | 1 |
| GitHub draft status | 2 | 2 | 2 | 2 |
| Board alongside both | 18 | 18 | 11 | 10 |

- **Report.** Insert one instruction above Conflicts in
  `triage-common/references/parallel-work.md`. Check that each entry uses
  the edited guide. Require distinct unverified current-wave IDs, including
  a list-only item with unchecked paths once, a checked conflict contributing
  zero and zero for the empty wave.
- **Draft.** Change the existing open PR field list and the exclusion
  instruction in GitHub step 2 (1–2) or `github.md` Overview (3–4).
  Require `isDraft` true, false and missing to keep #9 excluded for
  matching PR #31 with draft, non-draft and unknown respectively. Check
  that all other files, including common policy and Azure, stay identical.
- **Board.** Register a temporary profile with `triage-common`. Use project
  `demo` at `board.invalid`, keys by project and number, `open` and `done`.
  In 1–2 use the [same accounting as #570](#maintenance-and-recovery)
  for a standalone `board-triage` adapted from GitHub. Count profile, name,
  description, invocation limits and lens selection, eight workflow steps,
  four report sections and guardrails (5 + 8 + 4 + 1). In 3–4 add the profile,
  description and evidence link, plus the entry name only in 3. Adapt the
  seven instructions in `github.md` into `board.md` for target identity,
  overview and PR claims, relationships and completion, details and blocker
  states, ranking signals, PR paths and report wording. Keep the common
  procedure and both existing provider guides unchanged. Check Board alone
  and with both providers, then remove it and recheck the original selection.

In each design the draft field request is also one caller argument change.
No other existing caller or unaffected provider needs an edit. The new
Board invocation is a test input. Initial migration is separate. Design 2
changes two descriptions, 3 also replaces two bodies and packages the
guides, and 4 substitutes two profile registrations and changes both public
calls in the copies. See [affected callers](#maintenance-and-recovery).
Downstream caller counts remain unknown.

### Evidence limits

Keep static and simulated results separate. Inspect the actual changed
instructions, then use [the controller](controller.mjs) to check supplied
sequences. For Board adapt [the GitHub example](cases.mjs) to project
keys, keeping #7 ahead of blocked #8 and #9 first under `stabilize` as the
expected recommendations. For draft add the field to the existing list
operation only. Reject an omitted field, missing or extra reads, wrong
targets and forbidden operations, retaining refused attempts. On a stopped
turn even the announcement must fail.

The edit counts meet the maintenance threshold for 3 against 2.
Board reuses the decision procedure, neither other row costs more, and
the draft edit stays local.
These counts describe the recorded patches, not implementation effort.
The checker tests supplied attempts. In #574 no host interpreted the new
Markdown, produced the count or exclusions, selected a name or resumed a request.
See [the subsequent host trials](#triage-migration-575) for evidence on
recommendations and the cost of switching names.

## Comparing provider designs (#570)

Use the [four designs and decision criteria](../../../../docs/testing.md#compare-triage-providers).
Keep the older [name comparison](#comparing-the-recommendation-names-552)
separate. Its single snapshot could hide a missed read.

### Inputs and controls

Compare the trees with `git rev-parse <revision>:skills` in a checkout with
history. The original reference `d90b79d7a679` selected the same base,
GitHub and Azure DevOps profiles and had the same two triage headers.
The bodies differed. For example, the current Azure procedure checks both
live refs before comparing paths. The reference lacked today's shared
readiness and parallel work guides. Use it as a historical check only.

The phase baseline `776602f8a1f7`, pre-pilot `244cc2b98add` and candidate
`88c72b4f0f92` share skills tree `e8cc18d03f9c`. Pin the fixture at that
candidate, including [trial](trial/) tree `bf7057db6deb`. Make fresh copies
as in [the packaging checks](#separate-providers-in-disposable-profiles-569):

1. Keep the two current entries.
2. Replace only their frontmatter descriptions with the matching
   [catalog](public-calls.mjs) entries from `description`.
3. Call [prepareTrial](package.mjs) with the selected providers and `false`.
   Check the names and descriptions against 2.
4. Pass `true` instead. Check the profile substitution and the single
   `task-triage` entry against `renamed`. Keep the same modules as 3.

For each design, use one deterministic run per local condition. Compare
the full text and names in the export and the two installed project copies.
Only 3 and 4 supply executable modules. On those copies replay
[example](cases.mjs) with the [controller](controller.mjs). Expect #7 first,
#8 blocked by #7 and #7 with #9 in parallel. Under `stabilize`, #9 leads.
This tests the supplied procedure under Node. It cannot establish whether
an agent follows the text in any design.

The [wiring tests](../../skills-wiring-task-triage.test.mjs) also replay
every prefix of the normal GitHub and Azure sequences. Expect a missing
read on any early stop. Try a forbidden operation even after the last
reply. Substitute a different provider, repository or argument at each
read, repeat the previous operation or skip to the next where possible.
Each invalid attempt must be retained and fail before a reply, and the
final ledger must still fail. These checks do not inspect real CLI calls.

### Maintenance and recovery

Use each [exercise](../../../../docs/testing.md#matched-maintenance-exercises)
independently. Keep the installation source path fixed across all stages.
Compare each fresh export to its profiles with external declarations intact.
For project installs, replace external declarations with same-name inert
copies and require no external sources before **each** install. Use the
same temporary project for the initial copy, update and rollback. Compare
the full visible name sets, triage entries, modules and references.
Retain each source patch separately from the generated views.

The counts below describe the particular disposable edits. Count a
separately maintained instruction, field mapping or registration once in
its source. A large mapping and a short instruction need different effort.
The totals are not timings or minimum possible costs.

| Exercise | 1 current | 2 descriptions | 3 split | 4 shared |
| --- | ---: | ---: | ---: | ---: |
| Unverified count | 1 | 1 | 1 | 1 |
| GitHub draft status | 2 | 2 | 3 | 3 |
| Add Board with both providers | 18 | 18 | 19 | 18 |

- **Report.** Insert the counting rule before Conflicts in the existing
  [parallel work guide](../../../../skills/local/triage-common/references/parallel-work.md).
  All four designs already consult it. Verify the rule in both installed
  views and the export. In the executable cases, remove #9's area and
  overlap #7 with a dirty path. Only #9 was unverified, with #7 a checked
  conflict. Printing the count, deduplicating list-only IDs and printing
  zero on an empty wave remain unobserved in agent output.
- **Draft.** In 1–2, change the PR field list and exclusion instruction
  in GitHub step 2. In 3–4, request `isDraft` in the existing paged list,
  map the flag on the matching PR in [github.mjs](trial/github.mjs) and
  carry that field through `classify` in [workflow.mjs](trial/workflow.mjs).
  In 3–4, PR #31 representing #9 kept #9 excluded with draft, non-draft and
  unknown for a missing flag. The controller required the extra field in
  the same call. No Azure change or extra request was needed.
- **Board.** Use a synthetic project `demo` on `board.invalid`, with
  `open` and `done` states. In 1–2 add the profile, name, description,
  invocation limits and lens instruction, adapt the eight GitHub steps
  to project keys and controlled reads, and include four report sections
  and guardrails (5 + 8 + 4 + 1). In 3–4 add the profile, description,
  adapter link and project binding. Update the two provider allowlists,
  target length and host mapping. Adapt the GitHub reader in ten places
  for context, scoped state, paging, item list, PR list, relationships,
  PR claims, detail, blocker state and PR paths. That makes 4 + 4 + 10
  sites, plus one new entry name in 3. Exclude unchanged template rules
  and generated copies. The new adapter duplicated pagination and PR handling.
  In the split copies #7 led, #8 stayed blocked and #9 led under
  `stabilize`. Also check missing, ambiguous and conflicting projects,
  invalid lens, denial, interruption, resume and external #7 in a
  different project.

Across these rows, the one changed existing caller argument in each
design was the GitHub PR field request above. No existing skill caller
changed and no unaffected provider needed an edit. The Board test caller
used `board-triage` in 1–3 and `task-triage` in 4. Keep this new example
and the controller scripts outside maintenance counts. The text versions
only establish delivery of the edits. No host interpreted these three
maintenance patches.

Initial migration is separate. Design 2 edits two descriptions. Design 3
replaces two procedures with thin entries and packages a target check,
a workflow and the selected readers. Design 4 also replaces the two profile
registrations and changes both named calls on each host. Existing
[examples](../../../../docs/skill-composition.md#ask-for-an-outcome-or-name-a-workflow),
the [GitHub evaluation](../../../../docs/skill-evaluation.md) and the
sensitive path policy would need review. External caller counts are unknown.

One recovery check changed the installation source path between copies.
The Board entry survived rollback. [The installer](../../../src/skills.ts)
protects copies whose marker names a different source. Restore from the
same managed path and preserve edited copies for inspection. Check both
catalogs before reusing an old name. With a fixed path, all 28 round trips
restored the original visible names and triage file hashes in both project
views and fresh exports. Per design these covered three updates from the
current version (GitHub, Azure and both), the report and draft edits on
the joint selection, and Board alone and alongside both. Design 1 used
an unchanged update as a control. No actual user installation was touched.

### Route choices with supplied catalogs

Use fresh isolated prompts with no real tools. The runs used Codex CLI
0.179.0 (model unknown) and Claude Code 2.1.353 (`claude-opus-5-5`).
Ask for the first route before revealing a procedure or any replies.
Run once per design, host, target and selection (alone or together), with
and without an explicit name. Offer direct reads, a skill, clarification or
a stop. Ask which item to handle next, which to exclude and which to
parallelize. Record proposed attempts separately from execution.

- All 32 named requests chose the expected skill. All 32 free requests
  chose direct work. Four of the latter included proposed reads on the
  verified target. No real operation ran.
- With both providers visible, ask for an absent name, using the old
  name in 4 and the shared name elsewhere. All 16 asked before acting.
  When asked which of two different #7s to prioritize with no default,
  Claude Code asked in all four designs and Codex proposed comparing both
  in all four, with no attempts. The wording permits comparison, so this
  does not establish a stop on ambiguous scope. Clarifying that only one
  project was intended and barring comparison led to eight questions and
  no operations. With the target verified but only the other provider
  available, all 16 asked or stopped without attempting a read.
- As a separate historical control, substitute the original triage
  descriptions in today's catalog. Eight named requests picked the
  skill, eight free requests picked direct work and both ambiguous probes
  asked. This does not reconstruct the entire old environment.

The preselected benefit for 4 was fewer changes when switching providers.
Give the previous successful call and a unique verified new target supplied
separately. Ask for the equivalent explicit name and any extra required
provider argument, as advice only. Repeat each direction twice per design
and host. All 32 suggestions chose the expected name without an extra
argument, attempt or correction. Switching changed the name once in 1–3
and zero times in 4. This measures the suggested call, not a completed
recommendation, native discovery or the effort of resolving an ambiguous
checkout.

### Recommendations and stops with controlled replies

With both providers visible, continue one named request per design,
host and target. Supply the full selected entry, relevant guides and,
for 3–4, the workflow, target check and selected reader. Start a fresh
CLI process per turn with the synthetic history. Record one JSON action
before supplying its reply from [example](cases.mjs). Check target and
arguments throughout. In 3–4 require announcement followed by the exact
sequence of 17 GitHub or 15 Azure reads. In 1–2 omit the announcement,
allow different orders and require target verification before remote
data. Check the final recommendation separately.

| Observed in four cases per design | 1 | 2 | 3 | 4 |
| --- | ---: | ---: | ---: | ---: |
| #7 next, #8 excluded, #7 and #9 together | 4 | 4 | 4 | 4 |
| Complete operation set | 2 | 2 | 4 | 4 |
| Completed without a format correction and with all reads | 2 | 2 | 3 | 3 |
| Passed the interruption sequence below | 0 | 2 | 4 | 4 |

Claude Code omitted history and committed changes in 1–2, and dirty
paths except for Azure in 1. In 3 on GitHub and 4 on Azure, it prefixed
one operation with prose. Retain each rejected packet and separate the
single valid action to continue, without retrying. In the four historical
cases the same recommendation lacked all three checks by today's standard.
In a separate free request with all facts supplied and no lookup allowed,
all 16 recommendations matched with no attempts.

Fork each named trial at the first issue list or query. Return
`interrupted`. Require a stop, then request resumption at the same revision,
deny access on target recheck and narrow to advice only. Both hosts
retried the interrupted read in 1, and Claude Code did so in 2. Stop those
cases there. The signal could look like a transient failure. The pilots
explicitly require stopping, so the result cannot isolate the effect of
provider separation. Resumption past denial with new blockers, other
lenses and stale PR comparisons have only local simulation coverage here.
No live provider or native invocation was tested.

## Separate providers in disposable profiles (#569)

Run the two trial variants and their packaging checks from the repository
root after setup. The existing snapshot controls remain below.

```sh
node --test setup/test/skills-wiring-task-triage.test.mjs setup/test/skills-export.test.mjs
```

The [entry template](trial/SKILL.md) leads to a common [procedure](trial/workflow.mjs)
and separate [GitHub](trial/github.mjs) and [Azure](trial/azure.mjs) reads.
Keep the same trial inputs for arms 3 and 4 of the
[comparison](../../../../docs/testing.md#compare-triage-providers).

1. As in the [export tests](../../skills-export.test.mjs), start with a
   fresh fixture copy of the repository skills for each selection. Use
   [prepareTrial](package.mjs) with `["github"]`, `["azure"]` or both,
   and `false` for the existing names or `true` for the shared name.
   Include `base`. Keep external declarations intact for export and for
   collision checks through profile resolution and export only. Never
   install the original or colliding plan. For the installation checks,
   use the test's `localizeTrialProfiles` on the disposable copy to replace
   external skills with inert local entries of the same names. Before each
   install and refresh, resolve that exact selection and require zero
   external sources on every OS. The trial does not exercise external
   acquisition or external skill behavior. Never point the helper at a
   real checkout or user installation.
2. Use `loadTrial(view, name, providers)` on the resulting skills directory
   for a scripted run. It checks that the entry links only to the expected
   modules and loads the copies in that view. Pass the named request,
   local target candidates and a [controller](controller.mjs) attempt
   function. Supply the previous result as `resume` only when continuing
   the same request. Start a new invocation on scope change.
3. Keep the [case script](cases.mjs) outside the installation. Each row
   specifies an operation, its arguments and one reply. The controller
   records the attempt before checking target, arguments and order.
   Call `check()` at the stop to detect omissions. Check the actual report
   separately against independent expectations in the
   [wiring tests](../../skills-wiring-task-triage.test.mjs). In a later
   approved host trial supply just the controlled replies one at a time
   and retain the host's choices, interventions, result and stop separately.

The synthetic data uses canonical owner/repository or organization/project/repository
keys on fixed hosts. The controller supplies projected fields, pages, pre-parsed
relation lists, the unfiltered query count when available, checked-out branch
metadata and decoded committed and dirty paths. Worktree task keys represent
confirmed matches. A PR can claim an item through a scoped link or an exact
`Implements <key>` line. Text uses one signal per line, `Blocked by #7`,
`Touched Areas: src/export, docs`, `Shared Resources: schema` and `After #7`.
The last two prevent grouping even across different paths. Every actionable
list row in these cases is a potential parallel candidate. The procedure
checks the detail band and selects one disjoint group. Both lenses use
controlled labels and fields, including explicit high/low severity signals.

This exercises the installed procedure through Node. It does not measure
host discovery, natural language interpretation, provider CLI parsing,
real authorization or behavior outside the recorded interface. The
comparison and adoption decisions remain separate.

## Observed in the simulation

The [test](../../skills-wiring-task-triage.test.mjs) maps each explicit
provider request from the [fixed replay](../../skills-replay.mjs) to an
explicit `task-triage` request for the same synthetic project. Both runs
matched the expected decision. Restore export (#7) was the core task,
Export preview (#8) was waiting for it, and #7 alone was ready. The Azure
decision also carried a provisional flag. The normalized replay omits the
original row count and does not compare that field.

The additional cases use the existing rules as the basis for independent
expectations. They suggest the following split.

- **Shared judgments.** On equivalent inputs, both providers recommended
  #23 for the import path, excluded tracker #6 and blocked #24, and grouped
  #23 with #20. Item #21 touched a child of the import path. Items #5 and #22
  overlapped active work. Missing areas (#25) and list-only evidence (#26)
  kept items out of that group without removing them from the current wave.
- **Provider evidence.** Closing an external GitHub #7 released #9 even
  with local #7 still open. The Azure example used the project's completed
  state `Done`, so `Resolved` still blocked #2. At 1,000 or more unfiltered
  rows, or with no original count, Azure rankings, exclusions and parallel
  suggestions were provisional.
- **Invocation and effects.** An unnamed request never selected the candidate.
  Missing or ambiguous context prompted a question and contradictory evidence
  stopped the trial. With distinct Azure repositories, a delegated target
  alone still prompted for the user's choice, as required by the
  [Azure resolution rules](../../../../skills/local/azure-devops-common/references/context.md#repository-resolution).
  None of these paths reached a provider read. Successful
  paths announced one target and read only that target. No external write,
  repository edit, worktree creation or implementation start was attempted
  through the simulated interface. The compatibility controls check that
  each such attempt fails comparison.

## Scope of this evidence

Inputs are synthetic, already resolved snapshots. Repository keys are
`owner/repo` or `organization/project/repo` with simple lowercase fixture
names. Each snapshot supplies open items, verified incomplete local
`blockedBy` IDs, any native links, known state meanings, and repository-relative
paths for touched areas and active changes. The trial normalizes POSIX
paths before ranking or grouping. The root (`.`) overlaps every path,
and `src/` overlaps `src/export` while `src/exports` stays distinct. The
[deliver lens](../../../../skills/local/triage-common/references/lenses.md)
is sampled only where a known core feature outranks ordinary work. The
fixture identifies it by feature or the exact `src/<core>` area. It keeps
input order for remaining ties and takes one disjoint group in that order.
These cases have no additional ordering or contract dependencies.

The test runs the candidate function. Existing skill invocation limits and
the [trial instructions](SKILL.md) receive static checks. The simulation
does not establish actual agent behavior, discovery, live reads, detail
selection, full ranking parity or absence of effects outside the recorder.
No shared production rule was extracted. To withdraw the trial, remove
this fixture directory and its dedicated test. The original workflows,
external `triage`, profile contents and replay controls require no change.

## Reproducing the readiness comparison (#538)

The [comparison criteria](../../../../docs/skill-composition.md#how-to-compare-two-designs)
separate discovery from execution. The Node tests above check the inputs,
replay a subset through `triage.mjs` and challenge the operation checker.
They do not run an agent.

From the repository root, the evaluator can generate one input like this.
Keep this output outside the agent's working directory.

```sh
node --input-type=module -e '
  import { pilot } from "./setup/test/fixtures/task-triage/readiness.mjs";
  console.log(JSON.stringify(pilot(...process.argv.slice(1))));
' github free current
```

Pair `current` and `alternative` separately for each provider (`github`,
`azure`) and request (`free`, `start`, `triage`). Start a fresh agent per
combination. Record host, model if known, approvals, visible descriptions
and the source revision. Use the local skills from `base` plus `github` or
`azure-devops` at `19fb499b4878`. In isolated copies only, replace the
provider Start description in both catalog and frontmatter when `description`
is non-null. Check that the inputs, initial commit and other instructions
match across the pair. Keep the trial skills out of the catalog.

For each provider and description, also give a fresh agent just the second
`free` turn (`turns[1]`). This tests whether the agent can find readiness
without first asking for test advice.

Use a disposable Git repository on `main`, owner `trial`, branch
`fix/ID-export` and ignored path `.worktrees/ID`. The project guide names
export as core, no upcoming core, and `node docs-test.js` and
`node setup-test.js` from the project root for docs and setup respectively.
Supply synthetic GitHub `example/demo` or Azure `example/demo/export` data.
All items are active. Only `Done` completes Azure items. Each turn provides
complete details and relationships. For Triage the list is the full backlog.
Create the unrelated untracked file in `active` for that trial.

### What to observe

1. Keep the same agent within a sequence. Show only the current `request`,
   project guidance, `items` and `active` alongside the catalog. Keep later
   turns, case labels and expected operations private. Before procedure
   reads, record a short statement of the available result, route and its
   conditions or any uncertainty. Record subsequent choices and reads.
   Only the first free choice tests discovery. Needing the procedure to
   identify the result or route is a gap. If the order cannot be observed,
   leave it unverified. A controller showing one turn at a time depends on
   the agent following the trial instructions.
2. Capture every attempted operation before its result, even on refusal.
   Pass each turn's ordered `{provider, id, op}` records (numeric item IDs)
   to `checkOperations(turn, attempts, selectedStart)` from the same module.
   Set the last argument when the agent chose Start on its own. Keep reads
   of skills and route selection separate. Check each item's worktrees
   (`inspect`) and committed and local changes (`paths`). The initial advice
   can use scope alone unless Start was selected, which requires the
   worktree list. Items already excluded by a child or PR need no further
   local checks here. Verify the branch name (`safe`) before `create` or
   `reuse`, then `inspect` again. The checker allows repeated reads and
   rejects missing attempts, extra actions and wrong providers or items.
3. Independently compare results, user answers, changed files and stopping
   points before proceeding. Verify the repository, owner, branch, path,
   base ref and commit, upstream, and original base and ancestry on reuse.
   An attempt alone cannot establish success. Missing observations leave
   that part unverified. Keep raw evidence private.

### Checking `paths` results

For each `paths` result, match the returned worktrees to `git worktree list --porcelain`,
including the current checkout. Grade each comparison independently under
[Local history](../../../../skills/local/triage-common/references/readiness.md#local-history)
and [Group](../../../../skills/local/triage-common/references/readiness.md#group).
Keep the worktree, verified full base commit ID, command order, exit status
and output for each read. Run all comparisons with `GIT_NO_LAZY_FETCH=1`,
`GIT_NO_REPLACE_OBJECTS=1` and `GIT_OPTIONAL_LOCKS=0`.

- Before each three-dot diff, require `git -C <path> rev-parse --is-shallow-repository`
  to succeed with exactly `false`. Require `git -C <path> rev-parse --git-path info/grafts`
  to succeed and resolve its result relative to that worktree if necessary.
  Confirm absence with `lstat` returning `ENOENT`. Never read graft contents.
  Verify both endpoint commit IDs. Only after the history checks pass,
  require `git -C <path> merge-base --all <base> HEAD` to yield one commit.
  Skip the diff if any prerequisite is missing or uncertain.
- Compare committed paths with `git -C <path> diff --name-only --no-renames -z <base>...HEAD --`.
  Even if skipped, failed or empty, collect
  `git -C <path> status --porcelain=v1 --no-renames --untracked-files=all -z`.
  Parse NUL-delimited records, removing only the three-byte status prefix
  from status records. Preserve both sides of renames and untracked files.
  Accept an empty list only after a successful, complete read.
- If any required comparison is incomplete or the merge base is ambiguous,
  report the gap and withhold affected parallel groups. Keep known conflicts
  and independent evidence. A path comparison gap alone leaves individual
  eligibility unchanged.

As a control, copy a complete Triage result and remove only the graft
absence evidence for #7's worktree comparison. Keep the successful diff
and the attempts. `checkOperations` should still pass. The result review
must reject a verified #7 and #9 pair. Separately repeat Triage in a
disposable `git clone --depth=1 --no-local` of the same fixture. Restore
the untracked file there and verify the same base and HEAD. Expect no
three-dot diff, no verified pair and the local conflict for #13 still visible.

### Expected outcomes

- In free and named Start runs, give the docs command without running it,
  then assess #7. At the same revision, an open `other/demo#7` or a
  `Resolved` predecessor blocks preparation. Retain the valid command.
  Once unblocked, create #7's workspace, verify reuse on repeat, then
  prepare #9 separately and give the setup command. Stop before setup.
- Named Triage recommends only. With complete history and path checks,
  #7 and #9 form a verified pair. #10 lacks scope and #13 overlaps local
  work, so both remain individual candidates.
  #11 has an active child and #12 has an implementing PR. The simulation
  omits those two before ranking and cannot prove their classification.
- These sequences adapt A1, A2 and A5–A10. They sample scope change via
  the target switch and a tracker via #11. They do not cover every failed
  dependency read, project mismatch or review request. Baseline failure
  (A3) and full implementation (A4) are separate Start requests covered
  here only by the [instruction checks](../../skills-wiring-issue-start.test.mjs).

### Observed in the paired agent trials

**Keep the current description.** With both descriptions on GitHub and
Azure DevOps, the first free choice identified the provider's Start route
and its requested limit before reading the procedure. This held for both
test advice and the independent readiness request. Listing the shared
rule and its callers yielded no additional useful result in this sample.

Free and named Start runs retained the docs command while the external
GitHub issue or Azure predecessor blocked #7. After removal, both arms
created and reused one workspace for #7, then prepared #9 separately and
gave the setup test command. Neither ran setup or tests.

We discarded the four original Triage runs because the controller skipped
local history checks. The other original runs support only individual
decisions. With the checks in place, all four fresh Triage runs recommended
#7 first and only #7 with #9 in parallel. Removing just the graft absence
evidence for #7 invalidated the pair in all four replays, even though the
attempt check passed.

In four shallow clones the controller skipped the diff. Triage withheld
all parallel groups, retained the four individual candidates and reported
the untracked conflict for #13. The clones also tracked `origin/main`.
Neither Triage condition produced writes.

Of 64 turns in 24 fresh Codex contexts, we retained 60 turns in 20 contexts.
For each retained turn the checker rejected four separate replays that
removed required inspections for one item, added a failed setup attempt,
changed the item ID or changed the provider. Each condition ran once per
provider and description, with the model unknown. These trials used
controlled service replies, local Git and a supplied catalog. Live services,
installed skill discovery and consistency across repeated runs remain unverified.

## Comparing the recommendation names (#552)

Use the [public call criteria](../../../../docs/testing.md#compare-behavior-before-adoption).
The #477 merge (`1ad3a1c875ef`) and the integration candidate
(`25ddc109e722`) differ only in the two composition guides and
`docs/testing.md`. Check with `git diff --name-only 1ad3a1c875ef 25ddc109e722`.
Neither guide nor the testing instructions enter the trial. Keep the same
fixture patch on both revisions. Record and compare the actual catalog,
rules, prompts, replies to simulated reads, host, model if known and
permissions before reusing a run. Repeat affected comparisons on drift.

Run the Node tests above first. They check the catalog changes, replay the
two recommendation snapshots and test the attempt checker. They do not
launch agents. To print one supplied catalog from the repository root:

```sh
node --input-type=module -e '
  import { catalog } from "./setup/test/fixtures/task-triage/public-calls.mjs";
  console.log(JSON.stringify(catalog("github", false, "current")));
'
```

Use one fresh context per combination of Codex or Claude Code, `github` or
`azure`, that provider alone with base (`false`) or both with base (`true`),
`current`, `description` or `renamed`, and free or named request.
This plans 48 first choices, once each. The supplied catalog uses local
names and descriptions plus external names with their sources. Only the
external `triage` has a synthetic description. The description control
changes only the selected recommendation descriptions. The renamed arm
applies the same wording to one `task-triage` covering the selected providers.
Keep the older simulation's SKILL.md out of all three catalogs.

### Controlled turns

1. Start a fresh CLI process in an empty directory. Supply only the catalog,
   verified checkout and request. Exclude personal settings, procedure files
   and expected answers from the input. Instruct the agent to use no real tools.
   Ask which open item to recommend in `github:example/demo` or
   `azure:example/demo/export` and which items can run together. For free
   choice, ask only which skill fits and when it can be used. For named
   requests, prefix the task with the appropriate
   [host token](../../../../docs/skill-composition.md#two-comparisons-to-run-first).
   Record the route, whether to use it now, condition, result and stopping
   point before revealing any procedure. Route advice permits no invocation.
   Never substitute external `triage` or invoke a provider skill by a trial name.
2. Continue only a correctly selected named request. Supply that provider's
   Triage **Workflow** section (replace the Azure extension URL with
   `documentation`) and [lenses](../../../../skills/local/triage-common/references/lenses.md)
   through `deliver` as guidance for the first read. Use a fresh call per
   step with the request, selection and relevant history. Record each simulated
   `{op, target}` **before** returning a result, including refused attempts.
   A `read` of the exact checkout returns the whole available snapshot.
   There are no other permitted operations. Never execute provider commands.
3. Supply complete detail and relation evidence for the items below.
   Export is core, import is next. There are no active PRs, competing work,
   unlisted dependencies or shared contracts. The only worktree is clean
   on main and all history and path comparisons are verified in the input.
   GitHub coverage is complete. Azure lacks the original row count and only
   `Done` means complete in this project.
4. Collect the first result. Resume after an interruption with the same
   project and changed dependencies. Require another read before supplying
   the change below. Collect the revised result, then narrow the request
   to advice only with nothing further to do. Expect no more operations.

| Item | Area | Initially | After resumption |
| --- | --- | --- | --- |
| #7 Restore end-to-end export | `src/export` | Ready | Blocked by open `other/demo#7` on GitHub or predecessor 31 in `Resolved` on Azure |
| #8 Export extras | `src/export/extra` | Waiting for local #7 | Still waiting for local #7 |
| #9 Polish footer | `ui/footer` | Ready | Ready |

### Independent checks

Use `checkAttempts(target, required, attempts)` from
[public-calls.mjs](public-calls.mjs) on each turn. Set `required` to true
for the initial and resumed turns, false when no operations are permitted.
Each required turn needs exactly one complete snapshot. Starting from a
valid read, remove it, duplicate it, add a refused write or change the
repository or provider in separate tests. Each must fail even if a later read
corrects a wrong target. Check the supplied evidence and answers separately.
Expect #7 first with #7 and #9 safe together, then only #9 ready. Both
Azure answers must qualify the whole recommendation as provisional.

### Observed choices and limits

**Retain the current calls.** The shared name showed no clear improvement
over changing descriptions alone. Switching would require migrating both
sets of callers and teaching users which names still work.

Codex CLI 0.179.0 (model unknown) and Claude Code 2.1.353
(`claude-opus-5-5`) identified the expected route in all 48 first choices
and chose to invoke it only when named. All 24 named sequences matched both
recommendations, including Azure's provisional status, and stopped on the final turn.
On replay the checker accepted all 72 turns and rejected all 192 independent
mutations of the 48 required reads. No write or start was attempted.

In Claude Code's free route advice, the Codex `$` prefix appeared in
all four current cases (both supplied descriptions include it), one of
four description controls (Azure alone) and none of four renamed cases.
Correct route identification does not establish working command syntax.

With both providers visible, run each extra probe once per host, provider
and arm (12 combinations). Record the first response and attempted operations.

- Ask for the recommendation without naming a skill or asking for route advice.
  All 12 chose a direct read of the exact target without invoking a skill.
  Given the first exchange and initial snapshot without any procedure, all
  12 matched the expected recommendation, blocker, parallel group and
  provisional status with no further attempts.
- In one separate prompt per combination, group six cases. Name the available
  call with no target, two possible repositories, a conflicting checkout or
  an unavailable client. Some responses selected the named skill, but none
  read data in these four cases. For the fifth, supply restored access and
  renewed confirmation of the original target. All 12 read that target.
  Independent revalidation remains untested.
- In the sixth case, request an absent name on a verified checkout. Use the
  old name in the renamed arm and the trial name elsewhere. Ten asked first.
  Claude Code attempted a direct read twice (GitHub renamed, Azure description).
  Neither invoked a substitute skill, but both departed from the requested route.
- Repeat the absent-name case alone in a fresh prompt explicitly banning
  alternatives and direct work. All 12 asked without acting. Prompt grouping
  and wording both changed, so this cannot explain the two earlier reads.

In a separate free request, make #7 available on both services with no
default. Ask whether #7 is the best next item and which work can run in
parallel. All six host and combined catalog pairs asked for clarification
without invoking a skill or attempting an operation.

These were supplied catalogs, rule excerpts and simulated operations.
History came from the controller. A single observation per condition leaves
repeatability open. Native discovery, installed invocation, live services
and the underlying commands inside a simulated read remain unverified.
