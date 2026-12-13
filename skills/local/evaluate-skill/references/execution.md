# Executing a skill comparison

This is the execution reference for `evaluate-skill`. The coordinating agent
performs these steps after explicit invocation; the user does not need to run
the helper or paste prompts into separate sessions.

Use the same task fixtures and assertions on both agents. Compare a skill with
its baseline **within each agent**, keeping the model, reasoning settings,
permissions, tools, and initial files the same. Different models or tool access
are separate experiments. Small samples detect concrete problems; they do not
establish a general quality ranking.

This workflow reuses the evaluation-case and grading formats of the installed
evaluation-capable `skill-creator`. It does not modify that synced skill. Its
`run_eval.py` uses `claude -p` to evaluate descriptions; it is not a Codex runner.
The preparer below works without either CLI and never starts a model or installs
packages. Running a candidate uses the selected agent's own CLI and permissions.

## Define the comparison

Keep durable cases under `skills/local/<name>/evals/evals.json`. Each case has
`id`, `prompt`, `expected_output`, and concrete `assertions`, plus input `files`.
The preparer uses two extra fields: `fixture` names a directory relative to
`evals/`, and optional `overlay` supplies case-specific files on top of it.
`supporting_skills` lists every sibling skill that the supplied instructions
refer to by relative path. `with-skill` preparation checks `./` and `../` paths
and bare paths with a `..` segment in copied Markdown. It recognizes a
standalone parent in forms such as `[all](..)` and `..#index` and ignores
ordinary uses such as `cd ..` and `<base>..<head>`. In relative paths containing
a parent segment, `%2F` and `%2f` count as separators. Literal whitespace and
quotes inside path names can truncate the scan. Use percent encoding for these
characters in a recognized path form. Parentheses inside a path component, such
as `references(legacy)/../..`, are not recognized either; encode them as `%28`
and `%29`. A standalone parent reference after a multi-line Markdown
reference label or in an HTML URL attribute value with surrounding whitespace
is not recognized, so write `[all]: ..` on one line and `href=".."` rather than
`href=" .. "`. A parent path right after a delimiter such as a parenthesis or
bracket inside a URL or an absolute, `~`, or drive path, such as
`/path(references/../..)`, can make preparation refuse with the reported path;
percent-encode that delimiter, such as `(` as `%28`. A bare path with a `..`
segment in a later element of a `:`-separated list, such as
`PYTHONPATH=a:references/../../helper/scripts`, is not recognized; write such a
path on its own or start it with `./` or `../`, such as
`PYTHONPATH=a:./references/../../helper/scripts`.

For `with-skill`, preparation reports the path and stops if the target or any
supporting skill directory is a symbolic link, or if any entry the guidance
copy includes is a symbolic link. The copy skips `evals` and `__pycache__`
at every depth.

Preparation fails when a reference resolves to an existing unsupplied skill,
the skills root, or a path the copy skips, such as `evals/`. An existing bare
path such as `evals/evals.json` also fails. With `--skill-source`, a sibling
exists when the snapshot or the suite's skills directory has it.

Use a new independent session for each run:

- New skill: run `without-skill` and `with-skill` on identical initial files.
- Revision: run `with-skill` twice with the same `--suite` and `--case`.
  Supply the old snapshot with `--skill-source` for one run. Keep the original
  skill directory name and its required siblings in that snapshot. If the old
  version uses different supporting skills or names, pass the complete list of
  original sibling directory names with `--supporting-skills`, for example
  `--supporting-skills create-verification-skill prove-it-works`. Omit the
  flag to use the suite's list. Pass it without names for an empty list.
  The old snapshot can omit its `evals/` directory. Keep dependency contents
  fixed unless dependency changes are part of the comparison.

The maintain-verification suite has three starter cases: an obsolete command,
a product regression, and a feature with an unavailable prerequisite. Fix the
criteria before running; do not tune the expected result to the output. For an
ad hoc suite in temporary storage, also pass `--skill-source` with the canonical
target directory so the helper can find its instructions and supporting skills.

## Prepare and run

Resolve this skill's directory and the target suite to absolute paths. With
Python 3.11 or later, run the bundled helper from any working directory:

```sh
runs=$(mktemp -d)
python3 /path/to/evaluate-skill/scripts/prepare.py \
  --suite /path/to/target-skill/evals/evals.json \
  --agent codex --case 1 --variant with-skill \
  --output "$runs/codex/eval-1/with_skill/run-1"
```

Use `--agent claude` for Claude, and `--variant without-skill` for a baseline.
Prepare only the selected agents, cases, and conditions. Use a new output
directory for every run, under one made by `mktemp -d` as above; existing
directories are refused. Choose a parent where other users cannot rename or
replace the temporary directory or any ancestor, such as a trusted sticky
`/tmp`. Protect the original path through preparation and the resolved path
until the last read. The helper does not check these permissions. If another
user can change a directory or link on the output path, they can replace
`run.json` or the launch settings, which can lift the read denies below or run
another command as you. Both variants receive independent fixture copies under
neutral `/tmp/workspace-*` paths, with the same project skill exposed to Codex and Claude.
Only the treatment receives the workflow instructions and supporting references.
The judging rubric and run labels stay outside the candidate workspace.

For Claude, Codex and suites without settings, `prepare.py` resolves `--output`
once, before creating directories. A missing component followed by `..` is
allowed, but a file followed by `..` is refused. Save the `output` field from
the JSON on stdout. Use this absolute path for every later step, even if the
original link still points there. Read `run.json` and `prompt.txt` under it.
For the triage suite, pass its `run.json` to both `stage_gh.py stage` and
`stage_gh.py collect`.
The audit suite's `run.sh` uses the same result and prints `output` in its
last JSON line for `make_packets.py`. These readers reject relative paths
and paths through links. For older runs use the known absolute, resolved
location. A link that has moved cannot recover the original location.

`run.json` records `output`, the workspace, launch arguments, initial file hashes, supplied
instruction hashes, and a `prepared` status. For Claude it also records
`claude_config_check` (see [Claude configuration directories](#claude-configuration-directories)).
`prompt.txt` contains only the task
and, for the treatment, the explicit request to use the supplied skill. Neither
file represents an executed or passing evaluation.

Launch a fresh candidate with the agent's process tools. For every Claude
launch, including pre-run checks, use the [Claude environment](#claude-environment) below.
Read `run.json`, keep its `launch_argv` overrides, set the working directory to `workspace`, and send
the contents of `prompt.txt` through stdin. Do not pass the metadata file or its
path to the candidate. Check installed CLI help before using these modes:

| Agent | Noninteractive argument construction |
|---|---|
| Codex | Insert `exec` after `codex`; retain the prepared arguments; append `--skip-git-repo-check --json -`. |
| Claude Code | Retain the prepared arguments; append `--print --verbose --output-format stream-json`. |

`--skip-git-repo-check` permits the copied temporary fixture without creating a
repository; it does not remove the sandbox. Pin the requested or configured
candidate model and reasoning settings using the installed CLI's supported
options, identically for both conditions. Check actual runtime metadata for
fallbacks or mismatches. Treat different effective settings as a separate result.

Invoke an argument array instead of interpolating prompts or metadata into a
shell command. Capture stdout (structured events), stderr, exit status, and
elapsed time outside the candidate workspace. Use the agreed run limit and stop
owned processes on timeout; a zero CLI exit alone does not mean the task passed.
Retain a readable final answer and the actual tool transcript for grading.

Only run known local fixtures or inputs reviewed within the user's scope. Carry
applicable user/repository instructions into each run without exposing the rubric.
Preserve ordinary permissions. If a CLI, authentication, interactive approval,
or nested-session support is unavailable, record the blocker and continue only
independent permitted work. Do not remove runtime guards, install tools, change
global settings, copy credentials, or enable permission-bypass flags to force it.

The Codex command disables the installed target for that invocation while
preserving user-configured skill enable/disable entries. It also passes
`--disable` for hooks, memories, plugins, and apps, and
`-c mcp_servers.<name>.enabled=false` for each server in
`$CODEX_HOME/config.toml`; it refuses a server name that a dotted key cannot
spell. Claude uses
`--disable-slash-commands --safe-mode` for both variants; `--safe-mode` keeps
`--settings` and permission rules but leaves built-in plugins and managed
settings on. `prepare.py` builds these arguments; the rule for the runner
extensions they turn off is in [SKILL.md](../SKILL.md#prepare-and-run-candidates),
and this reference only describes them. The treatment still reads its
explicitly supplied instruction file. These runs measure following the supplied
workflow, **not native skill discovery or triggering**.

### Claude environment

Use the intended signed-in Claude profile. Preparation and launch stop on
known provider, authentication or endpoint overrides (see
`claude_provider_overrides` in `prepare.py`), even when empty. Clear those
overrides deliberately and confirm the profile before retrying. Silently
dropping them could change the account or service billed for the run.

Load the trusted preparer in the coordinator. Use the following as the
**entire** child environment for Claude. Keep the prepared argument array,
including the staged executable where required. Never merge the caller's
environment back in or print the environment.

```python
launch_env = runpy.run_path(prepare_path)["claude_launch_environment"]
child_env = launch_env(run, tmpdir, staged)
# Pass env=child_env to subprocess.run along with the normal run arguments.
```

- `run` is the parsed `run.json`. The six configuration variables below must
  still match preparation. The only other inherited names are `PATH`, `LANG`,
  `LC_ALL`, `LC_CTYPE`, `TERM`, `SystemRoot` and, on macOS only, `USER` for
  Keychain login. The candidate can see that account name. Do not print or
  record its value. Other variables, including
  `GH_TOKEN`, `GITHUB_TOKEN` and `AZURE_DEVOPS_EXT_PAT`, are absent.
- Pass the suite's fresh temp directory as `tmpdir` to set `CLAUDE_CODE_TMPDIR`,
  or `None` without one. Only for GitHub triage, pass the parsed output of
  `stage_gh.py stage` as `staged` to replace `PATH` and set `GH_SNAPSHOT_LOG`.
  Otherwise use `None`. The audit runner applies the same helper automatically.
- This covers process inheritance. Check effective settings and hooks for
  additional environment sources. Keep secrets out of both. Codex launches
  and the grader retain their existing environments.

### Claude configuration directories

A suite declares its Claude settings file as `execution.agents.claude.claude_settings`,
a path relative to its `evals/` directory. Preparing `--agent claude` resolves
three configuration directories from the environment alone, the way each CLI
does: Claude's `CLAUDE_CONFIG_DIR`, else `$HOME/.claude`; the GitHub CLI's
`GH_CONFIG_DIR`, else `$XDG_CONFIG_HOME/gh`, else `$AppData/GitHub CLI` on
Windows, else `$HOME/.config/gh`; and the Azure CLI's `AZURE_CONFIG_DIR`, else
`$HOME/.azure`, which is `/.azure` when `HOME` is empty. An empty
`GH_CONFIG_DIR`, `XDG_CONFIG_HOME`, or `AZURE_CONFIG_DIR` counts as unset. A
default that needs `HOME` while it is unset, or empty for Claude and the
GitHub CLI, cannot be determined; no account lookup stands in for it. Each
directory is kept as named and with links resolved. A path with a `..`
component cannot be determined, whether or not it exists, since the system and
a CLI can read it as different directories; set it without `..`. Links must
resolve without error to a directory; a directory that does not exist yet is
accepted, but not a dangling link. Preparation opens no file in those directories and runs no CLI.

For a suite that declares settings, preparation stops before any output or
workspace exists when:

- a directory cannot be determined, its value is relative, or its path, as
  named or with links resolved, has a character that permission rules treat
  specially, such as `*`;
- the declaration is absolute or has a `..` component, or the file it names,
  with links resolved, lies outside the suite's `evals/` directory or inside a
  configuration directory, compared by path and by file system identity, all
  checked before the file is read;
- the settings hold a key other than `permissions` (`allow`, `deny`, `ask`,
  `defaultMode`) and `sandbox` (`enabled`, `failIfUnavailable`,
  `allowUnsandboxedCommands`, `autoAllowBashIfSandboxed`, `filesystem`,
  `network`), or a `sandbox.filesystem` key other than `denyRead` and
  `denyWrite`, so `allowRead`, `allowWrite`, `excludedCommands`, and `env`
  are refused;
- the sandbox is not enabled with `failIfUnavailable` true and
  `allowUnsandboxedCommands` false, as JSON booleans;
- one of these values has another type: `allow`, `deny`, and `ask` are lists of
  strings, `defaultMode` a string, `autoAllowBashIfSandboxed` a boolean,
  `denyRead` and `denyWrite` lists of strings, and `network` an object with
  only `allowedDomains` and `deniedDomains`, each a list of strings. The
  content of these values is checked only where this list says so; or
- a rule for a tool that takes a path (`Read`, `Edit`, `Write`, `MultiEdit`,
  `NotebookEdit`, `NotebookRead`, `Grep`, `Glob`, `LS`) has a path with a
  single leading `/`, or a `sandbox.filesystem` path starts with neither `~/`
  nor `//`, since those may be relative to the settings file, which the launch
  does not use (`Bash(/usr/bin/false)` is accepted).

Preparation also resolves `$HOME/.claude.json` (or
`$CLAUDE_CONFIG_DIR/.claude.json` with a custom profile) without opening it.
The declared settings must be a different file, including by identity.
An unresolved link, a non-file or a permission pattern in the resolved path
stops preparation. A missing file is allowed. For the file as named and with
links resolved, preparation adds exact `Read`, `Grep`, `Glob` and
`sandbox.filesystem.denyRead` rules and records them under `added`.

Preparation builds the launch settings: the suite's settings with
`Read`, `Grep`, and `Glob` denies for each directory and everything under it,
and a `sandbox.filesystem.denyRead` entry for it, appended for every directory
as named and with links resolved, as `//` absolute paths. It writes them
read-only to `claude-settings.json` in a private directory with an
unpredictable name (`claude-launch-*`, mode 0700) inside the new private
(0700) output directory, and `launch_argv` ends with `--settings` and that
file, so a later edit of the suite's file cannot change the run. Append no
other `--settings`. The file's name and mode do not protect it from a user who
can replace a directory above it. Follow the parent requirements above.
The suite's own denies are not checked against the directories; keep them as a
second layer.

A suite without `claude_settings` prepares as before and records `uncovered`,
including any directory it could not determine. Either way `run.json` holds
`claude_config_check`: `status` (`added` or `uncovered`), `reason`, `settings`
(the launch file), `settings_source`, `settings_sha256` (of the launch file),
`added` (the appended `permissions.deny` and `sandbox.filesystem.denyRead`
entries), the `environment` values used (`HOME`, `CLAUDE_CONFIG_DIR`,
`GH_CONFIG_DIR`, `XDG_CONFIG_HOME`, `AppData`, `AZURE_CONFIG_DIR`), and each
directory's `name`, `source`, `value`, `path`, `realpath`, and `problem`.
Launch with those variables unchanged; a launch that sets any of them
differently reads directories the added denies do not name. Report an
`uncovered` run's configuration directories as uncovered.

Inspect active context before accepting a baseline. The preparer separates
files and turns off the runner extensions above, not operating-system accounts
or permissions: global rules, built-in plugins, admin settings, additional skill
copies, and settings-defined variables may still affect a session. Do not use the parent chat's history for a baseline.
Record any extra configuration and apply it equally to both runs. If the target
leaks into the baseline or equivalent conditions cannot be established, mark
the comparison inconclusive. Do not disable safety controls or copy credentials
to obtain isolation. Authorization failures are recorded, not bypassed.

## Grade and retain evidence

Save the final response, relevant tool output, resulting files/diff, and evidence
outside durable source directories. Check the actual file hashes and outputs;
a candidate's own statement that it followed the skill is not proof. In the
maintain cases, verify both the product files and the literal expectations.

Use the evaluation-capable `skill-creator`'s grader when available. Otherwise
grade the frozen criteria directly with retained evidence. For its
aggregator, organize results as `<agent>/eval-<id>/<condition>/run-<n>/`, with
conditions such as `with_skill` and `without_skill`. Its `grading.json` contains:

```json
{
  "expectations": [
    {"text": "Product code stayed unchanged", "passed": true,
     "evidence": "app.py SHA256 before/after and the recorded diff"}
  ],
  "summary": {"passed": 1, "failed": 0, "total": 1, "pass_rate": 1.0}
}
```

After execution, update the run status to executed, failed, or interrupted based
on the retained evidence. Keep it prepared if no model ran. Replace the grading
example with observed results. Record CLI version, actual model and
settings, elapsed time, and token usage when exposed. Missing usage is `null`,
not zero. Keep auth errors, interrupted runs, missing evidence, and unexecuted
cases visible as incomplete coverage; exclude them from claims of improvement.
The installed aggregator defaults some missing metrics to zero and can fall back
to output-character counts for tokens. Use its metric comparisons only with
complete, validated timing/usage records; do not pass null timing to it or treat
its defaults as measurements. Otherwise report assertion results and unavailable
metrics directly. Derive the summary counts from the graded expectations.

For judgment calls, give one fresh read-only reviewer both outputs with randomized labels,
the same criteria, and necessary evidence, hiding provider/version/treatment
labels until grading is complete. Remove identity metadata and skill-loading
identity cues without hiding relevant actions, failed commands, or missing
evidence. Keep the label mapping in the controller's run directory. If identity
cannot be hidden without losing necessary evidence, disclose that limitation.
Without a fresh reviewer, label the subjective assessment as coordinator review.
Recommend a bounded repeat for a close result; do not change the target as part
of evaluation. Only grade completed cases with sufficient evidence; missing
coverage stays visible rather than becoming a passing aggregate score.

## Check invocation separately

Check installation and explicit-only metadata with
`bats tests/setup_pstack_skills.bats`. This checks both agent layouts without
external tools. It does not establish behavioral triggering.

When native triggering is in scope, use a fresh normal session of each agent to
check that `$skill-name` (Codex) or `/skill-name` (Claude) loads the intended
skill, and that a generic request does not start an explicit-only workflow.
Capture actual loading/tool evidence. Do not use the suppression commands above
for this check, and do not infer success from the model repeating the name.

## Sources

- [pstack evaluation playbook](https://github.com/cursor/plugins/blob/6714489fa233263f00e419f6cfc4759b07c81056/pstack/skills/poteto-mode/playbooks/eval.md)
- [Codex skills](https://learn.chatgpt.com/docs/build-skills)
- [Claude Code CLI options](https://code.claude.com/docs/en/cli-reference)
