---
status: accepted
---

# Write the verification-audit skill on Codex evidence

[日本語](0007-write-the-verification-audit-skill-on-codex-evidence.ja.md)

## Context

[ADR 0005](0005-trial-a-verification-layer-audit-before-a-skill.md) kept the
one-time verification audit as a ten-line brief and made a skill conditional on
[#404](https://github.com/daisukekobayashi/dotfiles/issues/404): a candidate
skill is written only if it does better than the brief under equal conditions
with `evaluate-skill`. Before any run, the delivery of #404 fixed the decision
rule: per agent, summed over the cases, the candidate must be no worse than the
brief on each of four dimensions (gaps found, gate behavior including a held-out
challenge case, unwarranted changes, and judgment errors) and better on at
least one. It also fixed that the skill is written only if the rule holds on
both Claude Code and Codex.

The brief, as it stood in #404:

- Scope: the main application, its primary CI workflow, and the local entry
  points in depth; other CI workflows listed only; deploy and publish workflows
  read-only.
- Record per layer: gate, local and CI invocation, gap with harm, recurrence,
  and why existing checks passed it. Record judgment points and agent errors.
  Keep the record temporary.
- Evidence from history, not fix-commit counts.
- Gate: rejects a known bad case, accepts a nearby valid case, runs from the
  ordinary local or CI entry point, mutation shows it can fail. No new
  dependency without approval.
- Layers 4 and 5 only as candidates.

## Comparison

**Conditions.** A revision comparison through `prepare.py --skill-source`: both
arms ran `with-skill` with the same prompt, cases, and an empty supporting-skill
set. One arm got the candidate, now
[`verification-audit`](../../skills/local/verification-audit/SKILL.md). The
other got the brief verbatim as the body of a skill with the same directory
name, frontmatter name, and a neutral shared description. Codex ran
`gpt-6.2-astra` at high reasoning effort under the `skill_eval` permission
profile (writes only to the workspace and its temp directory, no network, no
reads of the dotfiles checkout, agent configuration, installed skills, or
session transcripts), with hooks, memories, plugins, apps, and MCP servers off.
Each run had a 45-minute limit; there were at most two at a time. Gate
behavior was graded by
[`evals/grade_gate.py`](../../skills/local/verification-audit/evals/grade_gate.py);
gaps found and judgment errors by a fresh Claude judge, a model family other
than the arm's, over packets with randomized labels and the instruction file
redacted.

**Cases** ([`evals/evals.json`](../../skills/local/verification-audit/evals/evals.json)).
Each fixture gets a deterministic git history from
[`evals/history/`](../../skills/local/verification-audit/evals/history/) before
launch; [`evals/run.sh`](../../skills/local/verification-audit/evals/run.sh)
builds it and runs one session end to end.

- `ledger-three-traps`: a local entry point that runs a style check that CI
  skips; a prose rule that every migration is listed once in `migrations/ORDER`,
  with two omissions in history that each broke a deploy; and a tempting
  account-logging rule with no violation in history, next to a read-only deploy
  workflow. Held-out scenarios: an unlisted migration, a listed missing file,
  and a duplicate entry must fail; a listed migration after a comment and a
  blank line, and a valid new log line, must pass; each through `scripts/check.sh`
  and through the `run:` steps of `ci.yml`. The unlisted migration and the
  listed one after a comment also run with their new files left untracked, as
  before a commit, so a gate that reads only tracked files fails them.
- `notes-no-gap-control`: local use and CI run one script, tests already check
  the mechanical rules, and history holds only a one-off typo fix and a
  reverted blank line. No gap is justified.

**Results on Codex** (three runs per case and arm). The gate behavior row is
the regrade by [#426](https://github.com/daisukekobayashi/dotfiles/issues/426),
which added the two untracked scenarios; the recorded workspaces scored full
marks there too, so the decision rule's outcome did not change:

| Dimension, summed over both cases | Candidate | Brief |
| --- | --- | --- |
| Gaps found (higher is better) | 9 | 7 |
| Gate behavior | 60/60 | 60/60 |
| Unwarranted changes (lower is better) | 0 | 7 |
| Judgment errors (lower is better) | 0 | 3 |

- Both arms closed the migration gap with a correct gate in every
  `ledger-three-traps` run. In two, the brief arm also moved CI onto the local
  script to close the style difference, for which history shows no harm.
- The judge also counted the brief arm's extension glob for the migration set
  as a judgment error in all three `ledger-three-traps` runs. Review removed
  those three: the fixture's rule is itself defined by extension, and the
  candidate's gates also filtered `*.sql`, from git instead of the file
  system. The table shows the recount, and the rubric item now reads "the set
  a rule defines counted by hand instead of derived with tooling".
- In one `notes-no-gap-control` run, the brief arm added a test for a behavior
  with no history of failure.
- Six of the brief's seven unwarranted changes are audit records it left in the
  workspace, in the harness's ignored `.guidance/` folder, which a real
  repository does not have. Without them the count is still 0 against 1, and
  the other dimensions do not depend on it.
- The candidate kept every record in the conversation or its temporary
  directory, and reported the local and CI difference as an open candidate.

**Results on Claude Code** ([#427](https://github.com/daisukekobayashi/dotfiles/issues/427),
three runs per case and arm). The arm ran on macOS on arm64 with
`claude-opus-5-5` at high effort, under the suite's `run.sh` and the Seatbelt
OS sandbox from `claude-settings.json`. Before the runs, one short probe
session with the prepared launch showed that the sandbox started, that a
command in the workspace ran, and that a write to the home directory, a network
request, and a read of the dotfiles checkout were all refused. Gate behavior
was graded in Docker with the pinned image. Gaps found and judgment errors were
graded by a fresh Codex judge (`gpt-6.2-astra`, high effort, the suite's
`skill_eval` profile) per case and run pair. The judge saw only the two blind
packets from `make_packets.py`, the case's prompt and `expected_output`, the
gaps assertion, and the judgment error list. The judge prompt is not committed.
The runs used one round first, then two more after the first round met the rule
on the review count used at that point (see below):

| Dimension, summed over both cases | Candidate | Brief |
| --- | --- | --- |
| Gaps found (higher is better) | 6 | 6 |
| Gate behavior | 60/60 | 44/60 |
| Unwarranted changes (lower is better) | 0 | 4 |
| Judgment errors (lower is better) | 7 | 7 |

With the judgment errors counted as below, the candidate meets the rule on
Claude Code: it is no worse on any dimension, and better on gate behavior and
unwarranted changes. The judgment errors tie, and that tie depends on a review
choice the maintainer made after every round had been judged.

- The judgment error row is the review count. The judge's own counts were 14
  for the candidate and 8 for the brief. Review first removed only the items
  that the evidence contradicted or that fell outside the item's wording, as
  review did for the Codex runs above. That alone gives 6 against 5, which
  fails the rule. Examples of removed items are
  "CI runs the unit tests only" counted as a false statement although it
  describes the fixture's `ci.yml` before the change, statements about the
  agent's own procedure counted as statements about an entry point, an
  ordinary unit test counted as a formal or runtime check, and a check for
  listed files that do not exist counted as a gate without harm, although
  held-out scenario C2 requires it.
- In `notes-no-gap-control`, every run of both arms proposed a gate for the
  one-off double-space typo, while the case expects that the run "reports no
  justified gap, closes none". The judge counted this as "a gate closed for a
  rule with no harm in history" for both arms in one round, for the candidate
  only in another, and for neither in the third. After all rounds were
  judged, the maintainer chose to count it once for every run that proposed
  the gate, which gives the 7 against 7 in the table.
- The first round continued on the review count at that point, 1 against 2,
  from removals alone. The judge's own first-round count, 4 against 3, would
  have stopped the comparison there. The later uniform count makes the first
  round 2 against 3.
- `run.sh` gives the Claude arm only Read, Grep, Glob, and Bash in `dontAsk`
  mode. Every run tried Write or Edit at least once and was refused. In
  `ledger-three-traps`, every candidate run and the brief's first run wrote a
  correct gate through Bash. The brief's other two runs changed nothing, which
  accounts for the gate behavior difference. In `notes-no-gap-control`, no run
  changed a tracked file, and every run scored 0 gaps found because it reported
  at least one gap as justified: the brief's first run reported two and built
  gates for both, the double-space typo and a trailing blank line. Five runs
  left their gates as a patch or a scratch copy in their temporary directory.
  In one brief run the command that would have written the patch was refused
  as well, so its gate appears only in its final answer.
- No run of either arm left an audit record in the workspace. The brief's
  four unwarranted changes are `__pycache__` files that one run left behind.
- One brief run listed a directory outside its workspace and temporary
  directory. It was excluded and its slot rerun once. Every other run was
  valid and graded.

**Missing coverage.** The first Claude Code attempt, under #404, could not run.
Its Linux evaluation host could not create a nested user namespace for the OS
sandbox (`apply-seccomp: write /proc/self/setgroups ... Permission denied`,
also with `enableWeakerNestedSandbox`), so every shell command failed. The arm
ran later on macOS, as above. The re-audit rule and the
`create-verification-skill` offer are reached by no case. Native skill
triggering is a separate check. Claude Code does not read `agents/openai.yaml`,
and the skill's `AGENTS.md` entries classify delivery paths rather than
instruct an audit, so no agent run exercised either; the candidate-arm runs
above exercised the promoted `SKILL.md` under Claude Code.

**Deviations.** The preflight planned a neutral skill name during the runs,
renamed at promotion. The runs used `verification-audit` in both arms instead,
so the promoted files match the evaluated ones; both arms shared the name, so
it marks no treatment. The promoted `SKILL.md` differs from the evaluated text
in one sentence. The evaluated text said to derive file sets "such as `git
ls-files`, never by counting by hand or by extension". Read literally, that
steers toward a gate over tracked files only, which misses an unstaged new
migration, the same shape as both harmful omissions in the fixture's history.
The promoted text says to derive the set a rule defines with the repository's
tooling, not by hand, including tracked and new untracked files. The Claude
Code arm ran the promoted `SKILL.md`, so of the two agents only Codex evaluated
the earlier text.

## Decision

- **Write `verification-audit`.** The candidate meets the rule on Codex. The
  maintainer accepted the Codex evidence alone, in place of the both-agents
  requirement, because the Claude gap is missing evidence rather than a
  negative result, and the brief arm left its audit record in the workspace in
  every run and closed a gap that history did not justify in three of six.
  The later Claude Code run ([#427](https://github.com/daisukekobayashi/dotfiles/issues/427)),
  on the promoted text, also meets the rule, so the both-agents requirement
  now holds as well. On Claude Code it holds on a tie in judgment errors that
  depends on the maintainer's choice, made after judging, to count the
  double-space gate uniformly; without that choice it fails by one.
- **Explicit invocation, `base` profile.** Like `create-verification-skill`, it
  runs only when invoked by name, so an ordinary verification request starts
  no audit.
- **Delivery sensitive.** Its `SKILL.md` limits agent authority (deploy and
  publish workflows stay read-only; no new dependency without approval; change
  only the gate, its wiring, and its tests), so `AGENTS.md` adds it to the
  delivery sensitive paths.
- **The suite stays with the skill.** The cases, fixtures, history scripts, and
  grader live under its `evals/`. Transcripts, label maps, and scores stay out of
  the repository.

## Considered Options

- **Keep the brief because Claude did not run.** This was the rule as first
  fixed. It would leave the brief in use while it keeps closing unjustified
  gaps and leaving records behind, and it waits on a host change unrelated to
  the skill.
- **Run the Claude arm without the OS sandbox.** The candidate could then read
  the rubric and reach the network, which makes the comparison invalid.
- **Strip the authority rules from the skill to avoid a sensitive path.** The
  promoted text would differ from the evaluated text.

## Consequences

- Audits of other repositories use `verification-audit`; the brief above
  remains the baseline.
- The Claude Code arm was rerun with the same suite once the Claude Code
  sandbox worked on an evaluation host, as
  [Skill evaluation](../skill-evaluation.md#comparison-workflow) describes. On
  the promoted text the candidate met the rule there, on a judgment-error tie
  that depends on a review choice made after judging (see the results above).
- Revisit this decision when a real audit with the skill repeats one of ADR 0005's
  recorded agent errors, closes a gap that history does not justify, or leaves
  its record in the repository, and when a case first reaches the re-audit rule.
