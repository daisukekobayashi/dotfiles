---
status: accepted
---

# Build Claude eval launch settings that deny the configuration directories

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

- **Construct, do not verify.** `prepare.py --agent claude` reads the settings
  the suite declares as `execution.agents.claude.claude_settings` and appends,
  for each of the Claude, GitHub CLI, and Azure CLI configuration directories,
  `Read`, `Grep`, and `Glob` denies and a `sandbox.filesystem.denyRead` entry,
  for the directory as named and with links resolved, as `//` absolute paths.
  A first design instead checked that the suite's own denies already covered
  every directory. Two review rounds found that each such check had to emulate
  Claude's rule and sandbox semantics and each CLI's resolution, and each
  emulation diverged somewhere new; appending the resolved paths needs neither.
  The suites keep their own denies as a second layer.
- **Resolve fail-closed.** The directories come from the environment alone,
  the way each CLI resolves them, with links resolved from the joined path,
  not a normalized one. A default that needs `HOME` while it is unset, or
  empty for Claude and the GitHub CLI, is undeterminable rather than replaced
  by an account lookup; the Azure CLI's `expanduser` gives `/.azure` for an
  empty `HOME`, and that is what is denied. Resolution never raises, so even a
  suite without settings records what it found.
- **Refuse what would need modelling.** A suite with settings stops before any
  output or workspace exists when a directory is undeterminable; when the
  declaration is absolute, has a `..` component, or, with links resolved,
  leaves the suite's `evals/` directory or enters a configuration directory,
  checked before the file is read; when the settings hold any key beyond a
  fixed set of `permissions` and `sandbox` keys, including
  `sandbox.filesystem.allowRead` and `allowWrite`, `excludedCommands`, and
  `env`, which could reopen or move what the added denies close; when the
  sandbox is not enabled, fail-closed, and without unsandboxed commands; and
  when a rule of a tool that takes a path, or a sandbox path, may be relative
  to the settings file, since the launch does not use that file. Rules of
  tools that take no path, such as `Bash(/usr/bin/false)`, are kept.
- **One private file for the launch.** `prepare.py` writes the launch settings
  read-only into a private directory with an unpredictable name made by
  `tempfile.mkdtemp` inside the new private output directory, ends
  `launch_argv` with `--settings` and that file, and records its SHA-256;
  launchers append no other `--settings`. Pointing at the suite's file would
  let an edit between preparation and launch change the run, and a fixed name
  would let anything that can replace the output path swap the file.
  `verification-audit` declares its settings in `evals.json` like the other
  suites instead of passing them from `run.sh`.
- **Record.** `run.json` holds `claude_config_check`: status (`added` or
  `uncovered`), reason, the launch file and its source and SHA-256, the added
  entries, the environment values used, and each directory with its source,
  value, path, real path, and problem. A suite without settings prepares as
  before and records `uncovered`. Launches keep those variables unchanged;
  that is documented, not enforced.

## Considered Options

- **Record the settings path in `run.json` and let launchers keep appending
  `--settings`.** Smaller now, but nothing would stop a launch from passing a
  file other than the one checked.
- **A separate check script listed in each suite's `pre_run_checks`.** It runs
  only when a coordinator follows the list, and each suite would repeat it.
- **Check the suite's own denies against the directories.** The first design.
  It needs a model of Claude's deny, allow, and sandbox semantics and of each
  CLI's resolution, and two review rounds found new divergences in each.
- **Only record `uncovered` and let the coordinator decide.** It does not stop
  a launch that exposes a configuration directory.
- **A new `prepare.py --claude-settings` flag for `run.sh`.** It adds a second
  way to name the settings and a precedence rule between the two.
- **Have `prepare.py` emit the launch environment for launchers to apply.** No
  current launcher changes these variables, so this adds a contract to
  `run.sh` and `stage_gh.py` without a case it would catch.

## Consequences

- Preparing a Claude run fails only when a directory is undeterminable or the
  settings use something refused above; the fix is in the environment or the
  suite's settings, not a new deny root.
- Suites that allow `Bash` also deny `~/.claude-envs`, `~/.azure`, and
  `~/.config/gh` in their own settings, as a second layer.
- The launch covers configuration directories only. `~/.claude.json` when
  `CLAUDE_CONFIG_DIR` is unset, and tokens passed in environment variables,
  stay follow-ups.
