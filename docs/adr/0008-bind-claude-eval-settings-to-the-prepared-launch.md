---
status: accepted
---

# Check Claude eval settings against the configuration directories and bind them to the prepared launch

[日本語](0008-bind-claude-eval-settings-to-the-prepared-launch.ja.md)

## Context

Several eval suites run Claude candidates with `Read`, `Grep`, and `Glob`
allowed without a path limit, some with `Bash` as well, under a suite
`claude-settings.json` that denies reads of fixed home paths. The #424 security
review (PR #428, deferred candidate SECD1) found that nothing checked those
denies against where the credentials actually are: a launcher whose
`CLAUDE_CONFIG_DIR`, `GH_CONFIG_DIR`, `XDG_CONFIG_HOME`, or `AZURE_CONFIG_DIR`
points elsewhere exposes that directory, and the transcript check runs only
after a tool result has entered the session.
[#432](https://github.com/daisukekobayashi/dotfiles/issues/432) asks for a
check before launch. Before it, `evaluate-skill`'s `prepare.py` built a launch
without `--settings`, and each suite's policy, or `verification-audit`'s
`run.sh`, appended `--settings` with its own path, so the file a check read
and the file a launch used came from two places.

## Decision

- **Where the check runs.** `prepare.py --agent claude` reads the settings the
  suite declares as `execution.agents.claude.claude_settings`, resolves the
  Claude, GitHub CLI, and Azure CLI configuration directories from the
  environment the way each CLI does, and stops before any output or workspace
  exists when one is not covered. Every Claude preparation, including
  `run.sh`'s, goes through it. The check opens no file in those directories
  and runs no CLI. The declaration must be relative and, with links resolved,
  stay inside the suite's `evals/` directory and outside every configuration
  directory; that is checked before the file is read. A directory that cannot
  be determined, such as the GitHub CLI's default without `HOME`, stops a
  suite with settings.
- **What covers a directory.** The directory as named and with symbolic links
  resolved must both lie under a root denied by a `Read`, `Grep`, and `Glob`
  rule and by `sandbox.filesystem.denyRead` with the sandbox on. Only `~/` and
  `//` roots count; Claude reads a single leading `/` relative to the settings
  file. A `sandbox.filesystem.allowRead` entry inside or above a directory
  stops preparation, since it can reopen what the deny closed.
- **One source for the launch.** When the check passes, `prepare.py` writes
  the exact bytes it checked to a read-only `claude-settings.json` in the new,
  private (0700) output directory, ends `launch_argv` with `--settings` and
  that copy, and records its SHA-256; launchers append no other `--settings`.
  Pointing at the suite's file instead would let an edit between preparation
  and launch change the run while `run.json` still says `covered`. Because the
  copy moves the settings file, paths that may be relative to it are refused. `verification-audit` declares its
  settings in `evals.json` like the other suites instead of passing them from
  `run.sh`.
- **Record.** `run.json` holds `claude_config_check`: status, reason, settings,
  the environment values used, and each directory with its source, path, and
  real path. A suite without settings prepares as before and records
  `uncovered`, with any directory it could not determine and why. Launches
  keep those variables unchanged; that is documented, not enforced.

## Considered Options

- **Record the settings path in `run.json` and let launchers keep appending
  `--settings`.** Smaller now, but nothing would stop a launch from passing a
  file other than the one checked.
- **A separate check script listed in each suite's `pre_run_checks`.** It runs
  only when a coordinator follows the list, and each suite would repeat it.
- **Only record `uncovered` and let the coordinator decide.** It does not stop
  a launch that exposes a configuration directory.
- **A new `prepare.py --claude-settings` flag for `run.sh`.** It adds a second
  way to name the settings and a precedence rule between the two.
- **Have `prepare.py` emit the launch environment for launchers to apply.** No
  current launcher changes these variables, so this adds a contract to
  `run.sh` and `stage_gh.py` without a case it would catch.

## Consequences

- Preparing a Claude run fails until its settings deny every resolved
  configuration directory; the fix is a root in the suite's settings, not a
  changed environment.
- Suites that allow `Bash` now also deny `~/.claude-envs`, `~/.azure`, and
  `~/.config/gh`.
- The check covers configuration directories only. `~/.claude.json` when
  `CLAUDE_CONFIG_DIR` is unset, and tokens passed in environment variables, stay
  follow-ups.
