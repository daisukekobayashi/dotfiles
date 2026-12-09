#!/usr/bin/env bash
# Run ShellCheck on every tracked shell file, so a new script needs no list edit.
#
# A tracked regular file is a shell file when its path ends in .sh, .bash, or
# .bats, or its first line is a sh or bash shebang or a
# `# shellcheck shell=sh|bash` directive. Eval fixtures under
# skills/**/evals/files/ are review inputs that may be defective on purpose,
# so they are skipped. The exit status is ShellCheck's.
set -euo pipefail

if ! command -v shellcheck >/dev/null 2>&1; then
  printf 'check-shell: shellcheck is not installed; install it (mise, Homebrew, or apt) and rerun.\n' >&2
  exit 127
fi

repo_root="$(git rev-parse --show-toplevel)"
cd "${repo_root}"

shebang='^#![[:space:]]*[^[:space:]]*[/[:space:]](env[[:space:]]+)?(ba)?sh([[:space:]]|$)'
directive='^#[[:space:]]*shellcheck[[:space:]]+shell=(ba)?sh([[:space:]]|$)'

files=()
while IFS= read -r -d '' file; do
  case "${file}" in
    skills/*/evals/files/*) continue ;;
  esac
  if [[ ! -f "${file}" || -L "${file}" ]]; then
    continue
  fi
  case "${file}" in
    *.sh | *.bash | *.bats)
      files+=("${file}")
      continue
      ;;
  esac
  first_line=""
  IFS= read -r first_line <"${file}" || true
  first_line="${first_line%$'\r'}"
  if [[ "${first_line}" =~ ${shebang} || "${first_line}" =~ ${directive} ]]; then
    files+=("${file}")
  fi
done < <(git ls-files -z)

if ((${#files[@]} == 0)); then
  printf 'check-shell: no tracked shell files found\n' >&2
  exit 1
fi

shellcheck -S warning "${files[@]}"
