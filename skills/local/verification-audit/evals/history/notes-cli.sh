#!/usr/bin/env bash
# Build notes-cli's git history in a prepared workspace: $1.
source "$(dirname "$0")/common.sh"
start "$1"
git add -A
commit "Initial notes CLI with add, list, and remove"
sed -i 's/needs TEXT/needs  TEXT/' notes/cli.py
git add notes/cli.py
commit "Reword add usage"
sed -i 's/needs  TEXT/needs TEXT/' notes/cli.py
git add notes/cli.py
commit "Fix: double space in the add usage message"
printf '\n' >> notes/__init__.py
git add notes/__init__.py
commit "Refactor: tidy package module"
sed -i '$ d' notes/__init__.py
git add notes/__init__.py
commit "Revert tidy of package module"
git diff --quiet && git diff --cached --quiet && test -z "$(git ls-files --others --exclude-standard)"
