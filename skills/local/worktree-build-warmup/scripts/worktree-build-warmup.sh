#!/usr/bin/env bash
# worktree-build-warmup engine v1
#
# Warm a new linked git worktree with build outputs from the project's main
# worktree, as listed in worktree-build-warmup.conf beside this script.
#
# Usage: run from the root of a new linked worktree, with no arguments:
#   scripts/worktree-build-warmup.sh
#
# Opt out: WORKTREE_BUILD_WARMUP=off (also 0 or false).
#
# Config lines (# starts a comment):
#   copy-dir <relative-path> [lock=<pattern-inside-it>]... [measured-on=<platform>,...]
# A lock pattern may use * for one path segment, such as */.cargo-lock; the
# entry is skipped while any matching file is open. A platform is
# <os>-<arch>, such as darwin-arm64 or linux-x86_64.
#
# Output: one line per entry, then a summary line:
#   worktree-build-warmup: <kind> <name>: <copied|skipped|failed> (<detail>)
# Exit status: 0 for every runtime outcome; 2 for an invalid config or when
# not run inside a linked worktree, before any change.
# The engine never overwrites or deletes: an entry whose target exists is
# skipped. A CMake build directory (one holding CMakeCache.txt) is never
# copied. The engine creates each target owner-only holding the empty file
# .worktree-build-warmup-incomplete and removes it last; a target that still
# holds it is an interrupted or running copy, reported as failed and left for
# the user to remove.
set -uo pipefail
# Expand unquoted words and globs with the defaults, whatever shell options or
# GLOBIGNORE the caller exported. Also undo an exported errexit (a nonzero
# helper status would end the run without a result), keyword (local x=y would
# become an environment assignment), and POSIX mode (macOS bash 3.2 rejects
# process substitution in it; this runs before bash reads that line), and
# CDPATH (cd to a relative path could leave the script's directory).
set +e +f +k +o posix
shopt -u failglob nullglob nocaseglob nocasematch dotglob extglob
shopt -u globstar 2>/dev/null || true # bash 4 and later
unset GLOBIGNORE CDPATH

prefix="worktree-build-warmup"

die() {
  printf '%s: error: %s\n' "${prefix}" "$1" >&2
  exit 2
}

case "${WORKTREE_BUILD_WARMUP:-}" in
  off | 0 | false)
    printf '%s: skipped (WORKTREE_BUILD_WARMUP=%s)\n' "${prefix}" "${WORKTREE_BUILD_WARMUP}"
    exit 0
    ;;
esac

platform() {
  local os arch
  os="$(uname -s | tr '[:upper:]' '[:lower:]')"
  case "${os}" in
    mingw* | msys* | cygwin*) os="windows" ;;
  esac
  arch="$(uname -m)"
  case "${arch}" in
    aarch64) arch="arm64" ;;
    amd64) arch="x86_64" ;;
  esac
  printf '%s-%s' "${os}" "${arch}"
}

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
config="${script_dir}/worktree-build-warmup.conf"
[[ -f "${config}" ]] || die "config not found: ${config}"

root="$(git rev-parse --show-toplevel 2>/dev/null)" || die "not inside a git worktree"
root="$(cd "${root}" && pwd -P)"
git_dir="$(cd "${root}" && cd "$(git rev-parse --git-dir)" && pwd -P)"
common_dir="$(cd "${root}" && cd "$(git rev-parse --git-common-dir)" && pwd -P)"
[[ "${git_dir}" != "${common_dir}" ]] || die "not a linked worktree: ${root}"
main="$(git worktree list --porcelain | sed -n '1s/^worktree //p')"
[[ -n "${main}" && -d "${main}" ]] || die "main worktree not found"
main="$(cd "${main}" && pwd -P)"

path_re='^[A-Za-z0-9._@+-][A-Za-z0-9._@+/-]*$'

# Parse and validate every line before acting.
kinds=()
names=()
opts=()
line_no=0
while IFS= read -r line || [[ -n "${line}" ]]; do
  line_no=$((line_no + 1))
  line="${line%%#*}"
  read -r -a fields <<<"${line}"
  ((${#fields[@]} == 0)) && continue
  kind="${fields[0]}"
  name="${fields[1]:-}"
  [[ -n "${name}" ]] || die "line ${line_no}: missing name"
  case "${kind}" in
    copy-dir)
      [[ "${name}" =~ ${path_re} && "${name}" != */ ]] || die "line ${line_no}: invalid path: ${name}"
      [[ "/${name}/" != */../* && "/${name}/" != */./* && "${name}" != "." ]] || die "line ${line_no}: path must stay inside the worktree: ${name}"
      [[ "${name}" != .git && "${name}" != .git/* ]] || die "line ${line_no}: path must not be inside .git"
      ;;
    *)
      die "line ${line_no}: unknown kind: ${kind}"
      ;;
  esac
  opt=""
  for field in "${fields[@]:2}"; do
    case "${field}" in
      measured-on=*)
        [[ "${field#measured-on=}" =~ ^[a-z0-9_]+-[a-z0-9_]+(,[a-z0-9_]+-[a-z0-9_]+)*$ ]] || die "line ${line_no}: invalid ${field}"
        ;;
      lock=*)
        lock="${field#lock=}"
        [[ "${lock//\*/x}" =~ ${path_re} && "/${lock}/" != */../* && "/${lock}/" != */./* ]] || die "line ${line_no}: invalid ${field}"
        ;;
      *)
        die "line ${line_no}: unknown option: ${field}"
        ;;
    esac
    opt+="${field} "
  done
  kinds+=("${kind}")
  names+=("${name}")
  opts+=("${opt}")
done <"${config}"

host="$(platform)"
copied=0
skipped=0
failed=0

marker=".worktree-build-warmup-incomplete"

options() { # options <opts> <key>: every value of key, one per line
  local fields field
  # read splits without pathname expansion, so a lock pattern stays a pattern.
  read -r -a fields <<<"$1"
  ((${#fields[@]} > 0)) || return 0 # macOS bash 3.2 rejects an empty "${fields[@]}" under set -u
  for field in "${fields[@]}"; do
    [[ "${field}" == "$2="* ]] && printf '%s\n' "${field#"$2="}"
  done
}

measured() { # measured <opts>
  local list
  list="$(options "$1" measured-on | head -n 1)"
  if [[ -z "${list}" ]]; then
    printf 'unmeasured'
  elif [[ ",${list}," == *",${host},"* ]]; then
    printf 'measured on %s' "${host}"
  else
    printf 'unmeasured on %s' "${host}"
  fi
}

report() { # report <kind> <name> <status> <detail>
  printf '%s: %s %s: %s (%s)\n' "${prefix}" "$1" "$2" "$3" "$4"
  case "$3" in
    copied) copied=$((copied + 1)) ;;
    skipped) skipped=$((skipped + 1)) ;;
    failed) failed=$((failed + 1)) ;;
  esac
}

symlinked() { # symlinked <base> <relative-path>: 0 when an existing component is a link
  local p="$1" part parts
  IFS=/ read -r -a parts <<<"$2"
  for part in "${parts[@]}"; do
    p="${p}/${part}"
    [[ -L "${p}" ]] && return 0
    [[ -e "${p}" ]] || return 1
  done
  return 1
}

locks_held() { # locks_held <src> <opts>: 0 held, 1 free, 2 cannot check
  local pattern files=() file
  while IFS= read -r pattern; do
    [[ -n "${pattern}" ]] || continue
    for file in "$1"/${pattern}; do
      [[ -f "${file}" ]] && files+=("${file}")
    done
  done < <(options "$2" lock)
  ((${#files[@]} > 0)) || return 1
  command -v lsof >/dev/null 2>&1 || return 2
  # lsof fails when any named file is not open, so ask about each one.
  for file in "${files[@]}"; do
    lsof -t -- "${file}" >/dev/null 2>&1 && return 0
  done
  return 1
}

copy_tree() { # copy_tree <src> <dst>: copy the contents of src into dst
  # Sets method on success; on failure sets reason and cause (the tool's error) and returns 1.
  local err listing clone_err
  case "${host}" in
    darwin-*)
      if clone_err="$(cp -c -R -p "$1/." "$2/" 2>&1)"; then
        method="clone"
        return 0
      fi
      # Fall back only while the target holds just the marker; never copy over
      # the clone's output or into a target that lost its marker.
      # The clone's diagnostic follows the cause of every failure below.
      if ! listing="$(LC_ALL=C find "$2" -mindepth 1 -maxdepth 1 ! -name "${marker}" -print -quit 2>&1)"; then
        reason="cannot list target"
        cause="${listing}"$'\n'"${clone_err}"
        return 1
      fi
      if [[ -n "${listing}" ]] || [[ ! -e "$2/${marker}" && ! -L "$2/${marker}" ]]; then
        reason="copy error"
        cause="${clone_err}"
        return 1
      fi
      method="full copy"
      err="$(cp -R -p "$1/." "$2/" 2>&1)" && return 0
      err+=$'\n'"${clone_err}"
      ;;
    linux-*)
      method="reflink=auto"
      err="$(cp -a --reflink=auto "$1/." "$2/" 2>&1)" && return 0
      ;;
    *)
      method="full copy"
      err="$(cp -R -p "$1/." "$2/" 2>&1)" && return 0
      ;;
  esac
  reason="copy error"
  cause="${err}"
  return 1
}

first_line() { # first_line <text>: its first non-empty line
  local line
  while IFS= read -r line; do
    line="${line%$'\r'}"
    [[ -n "${line}" ]] && { printf '%s' "${line}"; return; }
  done <<<"$1"
}

quote() { # quote <path>: the path in POSIX single quotes
  printf "'%s'" "${1//\'/\'\\\'\'}"
}

removal() { # removal <target>: advice that ends a failed detail asking for removal
  local q
  q="$(quote "$1")"
  printf 'make sure no warmup is running, then run chmod -R u+rwX %s && rm -rf %s and rerun' "${q}" "${q}"
}

mode_of() { # mode_of <path>: octal permission bits
  stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"
}

report_existing() { # report_existing <path> <target>: failed when marked, else skipped
  if [[ -e "$2/${marker}" || -L "$2/${marker}" ]]; then
    report copy-dir "$1" failed "interrupted or in-progress copy; $(removal "$2")"
  else
    report copy-dir "$1" skipped "target exists"
  fi
}

copy_dir() { # copy_dir <path> <opts>
  local src="${main}/$1" dst="${root}/$1" parent expected method mode reason cause held
  local remove
  remove="$(removal "${dst}")"
  if symlinked "${root}" "$1"; then
    report copy-dir "$1" skipped "target path has a symbolic link"
    return
  fi
  # A marked target is reported before any source check can return early.
  if [[ -e "${dst}" ]]; then
    report_existing "$1" "${dst}"
    return
  fi
  if symlinked "${main}" "$1"; then
    report copy-dir "$1" skipped "source path has a symbolic link"
    return
  fi
  if [[ ! -d "${src}" ]]; then
    report copy-dir "$1" skipped "no source directory in ${main}"
    return
  fi
  if [[ -e "${src}/CMakeCache.txt" ]]; then
    # CMake records absolute source and build paths, so a copy fails to configure.
    report copy-dir "$1" skipped "CMake build directory; use a shared compiler cache"
    return
  fi
  locks_held "${src}" "$2"
  case $? in
    0) report copy-dir "$1" skipped "source build in progress: a lock file is open"; return ;;
    2) report copy-dir "$1" skipped "cannot check lock files: lsof not found"; return ;;
  esac
  # A name that differs from the marker only in ASCII case is the marker on a
  # case-insensitive target, so it is refused on every platform. find prints
  # raw names, and LC_ALL=C limits -iname to ASCII case.
  if ! held="$(LC_ALL=C find "${src}" -mindepth 1 -maxdepth 1 -iname "${marker}" -print -quit 2>&1)"; then
    printf '%s\n' "${held}" >&2
    report copy-dir "$1" failed "cannot list source: $(first_line "${held}")"
    return
  fi
  if [[ -n "${held}" ]]; then
    report copy-dir "$1" failed "source holds ${held##*/}"
    return
  fi
  parent="$(dirname "${dst}")"
  mkdir -p "${parent}" || { report copy-dir "$1" failed "cannot create parent directory"; return; }
  expected="${root}"
  [[ "$(dirname "$1")" == "." ]] || expected="${root}/$(dirname "$1")"
  if [[ "$(cd "${parent}" && pwd -P)" != "${expected}" ]]; then
    report copy-dir "$1" skipped "target parent resolves outside the worktree"
    return
  fi
  # mkdir is exclusive, so the new target is this run's own; noclobber then
  # creates the marker only if nothing is there. The marker goes in first and
  # comes out last.
  if ! mkdir -m 700 "${dst}" 2>/dev/null; then
    if [[ -e "${dst}/${marker}" || -L "${dst}/${marker}" ]]; then
      # Another run owns this target and may still be copying it.
      report copy-dir "$1" failed "another warmup is copying this target; rerun after it finishes"
    elif [[ -e "${dst}" || -L "${dst}" ]]; then
      report copy-dir "$1" skipped "target appeared during copy"
    else
      report copy-dir "$1" failed "cannot create target"
    fi
    return
  fi
  if ! (set -C && : >"${dst}/${marker}") 2>/dev/null; then
    if [[ -e "${dst}/${marker}" || -L "${dst}/${marker}" ]]; then
      report_existing "$1" "${dst}"
    else
      report copy-dir "$1" failed "cannot create marker; ${remove}"
    fi
    return
  fi
  if ! copy_tree "${src}" "${dst}"; then
    [[ -z "${cause}" ]] || printf '%s\n' "${cause}" >&2
    cause="$(first_line "${cause}")"
    report copy-dir "$1" failed "${reason}${cause:+: ${cause}}; ${remove}"
    return
  fi
  # cp -p may have given the target the source's mode; keep it writable until
  # the marker is gone, then apply that mode.
  if ! chmod 700 "${dst}" || ! rm "${dst:?}/${marker}"; then
    report copy-dir "$1" failed "cannot remove marker; ${remove}"
    return
  fi
  if ! mode="$(mode_of "${src}")" || ! chmod "${mode}" "${dst}"; then
    report copy-dir "$1" failed "cannot restore target mode; chmod ${root}/$1 to match ${src}"
    return
  fi
  report copy-dir "$1" copied "${method}, $(measured "$2")"
}

i=0
# A counter loop, because macOS /bin/bash 3.2 rejects an empty "${array[@]}" under set -u.
while ((i < ${#kinds[@]})); do
  case "${kinds[i]}" in
    copy-dir) copy_dir "${names[i]}" "${opts[i]}" ;;
  esac
  i=$((i + 1))
done

printf '%s: done (%d copied, %d skipped, %d failed)\n' \
  "${prefix}" "${copied}" "${skipped}" "${failed}"
exit 0
