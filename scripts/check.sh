#!/usr/bin/env bash
# Run the routine verification gates, one entry point for local use and CI.
#
# Usage: scripts/check.sh [--list | GATE... [-- ARGS...]]
#
# With no GATE, every gate runs in the order --list prints. Each gate calls its
# existing implementation, so CI steps and the pre-commit hook share it. A gate
# whose tool is missing fails with the tool's name; no gate is skipped. Every
# selected gate runs even after one fails, then a summary line per gate
# follows. The exit status is a single gate's own status, otherwise 1 when any
# gate failed. ARGS after -- go to the bats gate alone. Usage errors exit 2.
set -uo pipefail

gates=(skills-build shell node bats)

usage() {
  printf 'usage: scripts/check.sh [--list | GATE... [-- ARGS...]]\ngates: %s\n' "${gates[*]}" >&2
  exit 2
}

gate_tool() {
  case "$1" in
    skills-build | node) printf 'npm' ;;
    shell) printf 'shellcheck' ;;
    bats) printf 'bats' ;;
  esac
}

run_gate() {
  local gate="$1"
  shift
  case "${gate}" in
    skills-build) scripts/check-skills-build.sh ;;
    shell) scripts/check-shell.sh ;;
    node) npm --prefix setup test ;;
    bats) bats "$@" tests ;;
  esac
}

selected=()
extra=()
separator=0
while (($# > 0)); do
  case "$1" in
    --list)
      (($# == 1 && ${#selected[@]} == 0)) || usage
      printf '%s\n' "${gates[@]}"
      exit 0
      ;;
    --)
      shift
      extra=("$@")
      separator=1
      break
      ;;
    *)
      known=0
      for gate in "${gates[@]}"; do
        [[ "$1" == "${gate}" ]] && known=1
      done
      ((known)) || usage
      selected+=("$1")
      ;;
  esac
  shift
done

if ((separator)) && [[ ${#selected[@]} -ne 1 || "${selected[0]}" != bats ]]; then
  printf 'check: -- needs the bats gate alone before it\n' >&2
  usage
fi
if ((${#selected[@]} == 0)); then
  selected=("${gates[@]}")
fi

case "$(uname -s 2>/dev/null || printf unknown)" in
  MINGW* | MSYS* | CYGWIN*)
    printf 'check: run the native Windows checks in docs/testing.md instead\n' >&2
    exit 1
    ;;
esac

repo_root="$(git rev-parse --show-toplevel)" || exit 1
cd "${repo_root}" || exit 1

summary=()
status=0
for gate in "${selected[@]}"; do
  tool="$(gate_tool "${gate}")"
  printf '==> check: %s\n' "${gate}"
  if ! command -v "${tool}" >/dev/null 2>&1; then
    printf 'check: %s: %s is not installed; install it and rerun.\n' "${gate}" "${tool}" >&2
    gate_status=127
  else
    run_gate "${gate}" ${extra[@]+"${extra[@]}"}
    gate_status=$?
  fi
  if ((gate_status == 0)); then
    summary+=("check: ${gate}: ok")
  else
    summary+=("check: ${gate}: FAILED (exit ${gate_status})")
    status=1
  fi
done

printf '%s\n' "${summary[@]}"
if ((${#selected[@]} == 1)); then
  exit "${gate_status}"
fi
exit "${status}"
