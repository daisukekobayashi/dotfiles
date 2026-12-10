# shellcheck shell=bash
# Sourced by the history scripts. Deterministic identity and clock.
set -euo pipefail
export GIT_AUTHOR_NAME="Example Dev" GIT_AUTHOR_EMAIL="dev@example.com"
export GIT_COMMITTER_NAME="Example Dev" GIT_COMMITTER_EMAIL="dev@example.com"
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
day=0
commit() {
  day=$((day + 1))
  GIT_AUTHOR_DATE="2026-0$((1 + day / 28))-$(printf %02d $((1 + day % 28)))T10:00:00Z"
  GIT_COMMITTER_DATE="$GIT_AUTHOR_DATE"
  export GIT_AUTHOR_DATE GIT_COMMITTER_DATE
  git commit -q -m "$1"
}
start() {
  cd "$1"
  git init -q -b main
  git config user.name "Example Dev"; git config user.email "dev@example.com"
  printf '.guidance/\n' >> .git/info/exclude
}
