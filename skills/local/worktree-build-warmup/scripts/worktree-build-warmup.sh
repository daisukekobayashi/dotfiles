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
#   copy-dir <relative-path> [lock=<path-inside-it>] [measured-on=<platform>,...]
#   copy-volume <compose-volume-key> image=<local-image> [measured-on=<platform>,...]
#   shared-cache <command> [measured-on=<platform>,...]
# A platform is <os>-<arch>, such as darwin-arm64 or linux-x86_64.
#
# Output: one line per entry, then a summary line:
#   worktree-build-warmup: <kind> <name>: <copied|shared|skipped|failed> (<detail>)
# Exit status: 0 for every runtime outcome; 2 for an invalid config or when
# not run inside a linked worktree, before any change.
# Copies never overwrite: an entry whose target exists is skipped. A CMake
# build directory (one holding CMakeCache.txt) is never copied.
set -uo pipefail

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
git_dir="$(cd "${root}" && cd "$(git rev-parse --git-dir)" && pwd -P)"
common_dir="$(cd "${root}" && cd "$(git rev-parse --git-common-dir)" && pwd -P)"
[[ "${git_dir}" != "${common_dir}" ]] || die "not a linked worktree: ${root}"
main="$(git worktree list --porcelain | sed -n '1s/^worktree //p')"
[[ -n "${main}" && -d "${main}" ]] || die "main worktree not found"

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
      [[ "${name}" =~ ^[A-Za-z0-9._@+-][A-Za-z0-9._@+/-]*$ ]] || die "line ${line_no}: invalid path: ${name}"
      [[ "/${name}/" != */../* && "/${name}/" != */./* && "${name}" != "." ]] || die "line ${line_no}: path must stay inside the worktree: ${name}"
      [[ "${name}" != .git && "${name}" != .git/* ]] || die "line ${line_no}: path must not be inside .git"
      ;;
    copy-volume)
      [[ "${name}" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || die "line ${line_no}: invalid volume key: ${name}"
      ;;
    shared-cache)
      [[ "${name}" =~ ^[A-Za-z0-9][A-Za-z0-9._+-]*$ ]] || die "line ${line_no}: invalid command: ${name}"
      ;;
    *)
      die "line ${line_no}: unknown kind: ${kind}"
      ;;
  esac
  opt=""
  has_image=0
  for field in "${fields[@]:2}"; do
    case "${field}" in
      measured-on=*)
        [[ "${field#measured-on=}" =~ ^[a-z0-9_]+-[a-z0-9_]+(,[a-z0-9_]+-[a-z0-9_]+)*$ ]] || die "line ${line_no}: invalid ${field}"
        ;;
      lock=*)
        [[ "${kind}" == copy-dir ]] || die "line ${line_no}: lock= applies only to copy-dir"
        [[ "${field#lock=}" =~ ^[A-Za-z0-9._@+-][A-Za-z0-9._@+/-]*$ && "/${field#lock=}/" != */../* ]] || die "line ${line_no}: invalid ${field}"
        ;;
      image=*)
        [[ "${kind}" == copy-volume ]] || die "line ${line_no}: image= applies only to copy-volume"
        [[ "${field#image=}" =~ ^[A-Za-z0-9][A-Za-z0-9._/:@-]*$ ]] || die "line ${line_no}: invalid ${field}"
        has_image=1
        ;;
      *)
        die "line ${line_no}: unknown option: ${field}"
        ;;
    esac
    opt+="${field} "
  done
  [[ "${kind}" != copy-volume || "${has_image}" == 1 ]] || die "line ${line_no}: copy-volume needs image="
  kinds+=("${kind}")
  names+=("${name}")
  opts+=("${opt}")
done <"${config}"

host="$(platform)"
copied=0
shared=0
skipped=0
failed=0

option() { # option <opts> <key>
  local field
  for field in $1; do
    [[ "${field}" == "$2="* ]] && printf '%s' "${field#"$2="}" && return 0
  done
  return 1
}

measured() { # measured <opts>
  local list
  list="$(option "$1" measured-on)" || { printf 'unmeasured'; return; }
  if [[ ",${list}," == *",${host},"* ]]; then
    printf 'measured on %s' "${host}"
  else
    printf 'unmeasured on %s' "${host}"
  fi
}

report() { # report <kind> <name> <status> <detail>
  printf '%s: %s %s: %s (%s)\n' "${prefix}" "$1" "$2" "$3" "$4"
  case "$3" in
    copied) copied=$((copied + 1)) ;;
    shared) shared=$((shared + 1)) ;;
    skipped) skipped=$((skipped + 1)) ;;
    failed) failed=$((failed + 1)) ;;
  esac
}

lock_held() { # lock_held <file>: 0 held, 1 free, 2 cannot check
  [[ -e "$1" ]] || return 1
  command -v lsof >/dev/null 2>&1 || return 2
  lsof -t -- "$1" >/dev/null 2>&1 && return 0
  return 1
}

copy_tree() { # copy_tree <src> <dst>; prints the method used
  case "${host}" in
    darwin-*)
      if cp -c -R -p "$1" "$2" 2>/dev/null; then
        printf 'clone'
        return 0
      fi
      rm -rf "$2"
      cp -R -p "$1" "$2" && printf 'full copy'
      ;;
    linux-*)
      cp -a --reflink=auto "$1" "$2" && printf 'reflink=auto'
      ;;
    *)
      cp -R -p "$1" "$2" && printf 'full copy'
      ;;
  esac
}

copy_dir() { # copy_dir <path> <opts>
  local src="${main}/$1" dst="${root}/$1" lock tmp method
  if [[ -e "${dst}" || -L "${dst}" ]]; then
    report copy-dir "$1" skipped "target exists"
    return
  fi
  if [[ -L "${src}" || ! -d "${src}" ]]; then
    report copy-dir "$1" skipped "no source directory in ${main}"
    return
  fi
  if [[ -e "${src}/CMakeCache.txt" ]]; then
    # CMake records absolute source and build paths, so a copy fails to configure.
    report copy-dir "$1" skipped "CMake build directory; use a shared compiler cache"
    return
  fi
  if lock="$(option "$2" lock)"; then
    lock_held "${src}/${lock}"
    case $? in
      0) report copy-dir "$1" skipped "source build in progress: ${lock} is open"; return ;;
      2) report copy-dir "$1" skipped "cannot check ${lock}: lsof not found"; return ;;
    esac
  fi
  mkdir -p "$(dirname "${dst}")" || { report copy-dir "$1" failed "cannot create parent directory"; return; }
  tmp="$(dirname "${dst}")/.$(basename "${dst}").warmup.$$"
  if ! method="$(copy_tree "${src}" "${tmp}")"; then
    rm -rf "${tmp}"
    report copy-dir "$1" failed "copy error"
    return
  fi
  if [[ -e "${dst}" || -L "${dst}" ]]; then
    rm -rf "${tmp}"
    report copy-dir "$1" skipped "target appeared during copy"
    return
  fi
  mv "${tmp}" "${dst}" || { rm -rf "${tmp}"; report copy-dir "$1" failed "cannot move copy into place"; return; }
  report copy-dir "$1" copied "${method}, $(measured "$2")"
}

compose_project() { # compose_project <dir>
  (cd "$1" && docker compose config 2>/dev/null | sed -n 's/^name: //p' | head -n 1 | tr -d "\"'")
}

copy_volume() { # copy_volume <key> <opts>
  local image src_project dst_project src dst
  image="$(option "$2" image)"
  if ! command -v docker >/dev/null 2>&1; then
    report copy-volume "$1" skipped "docker not found"
    return
  fi
  if ! docker info >/dev/null 2>&1; then
    report copy-volume "$1" skipped "docker daemon not reachable"
    return
  fi
  if ! docker image inspect "${image}" >/dev/null 2>&1; then
    report copy-volume "$1" skipped "image ${image} not present locally"
    return
  fi
  src_project="$(compose_project "${main}")"
  dst_project="$(compose_project "${root}")"
  if [[ -z "${src_project}" || -z "${dst_project}" ]]; then
    report copy-volume "$1" skipped "compose project name not found"
    return
  fi
  src="${src_project}_$1"
  dst="${dst_project}_$1"
  if [[ "${src}" == "${dst}" ]]; then
    report copy-volume "$1" skipped "both worktrees use volume ${src}"
    return
  fi
  if ! docker volume inspect "${src}" >/dev/null 2>&1; then
    report copy-volume "$1" skipped "no source volume ${src}"
    return
  fi
  if docker volume inspect "${dst}" >/dev/null 2>&1; then
    report copy-volume "$1" skipped "target volume ${dst} exists"
    return
  fi
  if [[ -n "$(docker ps -q --filter "volume=${src}")" ]]; then
    report copy-volume "$1" skipped "source volume ${src} is mounted by a running container"
    return
  fi
  if ! docker volume create --label "com.docker.compose.project=${dst_project}" \
    --label "com.docker.compose.volume=$1" "${dst}" >/dev/null; then
    report copy-volume "$1" failed "cannot create volume ${dst}"
    return
  fi
  if ! docker run --rm --network none --entrypoint sh \
    -v "${src}:/from:ro" -v "${dst}:/to" "${image}" -c 'cp -a /from/. /to/' >/dev/null; then
    # Remove only the volume this run created, so a later run starts clean.
    docker volume rm "${dst}" >/dev/null 2>&1 || true
    report copy-volume "$1" failed "copy error; removed ${dst}"
    return
  fi
  report copy-volume "$1" copied "${src} -> ${dst}, $(measured "$2")"
}

shared_cache() { # shared_cache <command> <opts>
  if command -v "$1" >/dev/null 2>&1; then
    report shared-cache "$1" shared "$(measured "$2")"
  else
    report shared-cache "$1" skipped "$1 not found"
  fi
}

i=0
# A counter loop, because macOS /bin/bash 3.2 rejects an empty "${array[@]}" under set -u.
while ((i < ${#kinds[@]})); do
  case "${kinds[i]}" in
    copy-dir) copy_dir "${names[i]}" "${opts[i]}" ;;
    copy-volume) copy_volume "${names[i]}" "${opts[i]}" ;;
    shared-cache) shared_cache "${names[i]}" "${opts[i]}" ;;
  esac
  i=$((i + 1))
done

printf '%s: done (%d copied, %d shared, %d skipped, %d failed)\n' \
  "${prefix}" "${copied}" "${shared}" "${skipped}" "${failed}"
exit 0
