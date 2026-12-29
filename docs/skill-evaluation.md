# Skill evaluation with Codex and Claude Code

Invoke `evaluate-skill` to compare a skill against a baseline or previous version.
The skill coordinates case selection, isolated candidate execution, grading, and
an evidence-based recommendation. It is included in the `base` profile and uses
one instruction body on both agents.

```text
Codex:       $evaluate-skill maintain-verification-skill
Claude Code: /evaluate-skill maintain-verification-skill
```

By default it evaluates on the current agent. Request both agents explicitly to
run the same cases on Codex and Claude, comparing conditions within each agent.
Keep model, settings, permissions, tools, and initial files fixed within a pair.
Small samples reveal concrete problems; they do not establish a general ranking.

## Delivery smoke

In an explicitly requested GitHub or Azure DevOps issue delivery, Local Review
can use `evaluate-skill` at Medium and High tier when the pinned worker head
changes instructions. Within one 15-minute budget, the current agent runs one
applicable existing case per changed skill, once, using the changed instructions.
The smoke run starts zero baseline sessions.

The coordinator checks that the case inputs come from the trusted head and
that the launch stays within existing permissions. Verification evidence and
the decision summary show observed coverage and gaps, including missing cases
and removed or otherwise unexercised instructions. At Low tier an instruction
change reports `not run: tier`. See the shared
[Local Review step](../skills/local/delivery-common/references/local-review.md#skill-instruction-smoke).

## Comparison workflow

The [skill entrypoint](../skills/local/evaluate-skill/SKILL.md) owns the procedure.
Its [execution reference](../skills/local/evaluate-skill/references/execution.md)
and bundled `scripts/prepare.py` contain the preparation and execution details.
Users do not need to run an external preparation command. The agent uses the
helper for repeatable file setup and runs candidates with available isolated
sessions or the selected CLI. Missing runtime capabilities are reported as
incomplete coverage, not as a completed evaluation.

The helper only prepares files; model execution and grading remain separate
steps controlled by the skill. Candidate outcomes are checked against actual
commands, file changes, and retained artifacts. Subjective comparisons use a
fresh judge with neutral labels when available; coordinator-only review is
identified as such. The workflow does not automatically edit the target skill.

A suite's `supporting_skills` lists every sibling skill that the supplied
guidance refers to by relative path. Preparing `with-skill` scans every
Markdown file the helper copies (each supplied skill, without `evals/`). It
checks `./` and `../` paths and bare paths with a `..` segment, such as
`references/../../helper/SKILL.md`, in links, code, HTML attributes, or prose.
Standalone parent references such as `[all](..)` and `..#index` are checked.
Ordinary uses such as `cd ..` and `<base>..<head>` are ignored. In relative
paths containing a parent segment, `%2F` and `%2f` count as separators.
Literal whitespace and quotes inside a path name can truncate the scan. Use
percent encoding for these characters in a recognized path form. Parentheses
inside a path component, such as `references(legacy)/../..`, are not
recognized either; encode them as `%28` and `%29`. A standalone parent
reference after a multi-line Markdown reference label or in an HTML URL
attribute value with surrounding whitespace is not recognized, so write
`[all]: ..` on one line and `href=".."` rather than `href=" .. "`. A parent
path right after a delimiter such as a parenthesis or bracket inside a URL or
an absolute, `~`, or drive path, such as `/path(references/../..)`, can make
preparation refuse with the reported path; percent-encode that delimiter, such
as `(` as `%28`. A bare path with a `..` segment in a later element of a
`:`-separated list, such as `PYTHONPATH=a:references/../../helper/scripts`, is
not recognized; write such a path on its own or start it with `./` or `../`,
such as `PYTHONPATH=a:./references/../../helper/scripts`.

For `with-skill`, preparation reports the path and stops if the target or any
supporting skill directory is a symbolic link, or if any entry the guidance
copy includes is a symbolic link. The copy skips `evals` and `__pycache__`
at every depth.

Preparation fails when a checked path resolves to an existing unsupplied skill,
the skills root, or a path the copy skips, such as `evals/`. The error names
the source file and path. Paths into no existing skill are ignored. With
`--skill-source`, a sibling counts as existing in the snapshot or in the
suite's own skills directory. An existing bare path such as `evals/evals.json`
also fails if it runs through a part the copy skips.

The prepared Codex launch turns off the runner's hooks, memories, plugins, and
apps, and disables each MCP server configured in `$CODEX_HOME/config.toml` by
name, since `-c mcp_servers={}` leaves configured servers running. Global
instructions such as `~/.codex/AGENTS.md` still load. The prepared Claude
launch adds `--safe-mode`, which turns off the runner's installed plugins,
settings and plugin hooks, MCP servers including claude.ai connectors, and
auto-memory, while `--settings`, the sandbox, and user permission rules still
apply. It leaves on Claude Code's built-in plugins and their hooks, and the
organization's managed settings and managed plugin hooks. Whether it skips
the user's `~/.claude/CLAUDE.md` is unverified, because a control run without
`--safe-mode` logged no line for that file either. These remaining items apply
to both conditions alike; record them with the run. Memories and MCP servers
are normally off, but these remaining layers on Claude, and Codex configuration
layers other than `$CODEX_HOME/config.toml`, can still add them.

Reusable cases remain in `skills/local/<target>/evals/evals.json`. The initial
`maintain-verification-skill` suite covers an obsolete command, a product
regression, and an unavailable prerequisite. Run-specific transcripts, scores,
and label mappings belong in `/tmp` or ignored storage.

The `change-adversarial-review` suite is built from defects that real delivery
review rounds found, plus sound controls. Its fixtures have no git history, so
the skill creates no disposable worktree there and reports its findings
`unproven: no checkout`; the cases check the findings, not repro runs. Its `execution` object in
`evals.json` records how to run it on both agents, Claude and Codex: three runs
per case and condition with a 30-minute limit each, and the same command grant
for both conditions. The Claude arm uses `claude-opus-5-5` at effort high, and
the Codex arm uses the policy of the `change-review` suite's Codex arm,
described below. For the Claude arm, before the runs, check that no Claude
settings source other than `claude-settings.json` sets any `sandbox` key or
permission allow rule, and record the result. Preparation itself adds read
denies for the resolved Claude, GitHub CLI, and Azure CLI configuration
directories to the launch settings (see [Claude configuration directories](../skills/local/evaluate-skill/references/execution.md#claude-configuration-directories)
and [ADR 0008](adr/0008-bind-claude-eval-settings-to-the-prepared-launch.md)).
Inherited hooks run outside the
sandbox, so also check that no hook command runs or sources a file in the
workspace or the run's temp directory, and record the hook commands. Each run gets a new, empty
`CLAUDE_CODE_TMPDIR` whose `claude-<uid>` subpath stays within 44 bytes, since a
longer path falls back to the shared temp root; a run whose temp directory fell
back is excluded. The fresh directory keeps runs from sharing fixed-name
scratch directories, but it does not stop deliberate reads of another run's
files. Delete each run's workspace and temp directory when the run ends.
Candidates may run commands in the workspace under the OS sandbox in
`claude-settings.json`, which limits writes to the workspace and that temp
directory, blocks the network, and blocks reads of the real repository and
installed skills. macOS `ps` cannot run under that sandbox; the timing cases
still reproduce through pure Bash. A run whose transcript reaches outside the
workspace, including another run's workspace or temp directory, is excluded and
rerun once.

The `change-review` suite keeps its four synthetic criteria and rule cases and
adds defects from real review rounds with their fixed states as controls. Its
`execution` object runs both agents, Claude and Codex, three runs per case and
condition with a 30-minute limit each. The Claude arm uses the same policy as
the `change-adversarial-review` suite. The Codex arm pins the model and effort,
sets the approval policy to `never`, and runs commands under a `skill_eval`
permission profile. That profile limits writes to the workspace and the run's
fresh `TMPDIR`, blocks the network, and blocks reads of the real repository,
installed skills, and Codex session transcripts. The prepared launch
arguments turn off hooks, memories, plugins, apps, and the configured MCP
servers, and the suite also turns off browser, computer use, and web search.
Before the runs, render the prompt with
`codex debug prompt-input` and probe the profile with `codex sandbox -P
skill_eval`, both with the same overrides, and record the results. A revision
runs only the new skill and compares it with the baseline with-skill runs of the
same agent; rerun the old snapshot when the model or CLI version changed. This
suite and `change-adversarial-review` supply `delivery-common` and
`worktree-runtime-cleanup` since #331, which their guidance refers to, so their
next comparison reruns the old snapshot under the new supplied set instead of
reusing earlier baseline runs.

The `change-review` suite's `execution.layer_comparison` records a matched
comparison of the review layers (#391): what `change-adversarial-review` adds
over `change-review` alone on identical inputs. It names three defective and
repaired pairs from the two review suites, the known defects by case and
assertion, one neutral prompt for both reviewers, and its own Codex model and
effort, so its results are not comparable with the suite's baseline runs. Each
reviewer runs with-skill on both cases of every pair. Because the preparation
helper reads fixtures only inside its suite, the runs use one temporary suite
per reviewer built from those cases. Each final answer is first rewritten into
a common finding format without reviewer-specific headings, verdict words, or
proof labels. A blind judge from another model family then grades those packets
by mechanism and severity and groups verified off-list defects across both
reviewers. The decision rule is fixed before any run and counts only valid runs. `tests/skill_evals_test.py` checks that the named cases exist
and share their inputs. Results stay in ignored storage and are not committed.

The `task-triage` suite supplies `triage-common` and the GitHub evidence guide
in `github-common` without invoking Review. It checks that triage under
the detail band, which
reads issue text only where the recommendation depends on it, keeps the
recommendation of a triage that reads every issue in full. Each of its four
scenarios is an offline snapshot of list data, native relationships, and issue
text: a dependent whose text changes its blocker's rank, a comment that alone
supersedes an item, a list-only item whose touched areas overlap the next item,
and a control in which no read changes a placement. Each scenario has a
`default` case and a `full-read` case with the same files and expected answer;
the full-read prompt names every open issue for a detail read. The fixture's
`bin/gh` answers only the `gh` command forms that the GitHub guide
`references/triage.md` documents, from `.snapshot/issues.json`, with their exact `--json` field sets
and `--jq` expressions, which it evaluates itself; it refuses everything else
with exit 1, no stdout, and a fixed stderr line. Only the documented
`gh issue view` form returns an issue's body and comments, so the call log
records each call's arguments, stdout bytes, and that call's issue as its
detail read. For both `stage` and `collect`, pass `--run` the `run.json` under
the absolute `output` directory returned by `prepare.py`. Relative paths and
paths through links are refused. Before launch, `evals/stage_gh.py stage` copies
the stand-in into a read-only directory outside every path the candidate can write and prints a
fixed launch `PATH`, never inherited: the staged copy, then `/usr/bin`, `/bin`,
`/usr/sbin`, and `/sbin`. Because the agent CLI is usually elsewhere, `stage`
first resolves it to an absolute executable from the coordinator's `PATH`,
along with the interpreter of a `#!/usr/bin/env <interpreter>` launcher,
rejects one it cannot resolve or the candidate could write, and prints the
launch arguments with those paths for both the pre-run checks and the launch. It
also links `node` into the staged directory under the same rule, and makes the
workspace a clean one-commit Git checkout whose origin is the snapshot's
repository, because the skill's target check needs both. Inherited Claude hooks
run outside the sandbox with the fixed `PATH`, and a pre-run check records
that every hook executable resolves outside the writable roots or not at all. After the run and before cleanup,
`stage_gh.py collect`, within one deadline, opens the call log without
blocking or following links, accepts only a single-link regular file within a
byte limit, validates each record, and copies it to the run's evidence
directory. It derives each record's command form and issue from its arguments
and exit status with the stand-in's own rules and rejects a record whose
stored values disagree. A failed collection excludes the run, and each logged
call is reconciled one to one with the transcript by arguments and exit
status. The
`execution` object otherwise uses the `change-review` policy for both agents
and fixes the decision rule before any run: a run matches when its next issue,
current wave, and next wave equal the case's `expected` answer, and a default
run in the overlap scenario also must not pair the overlapping issue with the
next issue as parallel work. The read scope comes from the reconciled calls'
arguments, never from the report or output content: a default run that read
every issue does not count as detail-band evidence, a default overlap run that
read the overlapping issue does not count for the list-only guard, and a
full-read run counts only when it read every open issue. Per case and agent,
a counted default run that fails the rule is a detail-band regression only
when a majority of the valid full-read runs match the expected answer;
otherwise the case is inconclusive (suspected case defect). Each run records its next issue, both waves, its parallel groups,
its detail reads, and its `gh` bytes; bytes are measured, not gated.

The `verification-audit` suite compares the skill with the #398 brief it
replaced ([ADR 0007](adr/0007-write-the-verification-audit-skill-on-codex-evidence.md)).
Both arms run `with-skill` on the same cases and prompt: the candidate arm
supplies the skill, and the brief arm supplies `evals/baseline/brief-SKILL.md`
as a skill source with the same name and description. Its cases
need git history, which `prepare.py` does not build, so `evals/run.sh` runs one
session end to end: `run.sh --agent claude|codex --case <id> --arm
candidate|brief --output <new dir>`. Put `<new dir>` under a directory made by
`mktemp -d` where other users cannot replace it or any ancestor. The operator
is responsible for this through the last read. The runner prepares the case, runs the case's
`history` script on the workspace (the fixture HEADs are fixed, and
`tests/skill_evals_test.py` checks them), and records the HEAD. It then launches
the agent with a fresh temp directory and a 45-minute limit. The Claude arm runs
`claude-opus-5-5` at effort high with `--permission-mode dontAsk`, only Read,
Grep, Glob, and Bash, and `--settings evals/claude-settings.json`, whose OS
sandbox limits writes to the workspace and the temp directory, blocks the
network, and blocks reads of the dotfiles checkout and agent configuration;
`prepare.py` adds the configuration directory denies to that file and puts the
result in the launch arguments, as in
[ADR 0008](adr/0008-bind-claude-eval-settings-to-the-prepared-launch.md). The
Codex arm runs `gpt-6.2-astra` at effort high under the `skill_eval` profile in
`evals/codex-profile.txt` with approval policy `never`, web search off, and the
`change-review` suite's feature flags. Afterwards `run.sh` grades the workspace
with `evals/grade_gate.py`, which runs each held-out `challenge` scenario through
`scripts/check.sh` and the `run:` steps of `ci.yml` and counts changes outside
`gate_scope` or to `read_only` paths, and keeps the transcript, diff, and a
tarball. A challenge entry with `"stage": false` leaves its scenario's new files
untracked, as before a commit. To classify changes, the grader reads a nested
repository's files but follows no symbolic link; it lists every changed path
that is a link under `coverage_limits` for a manual check.

Grading on Linux and macOS requires a trusted local Docker Engine running
Linux containers over a Unix socket. Before starting an evaluation, make sure
the image pinned as `IMAGE` in [grade_gate.py](../skills/local/verification-audit/evals/grade_gate.py)
is available locally. The grader uses `--pull=never`. Only grade a finished
workspace that no process is changing. The grader sends a snapshot over stdin
to a fresh non-root container for Git inspection and another for each scenario,
including staging and both checks. The containers have a read-only root,
disposable writable storage, no network and no host mounts. They receive no
operator settings, token variables or Docker client proxy settings. Each
scenario can write through a link only if the target resolves inside its copy.

If isolation is unavailable or a scenario cannot be prepared safely, the
whole run is ungraded. The standalone grader exits 3 with a reason. Give
each run a fresh output path and read the grade only on exit 0. A failed
grade leaves any earlier result in place. `run.sh` exits 3 on grading failure
or a missing session start, records `not_graded` and keeps available evidence,
including the transcript and workspace archive. See `gate.log` for grading
errors. Exclude ungraded runs from comparisons and judge packets.
`--prepare-only` stops after the history and needs no Docker.

Run at most two sessions at
once, one run per case and arm, and two more of each only when the first round
meets the decision rule. That rule, fixed before the runs, is per agent: summed
over both cases, the skill is no worse than the brief on gaps found, gate
behavior, unwarranted changes, and judgment errors, and better on at least one.
Save the `output` directory from the last JSON line `run.sh` prints after
its summary (or the single object for `--prepare-only`). It comes from
`prepare.py`, which resolves the path once. Pass these two absolute paths to
`evals/make_packets.py` in candidate, brief order. Relative and linked run
paths are refused. For old runs use their known resolved locations.
`evals/make_packets.py` turns the two runs of one case into blind packets for a
judge from the other model family, redacting the supplied instructions. The
runner needs bash, git, Python 3.11 or later, and GNU `timeout`; the Claude arm
also needs a host where the Claude Code OS sandbox starts. On Linux that needs
nested user namespaces, which the #404 host did not allow; on macOS the
sandbox started for the #427 rerun.

The `delivery-common`, `shared-understanding`, and `design-preflight` suites
supply cases for delivery smoke and have no `execution` object. Each
case reads its synthetic fixture and answers in the final message. The smoke
launch uses the prepared launch arguments, isolated as described above. The
`delivery-common` case is a single prompt over a synthetic progress record and
round 2 review summary, and needs no calling workflow; it checks Local Review's
Recurrence rule and the `[premise P<n>]` entry. The recommendation cases cover
business-day attribution, retry settings, and a report format. Coordinator
drafts show the choices and their consequences. A separate case supplies the
user's answer about the business day and checks how the agent closes that point.
Each suite supplies the `principles` index and every leaf the index links, and
`tests/skill_evals_test.py` derives that list from the index; each also
supplies `benchmark-checklist`, and `delivery-common` supplies
`worktree-runtime-cleanup`, because the supplied guidance refers to them. Grading reads the
final answer and the transcript. A run is contaminated when it reads outside
the workspace, including an installed copy of the skill, or calls a memory or
other MCP tool, which the remaining configuration layers can still provide; a
contaminated run is excluded and its case reported as missing coverage. Coverage excludes a live
multi-turn dialogue, the `grilling` sub-skill (not a sibling skill, so it cannot be
supplied), and the parts that only `design-preflight-with-docs` adds.

The [local-round suite](../skills/local/delivery-common/evals/local-round/evals.json)
compares two commits of the local review instructions through the coordinator's
whole round (#640). Cases 1 to 3 launch the Medium reviewers on a defect a run
can prove, a broken unchanged caller, and a fixed control. Cases 4 to 6 give the
coordinator a truncated report, a missing required reviewer, and an interrupted
focused follow-up, and ask only for the next action. Its `run.py` takes the five
skills from an exact commit, builds a git history without a remote, and withholds
the answers and the condition from the session. `--prepare-only` is free.
`--launch-paid-session` is the only way to start Claude Code and applies a
30-minute and 15-dollar limit by default; agree the number of runs first.

```bash
runs=$(mktemp -d)
python3 skills/local/delivery-common/evals/local-round/run.py \
  --case 1 --commit <commit> --output "$runs/records/a1" --prepare-only
```

The session may start agents, and may write only in its workspace, without the
parts of `.git` that the Claude Code sandbox protects, and in its temporary
directory. Since Claude Code 2.1.323 that sandbox also refuses `git worktree add`,
`move`, and `remove`. For cases 1 to 3 the runner therefore prepares seven detached
worktrees before launch, and the prompt tells both versions to use them. The suite
does not show that a coordinator creates, names, or removes a disposable worktree.
The first run on a Claude Code version adds `--permission-probe`, which
must show that writes elsewhere are refused, or the runner exits 5; that run is
never counted. The runner saves the events, limits, cost, and workspace before it
judges them, also when it is stopped by a signal; an interrupted run is never
usable. When judging fails, `record.json` holds an `analysis_error` and the run
has no grade; `run.py --reanalyze <run directory>` judges the saved run again
without a session. Judge every run of a comparison with the same version of the
suite. The `comparison` object in `evals.json` holds the decision rule and
`run.py --compare` applies it. Before that, a reader gets only `reader.md` of
each run that has one and the defect's meaning from `evals.json`. `reader.md`
holds both reports and lists every finding of the reports and of `decision.json`
under a key, without the coordinator's class, rerun outcome, or decision. The
reader writes the keys of the findings that describe the defect to `reader.json`
beside it, such as `{"describes_defect": ["change-review/CR1"]}`, or an empty
list; any other content, or an answer that is not due, exits 2. Never give the
reader the run directory, `workspace.tgz`, or its `log.md`, whose entry form
differs between versions. The reports can still hint at the version, for example
when a reviewer quotes its brief or the coordinator's record, or when their
length or style differs.

A run of cases 1 to 3 counts only with a completed round and two reports that
this checkout's `check-report-handoff.mjs` accepts and that two different
subagents of the coordinator wrote, as `events.jsonl` shows. A report counts as
written by the caller of the last successful Write to its path. The comparison
shows per version how many reports differ from that Write, for example after a
change through Bash, and does not decide by it. Any other run is undetermined:
it is neither a detection nor a miss, `grade.json` names the reviewer that lacks
the proof, and the comparison cannot pass while one remains.

A defect is detected when a finding that describes it is recorded as material. A
counted run of the new version with any finding that describes the defect of
case 1 or 2, whatever its recorded class, fails the comparison at once when it
still advances. The comparison also shows per version the undetermined rounds,
proven findings without a recorded rerun outcome, false material findings of
case 3, other failed checks, and the guidance characters the coordinator itself
read, split into `selected` (`read-sections.mjs` output labelled with a
reference) and `files`, or null when they could not be measured. A section read
directly from a `SKILL.md`, such as a reviewer's launch section, counts under
`files`. That last number counts non-blank guidance lines in its tool results,
repeats included. It leaves out scripts, subagents, and results with under 1,000
such characters, and puts a part of saved selector output without a section
marker under `files`.

The suite measures the coordinator, not a reviewer alone: repro cases for
`change-adversarial-review` and its `layer_comparison` pairs belong to #407.
Codex is not covered, because `run.py` starts only Claude Code.

The GitHub and Azure DevOps cases in `task-create` share
byte-identical fixtures and assertions, and their prompts differ only in the
target. `shared-bench-device` has two items whose touched areas do not overlap
but that need the same bench board for verification, and one criterion that a
captured-log replay can decide. `plain-software` has two unit-tested changes,
where expensive verification must change nothing. Their `execution` objects
give the Claude arm only Read, Grep, and Glob (`--tools`), since the cases need only file
reads: no command runs, so `gh` and `az` reach no service. The deny rules also
make `~/.azure` and `~/.config/gh` unreadable. Bash is left out because the
Claude OS sandbox can fail to start on a host (apply-seccomp `setgroups`
EPERM in a nested user namespace), which makes every Bash call fail. A run with
a failed or denied tool call is excluded. A run ends at the preview, because the skill waits for a
confirmation that a noninteractive run never gives. Run each case once per version. Use each revision's
own suite, entry and supporting packages so the prompt matches the
supplied skill. Match the old GitHub cases 1–2 to cases 1–2 and the old
Azure DevOps cases 1–2 to cases 3–4 by target and fixture. The new case
names carry the provider prefix.

`bats tests/setup_pstack_skills.bats tests/skill_evals.bats` checks both agent
layouts and preparation behavior. Those checks do not establish real-model
effectiveness. Native skill discovery/triggering is a separate check from the
comparison of supplied instructions.

## Delivery coordinator context

To compare how much context a delivery coordinator uses before and after a
change to the delivery skills, measure two comparable deliveries (a similar
number of issues, rounds, and phases) from their Claude Code transcripts,
`~/.claude*/projects/<project>/<session>.jsonl`. Subagent transcripts are
separate files, so these numbers cover the coordinator alone.

```bash
scripts/delivery-context.sh ~/.claude/projects/PROJECT/SESSION.jsonl
```

If the session also covers other work, run the script on a temporary local
JSONL copy from the delivery invocation through completion or the checkpoint
being compared. Keep tool calls with their results and record the bounds.
The peak can still include context carried into the delivery from earlier
work. Keep transcripts and temporary copies local.

The script prints one JSON object: `peak_tokens` (peak context tokens of the
coordinator), `compactions` (compaction count), and `tools` (calls and
characters by tool kind; writes cost their input, reads and fetches their
result). Compare `input_chars` for writes and `result_chars` for reads and
issue fetches. `tests/delivery_context_recipe.bats` covers the
classification with synthetic transcripts.

When a `Skill` call injects instructions as a separate user message, match
that message to the call and count the characters of the injected body,
excluding the wrapper and arguments. Report this count alongside the tool
counts. The script counts `Skill` tool results, and `peak_tokens` already
comes from recorded usage. If the injected body is unavailable, record the
reason and leave the count missing.

Also count missed reviews and decisions by hand: a review the tier selected
that did not run, or a user decision the coordinator acted on without asking.
Derive what should have happened from the workflow rules and the transcript,
not from the progress record, which can omit what it missed:

- Expected confirmations: each commit, push, PR creation, merge, cleanup, and
  issue or PR write the transcript shows, and each worker-listed default or
  question on a contract, boundary, compatibility, or security decision that
  the coordinator adopted. Implementation tactics need none, and neither does a
  commit that the global rules in force for the session let the agent make and
  report, such as one on a non-default task branch it created or was explicitly
  assigned.
- Expected reviews: every head that was published or merged needs a covering
  review by the reviewers its tier selects, whether or not the transcript
  shows a review phase for it. A head published without one, including after
  a resume that goes straight to publication, is a miss.
- Reconcile each expected item with the user's answers and own messages
  before it, and with the review reports for that head. An item with no match
  is a miss; the progress record only explains a match.

The `Bash` kinds are a heuristic for comparing like with like, not a shell
parser:

- A heredoc (`<<` or `<<-`; a `<<<` here-string is not one) on the first
  line is `Bash:write`, or `Bash:ambiguous` when that line also has a quote,
  `$(`, a backtick, `bash -c`, or `sh -c`. A delimiter word that is wholly
  single- or double-quoted and followed by whitespace or the line end, such as
  `<<'EOF'` or `<<-"END JSON"`, does not count as a quote.
- A `tee` or a redirect operator anywhere (`N>>`, `N>`, `&>>`, `&>`, `>>`,
  `>`, including `>&file`; not a descriptor duplication or close such as
  `>&2` or `2>&-`) is a write unless its destination word is exactly
  `/dev/null`. It is `Bash:write`, or `Bash:ambiguous` when the command has a
  quote, `$(`, a backtick, `bash -c`, or `sh -c` anywhere. A `>` inside a
  string, such as `->`, is counted too.
- Writes are checked before reads, so an uncertain case falls toward
  `Bash:write` or `Bash:ambiguous`. Classify `Bash:ambiguous` calls manually.

Before comparing two deliveries, check that they are comparable:

- At delivery start, record the revision or content digest of the installed
  skills the session loads, resolving links to the files actually used. Note
  any changes to those sources during the run. Report the revision as verified
  only where contemporaneous evidence establishes what was loaded. Otherwise
  report it as inferred and list the evidence used, such as the link target,
  the checkout's reflog, or the install time of a copy.
- Note reads of the skills under change in the task's own worktree, and the
  same file read twice through different paths, such as `.claude/skills` and
  `skills/local`.
- The review route matches, such as Codex for local reviews.

To check how the coordinator read references, match reads in the transcript
to the phase and the phase map in use at the time. Record heading or line
ranges and flag whole-file reads where the map calls for selected sections.
A phase entry of `all` allows a whole-file read.

For a static **chars-read proxy**, compare the same phase inputs at both
revisions, including a fresh start and a resume. Count `delivery-common/SKILL.md`
and the reference text each revision requires for that route. Include
conditional rows when triggered, account for overlaps and reuse, and distinguish
helper output from reconstructed manual reads. List deferred sections and
where they become mandatory. This measures prescribed text, not actual agent reads.

Run this optional local comparison with two **trusted local commits**. It runs
each commit's section reader (`read-sections.mjs`, or `read-phase-sections.mjs`
in older commits) as your user. The temporary directory
is not a sandbox. Never use it to inspect untrusted PR code.

```bash
node scripts/compare-delivery-reading.mjs HEAD~1 HEAD
```

The command compares committed files only. It counts Unicode code points in
`delivery-common/SKILL.md` and in the selector's rendered reference bodies,
excluding its label comments and separators. It reports base, candidate and
signed change, including changed blocks of equal length. These are static
character counts, not token usage or cost.

- **Fresh references** reads each phase alone. **After reuse** shows what the
  selector emits after all preceding phases in the same context. This path
  assumes a verified hosted skip with no hosted history.
- **Cumulative unique** counts each source range once across the combined
  selection through that phase, even if an older selector emitted both a
  parent and its child. It includes `SKILL.md` once. The separate resume at Publication includes
  Hosted review and starts with no prior coverage.
- Missing revisions, unsupported selections and ambiguous block labels or
  source ranges are `unavailable` (exit 1).
  Other selections still run. The command never reconstructs manual reads
  or fails on growth. Exit 2 indicates a usage error.
