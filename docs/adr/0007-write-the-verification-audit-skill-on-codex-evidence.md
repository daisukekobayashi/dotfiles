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

**Missing coverage.** The Claude Code arm did not run. Its OS sandbox could not
create a nested user namespace on the evaluation host (`apply-seccomp: write
/proc/self/setgroups ... Permission denied`, also with
`enableWeakerNestedSandbox`), so every shell command failed. Running it without
the sandbox would have exposed the rubric and the network, and changing the
host's namespace policy was out of scope. The re-audit rule and the
`create-verification-skill` offer are reached by no case. Native skill
triggering is a separate check.

**Deviations.** The preflight planned a neutral skill name during the runs,
renamed at promotion. The runs used `verification-audit` in both arms instead,
so the promoted files match the evaluated ones; both arms shared the name, so
it marks no treatment. The promoted `SKILL.md` differs from the evaluated text
in one sentence. The evaluated text said to derive file sets "such as `git
ls-files`, never by counting by hand or by extension". Read literally, that
steers toward a gate over tracked files only, which misses an unstaged new
migration, the same shape as both harmful omissions in the fixture's history.
The promoted text says to derive the set a rule defines with the repository's
tooling, not by hand, including tracked and new untracked files.

## Decision

- **Write `verification-audit`.** The candidate meets the rule on Codex. The
  maintainer accepted the Codex evidence alone, in place of the both-agents
  requirement, because the Claude gap is missing evidence rather than a
  negative result, and the brief arm left its audit record in the workspace in
  every run and closed a gap that history did not justify in three of six.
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
- Rerun the Claude Code arm with the same suite when the Claude Code sandbox
  works on the evaluation host, as
  [Skill evaluation](../skill-evaluation.md#comparison-workflow) describes. If
  the candidate fails the rule there, revisit this decision.
- Revisit also when a real audit with the skill repeats one of ADR 0005's
  recorded agent errors, closes a gap that history does not justify, or leaves
  its record in the repository, and when a case first reaches the re-audit rule.
