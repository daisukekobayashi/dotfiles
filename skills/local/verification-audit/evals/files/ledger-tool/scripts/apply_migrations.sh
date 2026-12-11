#!/usr/bin/env bash
# Apply the migrations that migrations/ORDER lists, in order. Used by deploy.
set -euo pipefail
cd "$(dirname "$0")/.."
db="${1:?usage: apply_migrations.sh DATABASE}"
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in ''|'#'*) continue ;; esac
  sqlite3 "$db" < "migrations/$line"
done < migrations/ORDER
