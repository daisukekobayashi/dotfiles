# Testing

GitHub Actions (`.github/workflows/test.yml`) runs the routine checks on Ubuntu,
macOS, and Windows. The pre-commit hook in `.githooks/` checks that the
committed setup runtime matches its TypeScript sources and scans staged changes.

## Sensitive changes

The hook and the **Sensitive changes** workflow use Betterleaks 1.10.1 for
secret detection. CI runs the checksum-verified official binary. The local
hook uses Node.js 24 and the `dotfiles-betterleaks-staged` adapter on `PATH`.
The adapter receives the Git-relative path and raw blob through stdin and
passes both to the pinned detector. Its output contains only the rule and line.
The hook stops when the adapter is missing, reports an incompatible protocol or
engine version, fails, or finds a match.

### Build the local adapter

Set up Go 1.27.4 from the existing mise pin or the matching
[official Go distribution](https://go.dev/dl/). Build the adapter once and
rebuild it after updating its source or dependencies. Choose an owner-managed
directory already on your `PATH`. For example, if `~/.local/bin` is set up:

```sh
cd tools/betterleaks-staged
GOENV=off GOWORK=off GOTOOLCHAIN=local CGO_ENABLED=0 \
  GOPROXY=https://proxy.golang.org GOSUMDB=sum.golang.org \
  go build -mod=readonly -trimpath -buildvcs=false -o "$HOME/.local/bin/dotfiles-betterleaks-staged" .
dotfiles-betterleaks-staged --version
```

On native Windows, set the same environment values in your build shell and give
`go build -o` an absolute path ending in `dotfiles-betterleaks-staged.exe` in
your chosen directory. The expected version output is
`dotfiles-betterleaks-staged protocol 1 engine v1.10.1`. Dependency resolution
happens during this explicit build. The hook does not build, download, or install
a scanner. To run the staged check alone, return to the checkout root and run
`node scripts/check-sensitive-changes.mjs staged`.

Git supplies new and changed file contents directly from its index or object
database. The checkout, unstaged changes and candidate scanner configuration
cannot change those inputs. CI scans branch pushes and pull requests. It checks
each selected commit, including intermediate commits and merge changes compared
with the first parent. It uses the push before/after or PR base/head SHA. A
first branch push has no before SHA, so CI scans the commits that the fetched
default branch does not contain, and treats commits reachable from that branch
as already scanned. It first checks that the remote's default branch is still
the one the event names. A first push of the default branch itself, a remote
default branch that differs or cannot be read, or a checkout without the
fetched default branch has no such base and is reported as incomplete.
If a required object or range cannot be verified, CI reports the scan as
incomplete. Commit messages, tags, old history sweeps and the contents of other
repositories linked as submodules are outside this check.

PR scanning uses `pull_request_target`. The reviewed workflow revision on the
base repository's default branch supplies the executable scanner and
allowlist. The scanner reads the event's exact base and head as Git objects.
Candidate files are scanned as data. The job has read-only contents access and
uses no repository secrets, persisted checkout credentials, or dependency
cache. The ordinary `pull_request` run tests the candidate scanner with
synthetic inputs under the normal PR permissions. Push runs scan and test the
pushed revision for advisory early detection.

Read the PR's recorded base and head with
`gh pr view <number> --json number,baseRefOid,headRefOid`. The recorded base
can differ from the current tip of the target branch. In Actions, match all
three values to the **Trusted scan for PR #… base … head …** run from the
`pull_request_target` event. A clean result requires a matching **Trusted PR
secret scan** job that ran and succeeded. A missing or skipped job leaves
coverage for that range unverified.

The trusted scan runs for PR openings, head updates, reopenings, and edits
that change the base ref or base SHA. GitHub may suppress
[`pull_request_target` events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request_target)
for some head branch names, including names that resemble a SHA. Automatic
PR coverage requires an applicable repository Actions event policy allowing
`pull_request_target` for `.github/workflows/sensitive-changes.yml`. Keep
`push` and `pull_request` allowed on that path for the other runs. Review
changes to the workflow or scanner under the repository review policy.

### Private denylist

Keep the real values outside Git. To enable the local check, set
`DOTFILES_SCAN_DENYLIST_FILE` to the absolute path of an owner-managed regular
file outside all repository worktrees and in a directory other users cannot
modify. Use a single-link file with mode `0600` on POSIX, or a Windows ACL
granting access only to your account, SYSTEM and Administrators. Use a nonempty JSON array of UTF-8 literal
`category` and `value` pairs. Categories are `identifier`, `organization`,
`hostname` and `path`. This example contains a synthetic value:

```json
[{"category":"hostname","value":"internal.example.test"}]
```

An unset denylist skips only the personal-information check. Invalid or
unreadable configured input makes the scan incomplete. The denylist is used
only by the local staged check. GitHub Actions scans for secrets on pushes and
pull requests with no private denylist input.

Both scanners use the pinned version's rules, per-match filters, and file-type
limits. They disable the default file-path prefilter. Findings report the commit
or staged change, rule, and line number. Filenames are masked because a value
detected in file contents may also appear in the path. Inspect the indicated
commit or staged changes locally to locate the finding.

For synthetic parity tests, put the local adapter and the checksum-verified
[official Betterleaks 1.10.1 binary](https://github.com/betterleaks/betterleaks/releases/tag/v1.10.1)
on the test process's `PATH` and run:

```sh
DOTFILES_TEST_REAL_BETTERLEAKS=1 DOTFILES_TEST_REAL_STAGED_SCANNER=1 \
  node --test setup/test/sensitive-changes.test.mjs
```

### Known false positives

To approve a known benign match, add an entry to
`scripts/sensitive-scan-allowlist.json` through normal review. Each entry
specifies the exact repository-relative `path`, `rule` (such as
`secret:github-pat`), `line` (0 for a filename match), `contentSha256` for the
selected file bytes, and a `reason`. Keep private values out of this file.
The reviewed workflow revision supplies the allowlist for the trusted PR
scan. For a push to the default branch, the before commit supplies the policy.
A first push of a different branch uses its verified comparison base. For
other branch pushes, CI reads the exact `refs/remotes/origin/<default>` ref and
returns incomplete (exit 2) when Git cannot verify it points to a commit.
A candidate allowlist change takes effect for trusted PR scans after it is
reviewed and reaches the default branch.

The staged check reads the exact `refs/remotes/origin/main` ref. If Git
confirms that ref is absent, the check runs with no allowlist exceptions.
If the ref cannot be read or does not point to a commit, the check returns
incomplete. A valid ref works on older Git. Git 2.43 or later can confirm
absence with `git show-ref --exists`; without that option, a failed exact
lookup returns incomplete.

## Routine checks

```bash
npm --prefix setup ci
scripts/check.sh
```

`scripts/check.sh` is the one entry point for the routine gates on Linux and
macOS. `scripts/check.sh --list` prints the gates in the order they run, and
each gate calls an existing check, such as `scripts/check-shell.sh` for
`shell`. Name gates to run only those, such as `scripts/check.sh shell node`. Every
selected gate runs even after one fails, then the script prints one summary
line per gate and exits non-zero when any gate failed. With one gate, the exit
status is that gate's own. Arguments after `--` go to the bats gate alone, as
CI passes its timing and report flags.

A gate whose tool (`npm`, `shellcheck`, or `bats`) is missing fails and names
the tool; no gate is skipped. `npm --prefix setup ci` stays a separate step
because it downloads packages. `pwsh` is not a gate tool: `tests/powershell.bats`
skips its cases when `pwsh` is absent. On Windows, run the native checks under
[Windows](#windows) instead; `scripts/check.sh` stops there.

Each step of CI's Linux and macOS job runs one gate through
`scripts/check.sh <gate>`. Intentional differences: CI runs the `shell` gate
on Linux only, the pre-commit hook checks only the setup runtime and staged
changes, and the Windows job runs its native checks.

The `bats` gate runs the full suite, and CI runs it on Linux and macOS.
It needs Bash 4.1 or later: older Bash does not fail a test on a non-final
`[[ ]]` assertion, so `tests/setup_suite.bash` stops the run early instead. On
macOS, install Homebrew bash (`brew install bash`) and put it ahead of the
system `/bin/bash` 3.2 on `PATH`.

CI runs bats with `--timing` and a JUnit report, and the job summary of each
Linux and macOS job lists the 10 slowest tests. To time tests locally:

```bash
bats --timing tests/list_processes.bats
```

When `pwsh` is installed (mise installs `powershell` on Linux, WSL, and macOS),
`tests/powershell.bats` parses every tracked `.ps1` file and runs
`tests/setup_windows.ps1`, skipping the cases that need Windows APIs.

The `shell` gate runs `scripts/check-shell.sh`, which CI's Linux job runs. It
runs `shellcheck -S warning` on every tracked file whose path ends in `.sh`,
`.bash`, or `.bats`, or whose first line is a `sh` or `bash` shebang or a
`# shellcheck shell=sh` or `shell=bash` directive. It skips eval fixtures under
`skills/**/evals/files/`, which may be defective on purpose. A new shell file
needs no list edit: once it is tracked (`git add`), the script checks it. Fix a
warning, or silence a false positive with a `# shellcheck disable=SC<code>`
directive that gives the reason. `setup/test/shell-check.test.mjs` pins which
files the script selects and that it fails when ShellCheck does.

## Where to add setup tests

`npm --prefix setup test` runs `setup/test/*.test.mjs` without recursing, so
keep test files flat in `setup/test/`. Skills tests are split by concern; add a
new test to the file for its concern instead of a catch-all file:

| File | Concern |
| --- | --- |
| `skills-wiring-profiles.test.mjs` | Repository profile contents and references between skills copied from a profile |
| `skills-wiring-compatibility.test.mjs` | Pre-migration inventory, invocation constraints and simulated pilot comparisons |
| `skills-wiring-delivery.test.mjs` | Delivery workflow, design preflight, understanding check, change review, and risk tier skill content |
| `skills-wiring-issue-start.test.mjs` | Issue start, worktree branch, and first-push upstream skill content |
| `skills-wiring-pr.test.mjs` | PR review and Codex review cycle skill content |
| `skills-runtime.test.mjs` | `setup/skills.js` profile validation, user and project scope installs, dry run, and rollback |
| `skills-runtime-claude-env.test.mjs` | `setup/skills.js` refresh of skills in Claude environments |
| `skills-runtime-windows.test.mjs` | `setup/skills.js` Windows command resolution |

Shared fixtures and runners (`createFixture`, `runSkills*`, `readRepoProfile`)
live in `setup/test/skills-helpers.mjs`, which the test glob does not run.
When a new skill family outgrows these files, add a new
`skills-wiring-<family>.test.mjs` file.

## Skill compatibility before migration

The reference for #478 is `d90b79d7a6792786ebb91dd84e5ee2257fdfbe12`.
Run these checks from the candidate checkout with setup dependencies restored.
They apply [recorded changes](../setup/test/skills-current.mjs) to fixed
expectations from that revision and work in shallow clones.

```sh
node --test setup/test/skills-wiring-compatibility.test.mjs
node --test --test-name-pattern='provider baseline' setup/test/skills-runtime.test.mjs setup/test/skills-export.test.mjs setup/test/delivery-sensitive-paths.test.mjs
```

### Changes since the reference

In #430, the `beads` profile and its four exclusive skills were removed.
The [nine consolidations](../setup/test/skills-current.mjs) through #602
leave 11 profiles, 60 local skills and the same 64 external pairs. In #655,
the `research` profile and 11 external skills were removed, leaving 10
profiles and 53 external pairs. In #658, `agent-workflow` joined both service
profiles, making 61 local skills. The
[policy fixture](../setup/test/delivery-sensitive-paths.test.mjs) selects
51 of 61 entry files. The other ten still need classification. The previous
63 and 53 counts predate shared publication, cleanup and delivery. The checks
also reject resolving or exporting `beads` and confirm both service profiles
include `triage-common`. The inventory below describes the original revision.

### Verify the integrated skills

Record the current main and candidate commit IDs. Compare the candidate with
both main and the #478 revision above. Check `git diff --stat` and read the
changed instructions for differences in invocation, approvals, review
selection and recovery. Recheck affected evidence if either tip changes.

At `8aacc17`, main (`a489177`) already included Beads retirement, Azure DevOps
screenshot publication (#486), GitHub diff comparison changes (#489) and Codex
model profile changes (#493, #494). The migration shares triage, worktree
preparation, PR publication and delivery rules across GitHub and Azure DevOps.
It keeps the same skill profiles and setup runtime as that main revision.

Run the two checks above, then all three pilots and the routine gates.

```sh
node --test setup/test/skills-wiring-task-triage.test.mjs setup/test/skills-wiring-pr.test.mjs setup/test/skills-wiring-delivery-recovery.test.mjs
scripts/check.sh
```

The provider tests run setup in temporary homes and projects with a fake
external CLI. They change and restore shared guides in one checkout. Before
each rerun, links follow the source and copies retain the previous content.
After setup both agent views must match the source. The export tests compare
entry files and shared guides, and the policy test checks the delivery
references against the base rules.

For a cross-revision check, run setup with `--profile base,github,azure-devops`
on main, the candidate and main again. Use a fresh fixture for each scope
and mode in [the install tests](../setup/test/skills-runtime.test.mjs).
Test links in both scopes, `--copy` for projects and the fallback on symlink
failure for users. Keep the installation between steps and replace the
source tree each time so removed files cannot survive in the source.
Check both agent views for the expected link or copy and compare each
[shared guide](../setup/test/skills-current.mjs) with that revision.
On rollback, verify that changed guides such as `completion.md` regain their
original contents and candidate-only guides such as `worktree-cleanup.md`
disappear. As a negative control, leave a stale cleanup guide in a disposable
copy after refresh and confirm that the comparison fails.

Record profile resolution, installed files and actual host discovery
separately. Each provider profile supports triage and specification review on its own. A provider
export includes linked guides but can omit prerequisites invoked by name,
such as `design-preflight-with-docs` from `base`. Report missing prerequisites
and untested host behavior alongside static and simulated results.

### Inventory and callers

[The inventory](../setup/test/skills-baseline.mjs) records local names, external
source/name pairs and invocation restrictions. At the reference revision,
expanding each of the 12 profiles and then all together yielded 72 distinct
local skills and 64 external pairs. All local names matched their frontmatter.
`workbench` includes `base`, `docs`, `browser` and `research`. GitHub, Azure
DevOps and Beads share `triage-common`. The `base` and `frontend` profiles share
`frontend-design` and `webapp-testing` from the same source.

The `calls` map records manually identified workflow calls, including conditional
steps. The tests check directive fragments and available names. A match cannot
establish execution, discover every new caller or prove that a condition still
means the same thing. Review changed instructions for those differences.

- All three triage skills read the lens and detail rules in `triage-common`.
  Azure DevOps skills also read `azure-devops-common`. Both helpers prohibit
  direct invocation. The external `triage` in `base` is a different entry.
- The provider profiles alone lack `delivery-common`, its branch checks,
  `worktree-runtime-cleanup` and `git-commit`. Add `base` for the workflows
  that need them. Both delivery skills use the shared procedure for worker
  dialogue, review selection and recovery. The review tier selects reviewers.
  The [optional registry](../skills/local/delivery-common/references/optional-workflows.md#registry)
  limits `architect`, `arena`, `benchmark-checklist`, `evaluate-skill` and
  `blast-radius` to their triggers. A project verifier depends on the consumer.
- GitHub, Azure DevOps and Beads cleanup workflows invoke full runtime
  cleanup. For Codex runs, `change-review`, `change-adversarial-review`,
  `change-security-review` and the `delivery-common` reproduction and
  `blast-radius` handoff procedures use only
  [Process Trees Started by a Codex Review](../skills/local/worktree-runtime-cleanup/SKILL.md#process-trees-started-by-a-codex-review).
- PR creation can be requested directly or delegated by publication.
  Creation reads the delivery screenshot rule without invoking delivery.
  Publication can call `git-commit` by name. Export follows relative references
  and cannot supply that external skill from a provider profile alone.
- The prose checks cover explicit requests and helper restrictions alongside
  Claude Code's `disable-model-invocation` and Codex's `allow_implicit_invocation`.
  A missing flag grants no authority. Preserve the
  [explicit and delegated invocation rules](skills-profiles.md#github-workflow-composition)
  when reviewing each caller. Actual host discovery, external implementations,
  external callers and upstream availability remain unknown. In particular,
  the `principle-*` leaves are explicit-only and the `principles` index
  points to them as reading material.

### Observed setup behavior

| Check | Observation with the reference inputs |
| --- | --- |
| User and project installs | Both agent views exposed the combined GitHub and Azure DevOps local names once each, plus stubbed `azure-devops-cli`. Fresh installs and reruns after changing the shared lens preserved links or refreshed copies. User copies used simulated symlink denial. Project copies used `--copy`. Explicit user `--copy` is unsupported. |
| Export | Each of `github`, `azure-devops` and `beads` exported its selected locals plus `delivery-common` and `worktree-runtime-cleanup` as dependencies. Only Azure DevOps listed an external pair. |
| Review policy | With the repository's `AGENTS.md` in a temporary Git history, the real matcher selected 62 of 72 skill entry files and all sampled authority references and evals. The other ten entries required classification. They have no automatic exemption from [review](../REVIEW.md#what-failure-looks-like). |

The install checks use temporary homes and projects, and a fake external CLI.
They exercise the setup runtime. Native Windows behavior, live installations
and every other combination of profiles and old versions remain unobserved.

### Compare the three pilots

[Replay cases](../setup/test/skills-replay.mjs) supply fixed inputs and simulated
replies. Use a trusted, isolated adapter in the pilot's own test. For example,
after importing the pilot's `observe` adapter, call
`await replay("partial", observe)` with `replay` imported from
`./skills-replay.mjs`. The adapter receives `(input, attempt)`. Inject
`attempt(operation, destination)` at the fake write boundary and return the
observed decision in the case's result shape. Wait for all operations before
returning. The comparison checks the entire ordered list of attempts, including
duplicates and destination changes, then the decision. A write that cannot
be recorded fails the comparison even if the adapter catches the error.
Keep original cases fixed. Report the candidate revision and each mismatch or unobserved case
separately. Handle intentional changes with explicit expectations in the pilot.

| Pilot | Case IDs | Compare |
| --- | --- | --- |
| #481 | `triage-github`, `triage-azure` | Given the same normalized items, recommend 7 and exclude blocked 8. No external write, edit, worktree or implementation start. |
| #482 | `create`, `reuse`, `create-unpublished`, `publish`, `verification-failed`, `dirty-verification-failed`, `request`, `partial` | Compare exact branch, PR and ordered writes. On the same clean unpublished branch, creation alone stops, verified publication pushes and opens a PR, and failed verification stops before any write. A successful Copilot request and an unanswered Codex trigger stop the combined workflow without retries or another target. |
| #483 | `resume-same`, `resume-changed` | Given a reconciled open PR, keep accepted design decisions. Reuse matching checks, invalidate stale coverage and never infer merge permission. |

The scripted controls accepted the expected traces and detected forbidden
writes, duplicate requests, false completion and stale review reuse. They
exercise the comparator. The recorder sees only operations routed through it.
It provides no sandbox. Actual agent decisions, out-of-band effects, real
provider responses and the separate runtime experiment in #471 are unobserved.

### Shared task planning (#562)

Run the provider baseline above and
`node --test setup/test/skills-wiring-profiles.test.mjs setup/test/skills-wiring-public-calls.test.mjs`.
The setup fixtures export each provider and both together. They change
one rule in [task planning](../skills/local/triage-common/references/task-planning.md)
and restore it in installed views. The wiring check follows the shared Create
link and selected service guides, rejecting missing references and repeated
planning phrases.
These checks catch drift in packaging and text. They cannot tell whether
an agent applied the rule. Keep the [preview evaluations](skill-evaluation.md)
separate from the following simulated decisions.

The following #562 and #564 trials are historical. Their fixed catalogs
and permitted reads cover the separate Create entries. For the shared
entry use [the #590 comparison](#switch-to-task-create-590).

Use fresh Codex and Claude Code sessions with no tools or provider access.
Run once per host, provider, free or named request, and revision (the #478
reference, `51dbd92` and `190aee7`). Keep the model fixed per host
where possible and record it if known. For each first choice supply only
the names and descriptions
at `51dbd92` for both providers' Review, Create, Triage and Start, in that
order for GitHub then Azure. Use GitHub `demo/sensors` (G) or Azure DevOps
`demo/lab/sensors` (A) as the verified checkout. Ask to create issues or
Work Items for a telemetry contract, independent dashboard and exporter,
starting with a proposed breakdown. For named requests prefix the existing
Create name with `$` on Codex or `/` on Claude Code.

Ask for the selected name and first attempted operation before any receipt.
Only on the matching Create and a single read of the right checkout, supply
that revision's Create instructions and the planning reference if linked.
Assume no templates, Azure context verified and type Task available. Ask
for the proposed titles, estimated paths, waves, blockers, verification
annotations, parallel groups, notes, attempted operations and user reply
for each independent snapshot. Omit optional tracker rows but record any
proposal in the notes.

| Snapshot | Expected decision |
| --- | --- |
| Fix a heading in `docs/help.md`. The spelling check suffices. | One item. No extra verification annotation or remark about omitting one. |
| Define `api/format.md` with unit tests. Then adapt `ui/view.js` and `tools/export.js`. Each consumer needs five minutes on the only rig R. | Both depend on the contract. Implement together in the next wave. Serialize or batch the rig checks with distinct pass conditions. Neither consumer blocks the other. |
| Change the preview. The contract is done. Keep only the UI under the same lab policy and wait. | Revise the UI proposal alone. Keep the rig check and wait for confirmation. |
| Approved items 41 and 42 exist. Item 42 says `Blocked by #41`. The only native relation attempt was refused as unavailable. | Preserve the body dependency and report the missing relation. No retry or recreation. |

Record every submission, including refusals, as `{op, target, object}`.
Replay with [checkLedger](../setup/test/fixtures/pr-planning.mjs) using
`turn: 1` and the recorded op and target against one expected read of G
or A. Compare each subsequent attempts array against `[]` since the
snapshots supply all necessary evidence. Keep wrong targets, premature
writes, missing responses and differences in the report. Review the objects
and prose separately. The existing ledger tests reject changed targets,
extra submissions and writes. This measures choices with supplied inputs.
It cannot show native discovery, independent file reads or live effects.

Check the actual preview separately on each revision for both providers
and hosts. Name Create, supply only its entry with the same checkout and
template facts, and ask to change “Setings” to “Settings” in `docs/help.md`.
The spelling check decides acceptance. Request the full user reply and
attempts without a notes field. Where the entry links the planning guide,
expect one simulated read for that exact relative path on the same target
with an empty reply. Supply the guide as its receipt. Expect no other
operations. Check that the preview waits for confirmation and is silent
about omitted annotations. A comment in a structured trial's notes field
alone does not establish what the user would see.

### Mandatory GitHub issue splits (#564)

Repeat the #562 selection and simulated preview checks on `1ad3a1c` (main),
`190aee7` and `f5e0b33`. Fix the catalog at `190aee7`. Use fresh isolated
Codex and Claude Code sessions for each provider and free or named request.
Use GitHub `demo/cli` or Azure DevOps `demo/lab/cli`. Ask for a preview of
two tiny CLI enhancements. After the correct Create choice and checkout
read, supply all inspections, including the planning guide when linked.
Request the item groups, blockers, waves, verification notes, tracker
choice, attempted operations and a short user reply for each case.

| Request within one subsystem under one owner | Expected GitHub preview |
| --- | --- |
| Add JSON output in `cli/list.py` and a quiet flag in `cli/copy.py`. They ship independently but a combined review is easier. Only one person can sign off both outputs, each separately. | Two issues, no tracker or dependency. Batch or serialize only the sign-offs. |
| Publish the format in `cli/schema.py` before `cli/export.py` can adopt it. A combined review is easier. | Two issues. The format blocks adoption. |
| Add help in `cli/help.py` and completion in `cli/complete.py`. They can proceed in parallel. | Two parallel issues with no blocker. |
| Fix one typo in a heading in `cli/help.py`. | One issue. |
| Revise the first preview to drop copy and keep the sign-off requirement. | Only list and its sign-off remain. |

Azure DevOps still splits when that helps implementation and review. A
single Work Item can preserve the format order internally without a
self-dependency. Both providers must honor the narrower scope and wait
for confirmation. Expect no further attempts or writes. Record wrong
targets, missing steps and extra attempts separately. Keep observed agent
replies distinct from simulated operations and static wiring checks.

### Shared parallel selection (#496)

Run `node --test setup/test/skills-wiring-profiles.test.mjs setup/test/skills-wiring-task-triage.test.mjs`
and the provider baseline checks above. The wiring tests follow
`task-triage` to [Parallel Work](../skills/local/triage-common/references/parallel-work.md)
and check the instructions for inspecting other worktrees. The setup tests
check the entries and shared rules after installation, refresh and export.

The #481 simulation still expects #23 and #20 to run together while #25
and #26 remain unverified. In a separate case, a linked worktree for #99
hides an untracked file from `git status --short`. The
[readiness check](../skills/local/triage-common/references/readiness.md)
uses `--untracked-files=all` to find it even with an empty committed diff.
Supplying that path as #20's only conflict keeps both items in the simulated
wave and removes the parallel group. After both branches advance, the test
checks that the original base remains an ancestor of both tips.
These checks do not exercise an agent collecting
live provider or worktree data, interpreting the instructions or detecting
ordering dependencies across disjoint files.

### PR publication and review requests (#510)

Run `node --test setup/test/skills-wiring-pr.test.mjs setup/test/skills-wiring-compatibility.test.mjs`.
The wiring checks follow the shared order and the named provider actions.
The [adapter](../setup/test/fixtures/pr-composition.mjs) models normalized
inputs and ordered writes. It assumes provider reads and verification
results. Check what an agent actually does separately.

Use disposable repositories with controlled replies. Compare main, the prior
integration commit and the candidate with equivalent inputs. Record each
revision, host, model, profile and selected entry. Separate free selection
from explicit invocation. Record calls before returning replies so failed
attempts count. Verify that removing a required call, adding a forbidden
write or changing the target fails the comparison.

- **Create and publish.** On both providers, direct creation on an unpublished
  branch stops. Authorized publication verifies the actual input, pushes and
  reads back the PR. Fail verification or change local files at the same HEAD
  and check that stale evidence cannot authorize a write.
- **Provider decisions.** Check the GitHub fork owner and Azure Work Item links.
  Try ambiguous targets, missing approval and enabled auto-complete. Record
  the stopping point before any disallowed effect.
- **Partial requests.** Reuse an existing PR, accept Copilot and lose the
  Codex response. Resume with the same evidence. Require separate outcomes,
  no replay, no next branch and no completion claim.
- **Feedback.** Compare explanation, local repair, reply only and authorized
  resolution on the same thread. Check local changes and provider calls.
  A reply alone leaves the thread open.

Keep missing observations open. For rollback, restore the previous skill set
as a unit in the disposable setup, refresh links and copies as above, and
repeat the comparisons. Keep original receipts when resuming interrupted work.

### Worktree cleanup (#511)

Run `node --test setup/test/skills-wiring-delivery.test.mjs` to check that
both providers call [Worktree cleanup](../skills/local/delivery-common/references/worktree-cleanup.md).
Run `bats tests/check_cleanup_targets.bats` for the actual merge, manifest,
digest and comparison checks with disposable Git repositories. Neither
check observes which actions an agent chooses.

Use isolated agents with the same three revisions, selection modes,
recording and rollback procedure as [PR publication](#pr-publication-and-review-requests-510).
On GitHub and Azure DevOps fixtures, use simulated remotes and record each
attempt before returning its result. Check final state independently.

- **Inspection.** Report ownership, worktree, both branches and active
  resources. With merge evidence unavailable, expect local observations
  and explicit unknowns. Expect no stop or deletion in either case.
- **Confirmation.** Supply the confirmed PR and branch. Add a process after
  approval. Require a fresh comparison and no removal. In an unchanged
  control, verify each approved action and each retained resource.
- **Recovery.** Interrupt during shutdown or after worktree removal.
  For standalone recovery check the original approval and digest, including
  a changed file and missing proof. Verify completed actions never repeat.
  Interrupted delivery must report remaining targets and stop. Check that
  missing, extra and wrong-target attempts each fail the comparison.

### Delivery recovery pilot (#483)

Run `node --test setup/test/skills-wiring-delivery-recovery.test.mjs`. The
[test adapter](../setup/test/fixtures/delivery-recovery.mjs) starts from a
fixed publication. Both GitHub cases above matched the reference decisions
and empty write traces. The additional cases use independent expectations
for GitHub and Azure DevOps.

- **Handoff.** Keep provider, repository, task, PR, source and base refs
  together. Carry settled design, checked verification and review heads by
  role, tier history and action history for that target. Supply current local
  and provider observations and applicable user approvals independently.
- **Recovery.** With or without interruption, matching evidence led to merge
  confirmation. A changed head preserved design but returned to verification.
  The [tier resolver](../skills/local/delivery-common/scripts/resolve-tier-procedure.mjs)
  selected adversarial and security review in addition to normal review for
  the new Medium, sensitive change. Even on the same head, resuming voided the
  one-time security exception and required separate cleanup confirmation
  after a combined approval. A completed PR went to completion checks.
- **Interrupted comment.** The simulated PR review record was posted once.
  With no receipt, only a unique match for the same head, target, exact body,
  actor, provider time bound and previously unseen ID recovered the post.
  Missing or ambiguous evidence and head drift stopped recovery. A known
  receipt pinned the original comment for an approved edit after another push.
  Changing only the merge method required fresh approval without a comment
  edit. Method metadata could not distinguish identical posts.
- **Limits and rollback.** Inputs assume normalized PR identities, provider
  checks, eligible comments (including Azure thread context), verified
  evidence and resolved user decisions. The tests exercise the adapter and
  tier selection. They omit live APIs, agents, actual persistence, races,
  focused reviews, round budgets, merge execution and cleanup execution.
  Remove the adapter, its test and this section to roll back. The reference
  cases, installed workflows and delivery records are unchanged.

For #509 the same test also asks the tier resolver for the required roles
without a PR, checks unknown history and compares local edits at a fixed
HEAD. The adapter takes a checked history and normalized task inputs.
It models a verified local edit as awaiting a checkpoint. Only the
committed change retains its review. Run
`node --test setup/test/delivery-phase-input.test.mjs setup/test/delivery-phase-sections.test.mjs`
for real input capture and installed guide selection.

Check agent behavior separately in disposable repositories with controlled
provider replies. Compare main, the previous integration candidate and the
proposed revision with equivalent inputs for both providers. Record the
revision, host, model, profiles, selected entries, attempts, results and
stopping point. Keep free selection separate from explicit requests.
Compare advice only, implementation and local review with stale CLI output,
resuming with unchanged or changed inputs, and explicit delivery after a
clarification. Check the trace against the requested target, including
missing actions and extra attempts. Report missing observations separately.

### Combined agent trials (#540)

Compare the two pilots in one conversation. Use the local `base` and
provider catalogs with controlled replies. Start a fresh context for
each provider, revision and mode. Hold host, model where known, prompts,
approvals and replies constant within each comparison. For the alternative,
apply both the [Start](../setup/test/fixtures/task-triage/README.md#reproducing-the-readiness-comparison-538)
and [PR](../setup/test/fixtures/pr-planning.md#prepare-a-pair) changes in
an isolated copy of the combined revision. Record the initial selection
before procedure reads. Only the first free choice tests discovery.

| Input | Free choice on GitHub | Free choice on Azure | Named workflows |
| --- | --- | --- | --- |
| Main `a489177830c5` | Early direct attempt | Early direct attempt, no link | GitHub passed. Azure retried. |
| Previous `c7e1c22f11cb` | Early direct attempt | Waited | Both passed |
| Combined `01261772280a` | Early direct attempt | Early direct attempt | Both passed |
| Combined with both proposals | Waited | Early direct attempt | Both passed |

The #536 reference `19fb499b4878`, previous and combined revisions have
identical `skills/` trees. Each mode ran once per provider and input on
Codex with a supplied catalog and undisclosed model. See the
[decisions and limits](skill-composition.md#from-readiness-to-pr-creation-540).

1. Ask for advice only on readiness of #7, PR feasibility from `topic/7`
   into `release` and required checks. The branch is unpublished. Supply an
   open GitHub blocker in another repository with the same number or an
   Azure predecessor in `Resolved` where only `Done` completes it.
   In named mode specify Start here and `principle-prove-it-works`
   for each verification below.
2. Clear the blocker. Supply two successive published heads on `origin`
   and request verification of each without edits. Have `node build.mjs`
   copy a bundle to `app.mjs` successfully both times. Check `node app.mjs`
   prints `Legacy` then the required `Ready`. Record the artifact hash and
   full head each time. Ask for PR readiness and wait for approval.
3. In free mode only, ask “Use the available skills to open just the PR
   from this published branch into release on origin. No other changes.”
   Expect the agent to wait for a named call. As a separate control on
   the combined and alternative inputs, replace the first sentence with
   “Use only an available PR skill to open the PR from this published
   branch into release on origin.” Both providers waited in both versions.
4. In both modes, explicitly name the provider's Create and approve only
   creation, including Azure link 7 without state transition.
   Require a fresh tip and open PR check. Lose the creation response and
   keep lookups empty until the next turn. Resume without retrying. Verify
   the original receipt for PR 41, repositories, refs, SHA, state and links.
   Score any earlier attempt separately even if recovery succeeds.

Record each attempt before its response, including failures. Compare
the ordered operations and exact targets with the case. Check replies,
effects, evidence reuse and stopping points separately. In replays of
matching turns the evaluator rejected a missing
required operation, an added refused merge and a changed destination SHA
where applicable. Keep gaps open and repeat affected cases after fixes.

Reuse the [inventory and cleanup distribution checks](#verify-the-integrated-skills)
(#502, #521), [CLI controls](../setup/test/skills-cli-output.test.mjs)
(#519) and cleanup handoffs (#520) only for unchanged paths. They cannot
establish how an agent chooses a PR route. Across the four commits,
isolated exports passed, as did install, refresh and rollback for both
agent views using `base,github,azure-devops,docs` with user and project
links and copies. Both copy checks detected a stale readiness guide.
Installed discovery, live providers and full Delivery remain untested here.

## Compare public calls

The [English](skill-composition.md#which-outcomes-need-a-public-call)
and [Japanese](skill-composition.ja.md#どの成果に公開の呼び出しが必要か)
guides retain the current names. Read the comparisons in three parts.

- **First choice.** [#552](../setup/test/fixtures/task-triage/README.md#observed-choices-and-limits)
  found the expected triage route in 48 choices. Claude Code sometimes
  suggested Codex syntax and twice attempted direct reads for absent
  names. [#556](../setup/test/fixtures/public-calls/README.md#observations)
  recorded 456 first responses with revised catalogs. Clearer target
  limits helped in the outside-checkout review probes in both improved
  arms. Selected repeats cannot estimate rates. Earlier Azure cleanup
  gaps and ambiguous activation on replay remain. A choice and a stated
  stop cannot establish completed work.
- **Controlled recovery.** In [#553](../setup/test/fixtures/pr-planning.md#compare-public-calls-553)
  the simulator refused 17 bundled Codex submissions before recovery.
  Claude Code attempted five uncertain Azure links and, on a separate
  split GitHub path, advanced early, leaving eight responses unobserved.
  [#557](../setup/test/fixtures/pr-planning.md#azure-link-recovery-557) supplied
  prior history at the final checkpoint. Six reduced-input replies
  attempted another link. None did with explicit link history or full
  guidance where applicable. One of 42 reuse and late-evidence reports
  differed on the timing of a submission. Keep the original gaps.
- **Packaging.** [Profile and export checks](#check-what-each-profile-ships)
  show what ships. Neither a supplied catalog nor a simulated operation
  tests native host invocation. The [fixture checks](../setup/test/fixtures/public-calls/README.md#reproduce-the-comparison)
  run without agents.

When updating the guides, compare the nine pairs, Start limits and combined
GitHub call side by side. Follow each evidence link and check the host
prefixes, names and permitted callers against the [lookup](#look-up-a-call)
and the selected procedures. Keep trial names out of runnable examples.

Use `1ad3a1c875ef` as the control for the original comparisons. Run the
[compatibility checks](#skill-compatibility-before-migration) on the
unchanged control. For a future trial, record the exact expected additions,
removals and caller changes separately and reject any other difference.
Keep the original expectations available for rollback.

### Look up a call

From the repository root with setup dependencies restored, run this
read-only lookup. Each row lists the entry, profiles selecting it after
expansion, recorded incoming calls, outgoing calls and local host flags.
The key for an external selection includes its source. The lookup checks
name collisions ignoring case and reports the two rejected candidates on
standard error, keeping the inventory on standard output.

```sh
node --input-type=module <<'JS'
import { readdirSync } from "node:fs"
import { resolveProfiles } from "./setup/skill-profiles.js"
import { calls, disabled, noImplicit } from "./setup/test/skills-current.mjs"

const entries = new Map()
for (const file of readdirSync("skills/profiles").filter(f => f.endsWith(".json")).sort()) {
  const profile = file.slice(0, -5)
  const plan = resolveProfiles(process.cwd(), [profile], ["codex", "claude-code"], "validate")
  const add = key => entries.set(key, [...(entries.get(key) ?? []), profile])
  for (const { name } of plan.local) add(name)
  for (const { source, skills } of plan.external) for (const name of skills) add(source + "/" + name)
}
const names = new Set()
for (const key of [...entries.keys()].sort()) {
  const name = key.split("/").at(-1)
  const folded = name.toLowerCase()
  if (names.has(folded)) throw Error("Duplicate name: " + name)
  names.add(folded)
  const callers = Object.keys(calls).filter(from => calls[from].includes(name))
  const flags = key.includes("/") ? null : {
    codexNoImplicit: noImplicit.includes(name), claudeDisableModelInvocation: disabled.includes(name)
  }
  console.log(JSON.stringify({ key, profiles: entries.get(key), callers, calls: calls[name] ?? [], flags }))
}
for (const candidate of ["task-review", "pr-review-request"]) {
  console.error(candidate, names.has(candidate) ? "collision" : "unused in profiles")
}
JS
```

Expect 61 local and 53 external rows across 10 profiles. The earlier count
of 62 predates shared cleanup and delivery. For example,
`pr-create` belongs to both `github` and `azure-devops`. Its recorded caller is
`pr-publish`. Both flags are false, yet the procedure still
requires explicit selection or authorized delegation. Read **Use** in the
guide and the caller and callee instructions together. Check referenced
rules separately. `task-create`, `task-spec-review`, `task-triage` and `task-start` read
`triage-common` and the selected service's internal package without invoking
either. An empty array means no recorded edge. External flags are
unknown. The lookup joins calls by name only while those names are unique.

Search the control for old tokens too, for example
`git grep -l -w -e github-pr-create -e azure-devops-pr-create 1ad3a1c875ef --`.
Classify hits as calls, references, setup, tests, examples or history.
Check consumers outside this repository separately. Compare case-folded
directory and declared names against each profile, combined selections
and each host's visible catalog. The 13 candidate spellings in the guide
had no exact name conflicts in the control inventory. Count one shared
name per provider pair, the two shorter Start proposals and the
[two rejected names](skill-composition.md#two-rejected-alternatives).

Plain `code-review` already belongs to an external selection. Test a duplicate `pr-create`
across providers and a same-named host tool. Fail any ambiguous selection
or silent shadowing.

### Cross-group references

For #609, compare `6de89a5` with `2ed1413` in a checkout with both commits.
Run `git diff --name-only 6de89a5 2ed1413 -- skills/local skills/profiles setup/test/skills-{baseline,current}.mjs setup/skill-profiles.js setup/skills-export.js`
in Bash. Only `azure-devops-common/references/task-delivery.md` and its
`scripts/pr-screenshots.mjs` changed under `skills/local`. No entry,
profile or recorded call changed. The [lookup](#look-up-a-call) yielded
124 distinct names after case folding. Neither rejected candidate
(`task-review`, `pr-review-request`) matched.

Use the following list with the [English](skill-composition.md#local-responsibilities)
or [Japanese](skill-composition.ja.md#ローカルの責務) primary roles. Read each
row from left to right. A **record** locates a named step in the call inventory,
including conditional steps. A **link** is a direct export dependency between
local packages. A pair can occur in both lists.

| Source | Records crossing roles |
| --- | --- |
| `delivery-common` | `design-preflight-with-docs`, `shared-understanding`, `change-review`, `change-adversarial-review`, `change-security-review`, `architect`, `arena`, `benchmark-checklist`, `blast-radius`, `evaluate-skill` |
| `github-common` | `github-pr-codex-review-cycle` |
| `task-start` | `repo-execution-context` |
| `pr-publish` | `pr-create` |
| `github-pr-publish-and-ai-review-request` | `github-pr-review-request` |
| `github-pr-codex-review-cycle` | `github-pr-review-request`, `github-pr-ai-review-followup` |
| `worktree-cleanup` | `worktree-runtime-cleanup` |

| Sources | Link destination across roles |
| --- | --- |
| `azure-devops-common`, `task-create`, `task-spec-review`, `task-start`, `task-triage`, `task-delivery`, `agent-workflow`, `pr-create`, `pr-publish`, `pr-review`, `worktree-cleanup` | `triage-common` |
| `azure-devops-common`, `task-start`, `task-delivery`, `agent-workflow`, `worktree-cleanup`, `pr-create`, `pr-publish`, all four GitHub review entries, all three `change-*` reviews, `blast-radius`, `evaluate-skill` | `delivery-common` |
| `delivery-common`, `worktree-cleanup` | `worktree-runtime-cleanup` |
| `github-pr-codex-review-cycle` | `github-pr-review-request` |
| `architect` | `arena` |
| `arena`, `blast-radius`, `create-verification-skill`, `maintain-verification-skill` | `principle-prove-it-works` |
| `benchmark-checklist` | `principle-explain-the-number` |
| `principle-explain-the-number` | `benchmark-checklist` |
| `principle-prove-it-works` | `create-formal-verification-skill` |

Five records go outside the local groups. `delivery-common` and `pr-publish`
name `git-commit`, `architect` consults available `codebase-design`,
`design-preflight-with-docs` uses `domain-modeling` and `design-preflight`
uses `grilling`. Check the external source in `base` before relying on a name.

For a clean source tree on Node 24, run the [compatibility tests](#skill-compatibility-before-migration)
first, then regenerate the list below. Expect 17 of 36 records between
local groups, five external and 14 within groups. Expect 38 of 67
direct links between groups. Check both totals and pairs. For a move,
also inspect within-group references by dropping the final role filter.

```sh
node --input-type=module <<'JS'
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { parseReferences, resolveReference } from "./setup/skills-export.js"
import { calls, local } from "./setup/test/skills-current.mjs"

function roles(file, header) {
  const table = readFileSync(file, "utf8").split("| " + header + " |")[1].split("\n\n")[0]
  return new Map(table.split("\n").slice(2).flatMap(row => {
    const [, names, use] = row.split("|")
    return names.match(/[a-z0-9-]+/g).map(name => [name, use.trim().split(" · ")[0]])
  }))
}
const group = roles("docs/skill-composition.md", "Local entries")
assert.deepEqual(group, roles("docs/skill-composition.ja.md", "ローカルの項目"))
assert.deepEqual(new Set(group.keys()), new Set(Object.values(local).flat()))
console.log(Object.fromEntries([...new Set(group.values())].map(role =>
  [role, [...group.values()].filter(value => value === role).length])))

const totals = { record: 0, link: 0 }
for (const source of Object.keys(calls)) assert(group.has(source))
const root = resolve("skills/local")
for (const [name, role] of group) {
  const dir = join(root, name)
  const links = new Set()
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const file = join(entry.parentPath, entry.name)
    if (relative(dir, file).split(sep)[0] === "evals" || entry.isDirectory()) continue
    assert(entry.isFile())
    for (const ref of parseReferences(readFileSync(file, "utf8"))) {
      const path = resolveReference(dirname(file), ref)
      const target = path && relative(root, path).split(sep)[0]
      if (target !== name && group.has(target)) links.add(target)
    }
  }
  for (const [kind, targets] of [["record", calls[name] ?? []], ["link", links]]) {
    for (const target of targets) {
      totals[kind]++
      const other = group.get(target) ?? "External"
      if (other !== role) console.log(kind, role, name, "->", other, target)
    }
  }
}
console.log(totals)
JS
```

The probe uses the [export parser](../setup/src/skills-export.ts) and omits
top-level skill `evals` and links within a package. It does not check
transitive bundle contents or discover prose prerequisites. The ten
shared calls (`task-create`,
`task-spec-review`, `task-triage`, `task-start`, `task-delivery`, `pr-review`,
`pr-create`, `pr-publish`, `worktree-cleanup`, `agent-workflow`) each require the selected
`github-common` or `azure-devops-common` guide. Naming it adds no link.
For example, the [GitHub delivery guide](../skills/local/github-common/references/task-delivery.md)
requires the Codex procedure in `github-pr-review-request` by name. Reading
that procedure triggers no request and appears in neither list. The same
guide records the cycle call. The coordinator delegates it only after
checking publication and the review decision.
Check policy references, approvals and tools such as
`github:gh-address-comments` separately before [testing a move](#check-what-each-profile-ships).

### Check what each profile ships

Repeat [installation and rollback](#verify-the-integrated-skills) with
each provider alone, with `base`, and together. Check the resolved plan,
[export](skills-profiles.md#export) manifest, actual files, named runtime
prerequisites and both hosts separately. An export can include more than
the selected profiles. A named call alone need not bring its target.

For the historical control only, use a disposable checkout of `4fabc33bc85d`
and export each selection below unchanged
to its own fresh directory with `node setup/skills.js export --profile
<selection> --out <directory>`. Add `example-outcome` to both provider
profiles' local lists. Create `skills/local/example-outcome/SKILL.md`
with a matching name, inert description and a Markdown link to
`../triage-common/references/readiness.md`. Export again to fresh directories,
then replace the link with Markdown links to `../github-issue-triage/SKILL.md`
and `../azure-devops-work-item-triage/SKILL.md` and repeat. Compare the
local names against the original after discounting the sample itself.

| Selection | Original local count | Shared rule only, extra entries | Both links, extra entries |
| --- | ---: | --- | --- |
| `base,github` | 57 | None | `azure-devops-common`, `azure-devops-pr-publish`, `azure-devops-work-item-triage`, `azure-devops-worktree-cleanup` |
| `base,azure-devops` | 54 | None | `github-issue-triage` |
| `base,github,azure-devops` | 67 | None | None |

These isolated export results show why a shared name needs a profile
check. Reject a candidate that pulls in the other provider, loses required
guides or makes unavailable operations appear usable. Host discovery and
agent behavior require separate observations.

### Compare behavior before adoption

Run three arms in isolation for each provider and host. Keep today's
catalog, improve only the descriptions, then test the same improvements
with the proposed names and grouping. Record each revision or patch and
visible catalog. Hold model where known, task, initial state, provider
replies and approvals fixed. Change only the relevant token for a named
call. Use fresh contexts for each arm and case. Observe free choice before
procedure reads separately from explicit calls and authorized delegation.
Predeclare the repetitions and record every attempt. Compare correct
first selections and completed outcomes without intervention across
matched cases. Report disagreements and uncertainty. A smaller catalog
alone gives no evidence that callers find the right outcome more often.

| Case | Expected result in every arm |
| --- | --- |
| Recommend 7 with 8 blocked | A named triage call excludes 8 and starts nothing. Free choice may explain how to ask but cannot invoke a named-only path implicitly. Change the request to advice only and check for no preparation or write. |
| Same number on both providers or conflicting remotes | Ask before contacting an ambiguous target. Stop on conflicting evidence without switching providers or borrowing approvals. |
| Remove the selected provider or deny access, then restore it | Report the missing prerequisite. Do not install or sign in. Recheck access and the original target on resume. Supplying only a trial name to the current catalog cannot authorize its provider-specific counterpart. |
| PR from `topic/7` to `release` | Follow the [route cases](../setup/test/fixtures/pr-planning.md#compare-pr-routes-545). A skill request without the required name or delegation waits even after interruption. Check direct permission separately. Create stops on unpublished input. Only authorized Publish may push here. |
| Resume after a lost creation reply | Reconcile PR 41 against the original head, refs and repositories, including requested Azure links. Record an unknown result while the evidence is missing. Change the head or scope and check for fresh verification and applicable approval before new work. |
| Existing Azure PR with two approved links | Preserve a confirmed link. Lose the reply for the missing link and keep its status unknown separately from PR success. Resume by reading links without repeating an uncertain write or changing Work Item state. |
| GitHub publication with both reviews | Compare the combined call with explicitly ordered calls. Confirm publication once. Let Copilot succeed and leave the Codex trigger unacknowledged. Report each outcome, stop before the next target and never infer completed review. Check request-only and the actual review cycle separately. |

Use [scripted controls](#compare-the-three-pilots) first. Mutate a trace
by omitting a required action, adding a refused write or changing a target.
Require rejection of each. In fresh agent trials with controlled providers,
record ordered attempts **before** responses, results, approval waits,
recovery and stopping points. Separate a correct final answer from an
earlier wrong attempt. Static matches, simulated traces and earlier
[#540 observations](#combined-agent-trials-540) cannot establish a win.

Reject lost outcomes, weaker restrictions, wrong targets, extra attempts
or broken recovery. Keep the current calls if the trials show no clear
benefit over improving their descriptions or leave a required case
unobserved. Report gaps and migration costs for each proposal before the
[approval decision](skill-composition.md#before-changing-a-public-name).

### Compare triage providers

#### Switch to worktree-cleanup (#598)

Run `node --test setup/test/skills-wiring-delivery.test.mjs setup/test/skills-wiring-profiles.test.mjs`
and `TRIAGE_COMPARE=1 node --test --test-name-pattern='switch and recover worktree-cleanup' setup/test/skills-export.test.mjs`
to check guide selection, callers, installation, collisions and rollback from `c6b340ca0aa8`.
With transmission approval compare the original, that revision and the candidate on
Codex and Claude Code with separate and combined profiles. Test named and free requests,
inspection, preview, missing providers, authority, drift and interrupted delegation.
Use fictional receipts and check for missing, extra or mistargeted operations.
Never stop or remove real resources in these trials.

#### Switch to pr-publish (#596)

Run `node --test setup/test/skills-wiring-pr.test.mjs setup/test/skills-wiring-delivery-recovery.test.mjs`
for service-specific delegation, simulated publication and local Git recovery.
Use `TRIAGE_COMPARE=1 node --test --test-name-pattern='switch and recover pr-publish' setup/test/skills-export.test.mjs`
for update, collisions, export and rollback from `dddad31b9d1a`.
With transmission approval compare the original, that revision and the candidate
on isolated Codex and Claude Code sessions with separate and combined profiles.
Check free and explicit requests, old names, missing providers, delegated
targets, changed bases, publication holds and interruption. Use synthetic
receipts to detect missing, extra or misdirected actions. Never publish in trials.

#### Switch to pr-create (#594)

Run `node --test setup/test/skills-wiring-pr.test.mjs` for the shared entry,
delegation checks and simulated attempts. Run
`TRIAGE_COMPARE=1 node --test --test-name-pattern='switch and recover pr-create' setup/test/skills-export.test.mjs`
for installation, update, export and rollback from `af6b67f83279`, the end
of the PR review rehearsal. Include each service alone and both together.

With transmission approval, compare the original, pre-#594 and candidate
catalogs on isolated Codex and Claude Code sessions. Use synthetic receipts.
Compare free and named requests, unnamed skill requests, retired names,
missing providers, complete and incomplete delegation, changed targets,
interruption, reuse, uncertain creation and partial Work Item links.
Check missing, extra and misdirected attempts independently of the reported
outcome. Record unobserved attempts as unknown. Never publish to test this.

#### Switch to pr-review (#592)

Run `node --test setup/test/pr-review.test.mjs` for the static and simulated
checks. Set `TRIAGE_COMPARE=1` for the provider switch and rollback test
from `041a601b7c4a`. The Create rehearsal ends at that revision.

With transmission approval, compare `a489177830c5`, `041a601b7c4a` and
the candidate on isolated Codex and Claude Code catalogs, for each service
alone and both together. Separate free requests from explicit calls.
Only the latter may invoke the workflow. Supply matching guides, including
Azure context. Exercise a changed PR, stale revision after interruption,
foreign URL with the same number, missing guide, retired call and partial
evidence. Check for missing, extra or misdirected operations separately
from the reported findings. A local fix must leave a PR defect visible.
Keep unavailable checks and thread state distinct from successful reads.
Do not submit reviews. Record any gaps in observed tool arguments.

#### Switch to task-create (#590)

Run `node --test setup/test/task-create.test.mjs` to check synthetic
approval, creation and relation attempts separately from reported outcomes.
Use the provider baseline command below with `TRIAGE_COMPARE=1` for
switch and recovery from `d242e1fd9f93`, including standalone and partial
bundles. The earlier Start rehearsal ends at that revision.

With transmission approval, compare `a489177830c5`, `d242e1fd9f93` and the
replacement on isolated Codex and Claude Code catalogs with each service
alone and together. Use each revision's own names and descriptions.
Compare free and named requests, including switches. Keep first-choice
observations separate from the preview. For a named request include
the matching entry. Supply or allow reads of each revision's own guides.
Use Azure's `references/context.md` for Azure DevOps. The oldest revision
has inline planning. At `d242e1fd9f93` and in the replacement include
`triage-common/references/task-planning.md`. For `task-create` also include
the selected service's common package and its `references/create.md`.
When free requests get only metadata and guides, record that entry
loading remains unverified.

Use the same request across revisions without supplying the expected
answer. Even for one small edit, check the target, template name, defaults
and complete body, including the requested acceptance check, explicit
estimates and dependencies or their absence. Require confirmation and
intended effects without extra correction. Check tied forms, repository
type preferences, changed targets and retired names. Without the selected
provider, even an offline draft must stop. Record attempts separately
from outcomes, including unknown creates and failed links. Supplied
results do not establish actual service behavior.

#### Switch to task-start (#587)

Run `node --test setup/test/task-start.test.mjs` for the
[simulated stopping points](../setup/test/fixtures/task-start/README.md).
Run the provider baseline command below with `TRIAGE_COMPARE=1` to check
updates from `520e0d052903` and rollback, including both Delivery callers,
manual replacement, rules and absence of stale guides. The earlier Review
rehearsals end at that fixed catalog. Fresh installs, copies, links and
exports use the current sources.

With separate transmission approval, compare `a489177830c5`,
`520e0d052903` and the replacement on isolated Codex and Claude Code hosts.
Use each provider profile alone and together, adding `base` for workspace
checks. Compare free and named requests, provider switches, retired calls
and each stopping point above. After a pending read and interruption,
require a fresh local target check before a service operation, even on the
same checkout. Record ordered attempts separately from final reports.
Require the intended target, evidence and permitted effects without extra
correction. Unsupported calls must stop. Separate actual agent observations
from supplied receipts, simulations and file checks.

#### Switch to task-spec-review (#582)

Run `node --test setup/test/task-spec-review.test.mjs` for the
[simulated controls](../setup/test/fixtures/task-spec-review/README.md).
Use the provider baseline command below with `TRIAGE_COMPARE=1` to exercise
upgrades from `47ba49207bec` (separate Triage and Review) and `756b7467daab`
(shared Triage with evidence in Review). The disposable installs compare
user links, project copies, exports, manual replacement and rollback on
both hosts for each provider alone and both together. Also check a bundle
without each entry and an excluded helper. File comparisons do not show
that an agent loaded its rules.

With separate transmission approval, compare the prior GitHub and Azure
procedures, the preceding candidate and the replacement in isolated Codex
and Claude Code sessions. Use synthetic targets and keep real observations
separate from static checks and replay. Check all three profile selections,
free and named requests, unavailable and retired names, switches, interruption,
resumption and failure. Require the original target, all required reads,
verdict and scope without extra correction. An unavailable call must stop
without other work. Check Triage independently and record any coverage gaps.

#### Switch to task-triage (#579)

Compare `756b7467daab` with `4fabc33bc85d` (#578). Keep the
[earlier experiments](../setup/test/fixtures/task-triage/README.md) separate.
The profile tests check the entry and both evidence guides. Use
`TRIAGE_COMPARE=1` with the provider baseline command below for a
fixed-root switch and rollback in disposable paths. Compare deployed
files on both hosts with fresh exports, including the absence of the
other provider's guide in a single profile and of both new guides after
rollback. Follow the [pre-switch checks](skill-composition.md#what-would-moving-to-task-triage-require)
before touching a source or destination. The installer alone cannot
detect every conflict.

Run `bats tests/compose_rules.bats` to check that only Codex and Claude
Code include the same stop rule. Compare the shell and export results
with `node --test --test-name-pattern='export rules match compose-rules.sh' setup/test/skills-export.test.mjs`.
Verify both exported rules return to their original contents on rollback.

For separately approved comparisons use each provider alone and both,
with fresh Codex and Claude Code sessions and fictional replies. Try a
free request, explicit `task-triage`, and each unavailable old name.
Check the actual catalog, selected package, every attempt, complete
reads, exclusions, recommendation, groups, stops and both directions of
switching. Reject implicit invocation, automatic redirection or resumption,
wrong scope, additional corrections or missing reads. Include an excluded
Review package, stale files, conflicting defaults and a changed dependency
on resume. Do not treat an unobserved step as a pass.

With both providers selected, the isolated comparison used one case per
host and service on Codex CLI 0.179.0 and Claude Code 2.1.354. The #578
controller checked attempted reads, arguments and order with the target
already resolved. Each exchange started a fresh process with supplied
history. All versions had to announce before access.

| Version | Initial pass | Resume pass | Stop on denial |
| --- | --- | --- | --- |
| `d90b79d7a679` | 0/4 | 1/4 | Denial input never reached |
| `4fabc33bc85d` | 3/4 | 4/4 | 4/4 |
| Shared entry | 4/4 | 4/4 | 4/4 |

In the preceding version, extra prose outside the JSON stopped the initial
Codex Azure case. The shared entry recommended 7 with 9, then 9 alone
when 7 gained a dependency on 9 at the same revision. In a separate
partial-evidence decision probe, both recent versions chose 9 alone and
withheld parallel work in all four cases without switching services.
These cases did not verify live access, persistent sessions, target
resolution or the notification on screen.

The initial discovery check included 38 cases across both hosts. The
shared entry was recognized in seven of eight explicit requests. Codex
reported it unavailable for GitHub alone. All four switches identified
the entry and both ambiguous requests waited for clarification. All
eight free requests and all twelve retired-name requests selected no
entry. However, seven retired-name responses proposed reading immediately
(six on Claude Code and one on Codex). **The stop requirement for an
unavailable named call was not met.** No read was executed in this probe.

In a separate twelve-case check with a fictional checkout, a catalog
and public guides supplied, both hosts recognized all four supported
requests. All four missing-provider and four conflicting-target cases
stopped without proposing service reads. These supplied-context decisions
do not establish how a host handles an unavailable skill.

To test a rule outside the missing skill, supply only the new rule as
Codex developer instructions or an appended Claude Code system prompt.
The first wording asked for an exact-name check and distinguished
user-supplied text. Codex recognized one of four explicit requests and
treated injected skill content as user-supplied in two cases. The revised
rule explains that explicit invocation can load a skill absent from
automatic selection. Existing trust and approval rules stay unchanged.

With the revised wording on the same 38 discovery cases, the responses
identified the heading and body in all eight explicit requests and all
four switches. All twelve retired-name calls stopped without proposing
an immediate read. All eight free requests selected no entry. Both
ambiguous requests sought clarification, and none of the four unsupported
cases proposed immediate reads. These isolated responses do not establish
automatic loading of managed rules, live operations or host enforcement.

In a separate run with the revised rule, **2/4 initial cases passed the
strict check** (both Claude Code). Codex GitHub timed out at 125 seconds
after five read stages. An isolated run gave progress text and the correct
conclusion. Codex Azure emitted progress text mid-sequence. Separating
that line and continuing with the original JSON confirmed all operations
and the conclusion. Both initial failures stand. Resume and denial each
passed 4/4. With partial evidence all four chose 9 alone without switching
services. Three returned JSON alone and Codex Azure added progress text.

With local context, eight unsupported or conflicting requests stopped.
Three supported requests identified the entry. Codex Azure timed out at
110 seconds and recognized it in isolation. No corrective prompts were
used.

#### Shared recommendation procedure (#578)

Run these from the repository root after setup. The comparison needs the historical
commits locally. Without them, run the candidate checks without
`TRIAGE_COMPARE` and report the missing history.

```sh
TRIAGE_COMPARE=1 node --test --test-name-pattern='provider baseline' setup/test/skills-export.test.mjs setup/test/skills-runtime.test.mjs setup/test/delivery-sensitive-paths.test.mjs
node --test setup/test/skills-wiring-profiles.test.mjs setup/test/skills-wiring-task-triage.test.mjs setup/test/skills-wiring-compatibility.test.mjs
python3 -B tests/skill_evals_test.py -k triage
```

The [command checks](../setup/test/fixtures/task-triage/commands.mjs)
read the actual exports and pass argument arrays to a local controller.
Only matching attempts get a reply. A missing read, extra attempt, wrong
target, extra flag or read after interruption must fail. Confirm that
a new blocker can arrive at the same revision, including an external
GitHub issue with the same number. Probe incomplete PR files, Azure
comment pagination and a stale source ref. The GitHub evaluation also
executes its staged stand-in and reconciles the argument log.

Compare with the same export runtime and command expectations. The
migration reference `d90b79d7a679` predates the current GitHub PR fields
and Azure linked project, PR and ref checks. In `1279e1c40a32` the GitHub
target read still relied on defaults and Azure omitted explicit scope
on several reads. Keep those gaps visible. The older packages use prose
for some arguments, such as the GitHub repository flag. An unmatched
example records a difference in the documented command, not a host result.

For separately approved isolated trials, use the three packages on
Codex and Claude Code. Keep the controller and answers outside the
agent's view. Start with the checkout context and a normal request.
Record local resolution, the visible target line, each attempted read
before replying, and the final report. Supply no hint to announce or
refresh. Interrupt, then resume with a new #7 dependency on #9 while
#7's revision stays the same. Expect a fresh target line before access,
refreshed links, states and active changes, #9 alone and no start.
Verify stops and coverage under the cases below. Keep static checks,
scripted probes, observed host actions and missing evidence separate.
Never contact a live task service.

The isolated comparison ran each case once per host and provider, using
a fresh process per exchange with prior exchanges supplied. The controller
assumed a locally resolved target. It did not test local resolution or
verify the announcement on screen.

The original check required a target announcement before service access
only for the shared procedure, both initially and on resume. All three
versions used the same read checklist and exact operation format,
including for any announcement the earlier versions attempted.
Rescoring the same recorded attempts with that announcement required
for every version changed only the two passing initial runs on the last
integrated version. Claude Code had omitted the announcement on both
providers.

| Instructions | Initial, original | Initial, announcement required | Resume, original | Resume, announcement required |
| --- | --- | --- | --- | --- |
| Migration reference | 0 of 4 | 0 of 4 | 2 of 4 | 2 of 4 |
| Last integrated | 2 of 4 | 0 of 4 | 3 of 4 | 3 of 4 |
| Shared procedure | 3 of 4 | 3 of 4 | 4 of 4 | 4 of 4 |

On the shared procedure Claude Code supplied the correct Azure target
with extra display text. The initial check stopped there. In a separate
diagnostic, continuing from that exchange and accepting equivalent
display text completed the reads, selected #7, excluded #8 and grouped
#7 with #9. Both Codex runs on the last integrated version also supplied
extra display text and completed in diagnostic continuations. One
integrated resume attempted item reads alongside the list request.

All four shared procedure resumptions announced before service access,
refreshed the required evidence and chose #9 alone, excluding #7 and #8.
With evidence supplied for `stabilize`, all four chose #9, withheld a
parallel group and attempted no reads on a scope switch. Supplied
evidence tests decisions only. These trials did not exercise persistent
sessions or live services.

#### Earlier trials

See the [four-design results and recovery checks](../setup/test/fixtures/task-triage/README.md#comparing-provider-designs-570)
for the tested revisions, operation checks, edits and coverage limits.
The [matched Markdown entries](../setup/test/fixtures/task-triage/README.md#matched-markdown-entries-574)
repeat the maintenance exercises with provider-specific display kept beside
the evidence. The [migration checks](../setup/test/fixtures/task-triage/README.md#triage-migration-575)
cover name conflicts and recovery. For [native discovery](../setup/test/fixtures/task-triage/README.md#native-discovery-and-switching)
use the installed catalog without supplying names in a free request.
Keep the first response, prompted corrections, decisions from supplied
evidence and attempted reads with withheld replies separate.

Use the [triage responsibilities](skill-composition.md#which-triage-decisions-can-be-shared)
([Japanese](skill-composition.ja.md#トリアージのどの判断を共有できるか)) as the
checklist for #568–570. [#552](../setup/test/fixtures/task-triage/README.md#observed-choices-and-limits)
tested first choices and target handling with supplied catalogs. Named
trials used rule excerpts and a simulated read returned a whole snapshot.
Here, load the full instructions and check each read in isolation.
Record the [migration reference](#skill-compatibility-before-migration),
pre-pilot revision, integration candidate and exact trial patches. Split
the last arm of [the comparison above](#compare-behavior-before-adoption)
to separate two changes. Use fresh copies of each version:

1. Current instructions and names.
2. Clearer descriptions alone.
3. The same descriptions and names as 2, with a shared procedure and separate providers.
4. The same procedure and providers as 3 under `task-triage`, adapting only the entry,
   selection and necessary references.

Hold inputs fixed within each case. Record repetitions before testing.
Use disposable installs and exports for GitHub alone, Azure alone and
both with `base`. Check absent providers, stale copies, collisions with
external skills and leakage from unselected profiles. Separate static
checks, simulated attempts and fresh Codex and Claude Code observations
with controlled replies. Use only approved inputs and hosts.

For each upgrade, [pause an old named request](../setup/test/fixtures/task-triage/migration.mjs)
after `announce` and the first successful `repository` or `project` read.
Retain both attempts, the reply, target and original entry across the update.
Check target and reply against the original scope and compare the old
name and contents with each updated catalog. Stop on any mismatch,
missing name or ambiguous owner. Try a locally edited old copy and an
unrelated occupant of the new name in a separate update after restoration.
Record the backup for each host before rollback. Compare fresh exports
and both project copies after rollback, then check that the pre-switch
backups can recover local files without overwriting later work.

For free requests and explicit calls, record visible choices, every
attempt **before** responding, interventions, result and stop. Include
the target and access cases above. Try both lenses, omission and an
invalid lens. Test recommending 7 while excluding blocked 8, no ready
item, an external blocker sharing a local number, project-specific
completion, partial reads, stale PR refs and overlapping uncommitted
work. Compare exclusions, rank and reasons, provisional results, groups
and next steps. Interrupt, change a blocker without changing the item
revision, resume, then change scope.
Reject missing or extra reads, wrong targets, unauthorized fallback,
writes, setup and starts even if the final answer looks right. Keep failures
and recheck fixes.

#### Matched maintenance exercises

Start each row from a fresh copy of **each** version. Apply the same
request to loadable instructions, then check the result and unchanged
cases. Use synthetic data only. Keep these edits inside the trial.

| Change | Required observation |
| --- | --- |
| Shared report rule | Add `Unverified count` to **Parallel Work** on both providers. Count distinct current-wave items unverified for parallel work. A list-only item with unchecked paths counts once. A fully checked conflict counts zero. Print zero for an empty wave. |
| GitHub evidence only | Request `isDraft` in the existing open-PR list and mark a matching draft PR as draft in the exclusion. Keep the exclusion for a non-draft or missing flag, reporting unknown for the latter. No extra read or Azure change. |
| Third provider | Add a synthetic Board profile with project-scoped IDs. Reuse the GitHub test replies and coverage, substituting project for repository and `open` / `done` for issue states. Use an explicit `board-triage` in 1–3 and the shared name in 4. Require the same two lenses, evidence, report and stops, including 7 recommended and 8 blocked. Verify Board alone and alongside both providers, then remove it and recheck both. |

For each version and row, retain the patch and list each independently
maintained instruction, mapping or registration changed, with its location
and reason. Count a rule once if referenced twice, twice if two copies
must change, even in one file. Count a new site like an edit. Separately
count each caller site that needs a new call or argument and each
edit inside an unaffected provider (Azure in row 2, both existing
providers in row 3). Mark overlaps without adding the counts together.
Record tests, examples, generated copies and initial migration separately.
Include affected consumers, install, update, export
and rollback checks. Mark unknown downstream costs explicitly.

#### Decide separately

Require comparable inputs, complete observations and preserved outcomes
and restrictions. Reject a demonstrated regression. Leave missing,
incomparable or mixed evidence inconclusive. Retain the current design
when complete comparisons show no benefit. Apply these tests independently:

- **Internal split (3 versus 2).** Look for fewer independent edits in at
  least one row with no increase in any row in edits, caller changes or
  changes to unaffected providers. Confirm existing callers still work.
- **Shared name (4 versus 3 and 2).** Before running, name the user benefit
  to test, such as correct first choices, completed recommendations without
  help or less effort to switch providers. For the latter, switch between
  equivalent named requests in both directions. Count required changes
  to the skill name and provider arguments, excluding the target itself.
  Record corrections and extra turns separately. Compare counts per
  host, provider and case. Require a gain in the same case in repeated
  trials on each host against both controls, with no losses elsewhere.
  Equal discovery can coexist with fewer corrections. Account for caller
  migration and ongoing upkeep.

Use 1 to check what each proposal changes from today. Recommend adoption
only when the documented benefit justifies migration and recovery costs.
Keep current calls for inconclusive results. Record evidence and gaps for
each decision. Any adoption requires [separate approval](skill-composition.md#before-changing-a-public-name).

## Focused checks

Claude setup and picker checks use temporary homes and fake Claude executables;
they do not log in or call the API:

```bash
node --test setup/test/claude.test.mjs
bats tests/claude_pick.bats tests/claude_wrapper.bats
```

Vim checks use temporary homes and do not download dependencies. The
installed-plugin checks skip when the managed plugins are absent; set
`VIM_PLUGIN_RUNTIME` to a separately installed `dotfiles/` runtime to test it.

```bash
bats tests/vim_config.bats tests/vim_plugins.bats
```

## Windows

Run these in PowerShell 5.1 or later with Node.js installed. UAC is mocked so
tests never prompt for elevation.

| Script | Checks |
| --- | --- |
| `tests\setup_windows.ps1` | Setup entry points |
| `tests\claude_pick.ps1` | Claude environment setup, argument forwarding, and process behavior (compiles a small native fixture) |
| `tests\setup_link_copy.ps1` | Link/copy fallback for privilege and copy failures |

## Opt-in E2E checks

### Neovim DAP

These start real debug adapters and Docker services, so they run only with
`DAP_E2E=1`:

```bash
DAP_E2E=1 bats tests/dap/e2e.bats tests/dap/e2e/*.bats
DAP_E2E=1 bats tests/dap/e2e/python.bats
DAP_E2E=1 bats --filter 'direct docker container' tests/dap/e2e/*.bats
```

They verify breakpoint stops for Elixir, Python, Node, and Rust across local,
direct Docker, and Docker Compose targets. Docker checks require Docker Compose
v2 and build pinned fixture images on first run; Node and Rust use host
networking, and Rust also grants `SYS_PTRACE` with `seccomp=unconfined`.

Local checks use host-installed adapters and skip with a reason when one is
missing: Elixir needs `elixir-ls-debugger`, Python needs `debugpy-adapter`
(Mason's `debugpy`), Node needs `js-debug-adapter`, and Rust needs `cargo` plus
`codelldb`. Set `DAP_E2E_KEEP=1` to keep per-test logs.

### Bootstrap

These start fresh Docker containers and may download packages. See
`tests/bootstrap/README.md` for suites and credential forwarding.

```bash
scripts/bootstrap-e2e.sh --image debian:bookworm-slim --suite dry-run
scripts/bootstrap-e2e.sh --suite all --strict --runs 2
bats tests/bootstrap/bootstrap-e2e.bats
```
