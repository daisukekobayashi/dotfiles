#!/usr/bin/env bash
# Local checks: run before pushing.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 -m unittest discover -s tests -q
python3 scripts/check_style.py
