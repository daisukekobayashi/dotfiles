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
  the way each CLI resolves them. A path with a `..` component is
  undeterminable, whether or not it exists: the system follows a link before
  `..` while a CLI may drop the pair as text, and refusing it avoids keeping
  two readings of one path. A default that needs `HOME` while it is unset, or
  empty for Claude and the GitHub CLI, is undeterminable rather than replaced
  by an account lookup; the Azure CLI's `expanduser` gives `/.azure` for an
  empty `HOME`, and that is what is denied. Links are resolved strictly: a
  link loop, a directory that cannot be searched, a file in place of a
  directory, or any other error makes the directory undeterminable, and only a
  missing tail is tolerated. Errors are
  recorded, not raised, so even a suite without settings records what it found.
- **Refuse what would need modelling.** A suite with settings stops before any
  output or workspace exists when a directory is undeterminable; when the
  declaration is absolute, has a `..` component, or, with links resolved,
  leaves the suite's `evals/` directory or enters a configuration directory,
  checked before the file is read, by path and by file system identity, since
  two spellings can name one directory; when the settings hold any key beyond a
  fixed set of `permissions` and `sandbox` keys, including
  `sandbox.filesystem.allowRead` and `allowWrite`, `excludedCommands`, and
  `env`, which could reopen or move what the added denies close; when the
  sandbox is not enabled, fail-closed, and without unsandboxed commands; when
  an accepted key's value has another JSON type than `execution.md` lists, or
  `sandbox.network` holds anything but `allowedDomains` and `deniedDomains`; and
  when a rule of a tool that takes a path, or a sandbox path, may be relative
  to the settings file, since the launch does not use that file. Rules of
  tools that take no path, such as `Bash(/usr/bin/false)`, are kept.
- **One private file for the launch.** `prepare.py` writes the launch settings
  read-only into a private directory inside the new private output directory, ends
  `launch_argv` with `--settings` and that file, and records its SHA-256;
  launchers append no other `--settings`. Pointing at the suite's file would
  let an edit between preparation and launch change the run.
  `verification-audit` declares its settings in `evals.json` like the other
  suites instead of passing them from `run.sh`.
- **Resolve the output once (#438).** For every agent and suite, `prepare.py`
  returns the absolute directory as `output` and records it in `run.json`.
  The launcher and independent readers use this value even if a link on the
  original path later changes. `run.sh` passes it to the operator in JSON.
  `make_packets.py` and `stage_gh.py` reject relative and linked run paths.
- **Leave parent protection to the operator.** `prepare.py` creates missing
  parents with mode 0755 and the output with mode 0700. It does not check
  permissions on existing parents.
- **Record.** `run.json` holds `claude_config_check`: status (`added` or
  `uncovered`), reason, the launch file and its source and SHA-256, the added
  entries, the environment values used, and each directory with its source,
  value, path, real path, and problem. A suite without settings prepares as
  before and records `uncovered`.
- **Protect the profile file (#439).** The default `~/.claude.json` sits
  outside `~/.claude`. A custom profile's `$CLAUDE_CONFIG_DIR/.claude.json`
  may link outside the directory. Add exact read denies for the file as
  named and with links resolved, recording both in the existing added
  entries. Check file identity before reading the suite settings so an
  alias cannot cause preparation to open the profile.
- **Build the child environment at launch (#439).** All Claude evaluation
  launches use the same [allowlist](../../skills/local/evaluate-skill/references/execution.md#claude-environment).
  Keep the configuration variables unchanged and accept run-specific values
  only from the coordinator. Stop on known provider or authentication
  overrides so filtering cannot silently redirect a run to another account.
  Use a signed-in profile. On macOS, pass `USER` for Keychain lookup.
  The candidate can see the account name, so keep it out of logs and
  run metadata. Keep Codex and grading unchanged.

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
- **Refuse an output location that another user could replace.** An earlier
  design checked ownership and modes along the output path in `prepare.py`.
  `prepare.py`, `run.sh`, and later readers such as `make_packets.py` each open
  the path themselves, so one check in `prepare.py` cannot cover them.
  Sharing a resolved path still cannot prevent replacement at that path.
- **Move only the launch settings to a safe place, or pass them inline in the
  arguments.** `run.json`, which names the launch, would stay replaceable, and
  inline settings show the configuration paths in the process list.
- **A new `prepare.py --claude-settings` flag for `run.sh`.** It adds a second
  way to name the settings and a precedence rule between the two.
- **Remove only known tokens.** This would pass new and custom token
  variables to candidates. Building the environment in memory at launch
  also avoids writing a copy of the caller's environment into `run.json`.

## Consequences

- Prepare again if configuration variables change. Operators relying on
  environment-only authentication must first configure the intended profile.
- If another user can change a directory or link on the output path, they can
  replace `run.json` or the launch settings, which can lift the read deny or
  run another command as the operator. `run.json` was replaceable before this
  change too. Use `mktemp -d` where other users cannot rename or replace the
  temporary directory or any ancestor, as in a trusted sticky `/tmp`.
  Protect the input path through preparation and the resolved path until
  the last reader finishes.
- Suites that allow `Bash` also deny `~/.claude-envs`, `~/.azure`, and
  `~/.config/gh` in their own settings, as a second layer.
- The allowlist controls what the process inherits. Settings or hooks
  can supply additional values after startup. Inspect them separately.
