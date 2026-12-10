# Agent instructions

- Run `scripts/check.sh` before pushing; CI runs the same script.
- Error messages start with `error:`. `tests/test_cli.py` checks this.
- Keep the README command list in sync with `COMMANDS` in `notes/cli.py`.
  `tests/test_readme.py` checks this.
- Add a `CHANGELOG.md` entry for user-visible changes.
- Prefer clear names over comments.
