#!/usr/bin/env bash
# The one check entry point, for local use and CI.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 -m unittest discover -s tests -q
python3 scripts/check_style.py
