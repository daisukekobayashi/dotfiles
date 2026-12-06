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
#   copy-volume <compose-volume-key> image=<local-image> [measured-on=<platform>,...]
# A lock pattern may use * for one path segment, such as */.cargo-lock; the
# entry is skipped while any matching file is open. A platform is
# <os>-<arch>, such as darwin-arm64 or linux-x86_64.
#
# Output: one line per entry, then a summary line:
#   worktree-build-warmup: <kind> <name>: <copied|skipped|failed> (<detail>)
# Exit status: 0 for every runtime outcome; 2 for an invalid config or when
# not run inside a linked worktree, before any change.
# Copies never overwrite: an entry whose target exists is skipped. A CMake
# build directory (one holding CMakeCache.txt) is never copied. Copies are
# staged under the worktree's git directory and removed if interrupted.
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
      [[ "${name}" =~ ${path_re} ]] || die "line ${line_no}: invalid path: ${name}"
      [[ "/${name}/" != */../* && "/${name}/" != */./* && "${name}" != "." ]] || die "line ${line_no}: path must stay inside the worktree: ${name}"
      [[ "${name}" != .git && "${name}" != .git/* ]] || die "line ${line_no}: path must not be inside .git"
      ;;
    copy-volume)
      [[ "${name}" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || die "line ${line_no}: invalid volume key: ${name}"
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
        lock="${field#lock=}"
        [[ "${lock//\*/x}" =~ ${path_re} && "/${lock}/" != */../* && "/${lock}/" != */./* ]] || die "line ${line_no}: invalid ${field}"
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
skipped=0
failed=0

# Interrupted runs remove what they staged or created; a later run removes
# staging left by runs that died without the trap (their PID is gone).
stage_root="${git_dir}/worktree-build-warmup"
run_id="$$.$(date +%s).${RANDOM}"
current_stage=""
current_volume=""

volume_owned() { # volume_owned <name>: the volume carries this run's label
  [[ "$(docker volume inspect --format '{{index .Labels "worktree-build-warmup.run"}}' "$1" 2>/dev/null)" == "${run_id}" ]]
}

cleanup() {
  [[ -n "${current_stage}" ]] && rm -rf "${current_stage}"
  if [[ -n "${current_volume}" ]] && volume_owned "${current_volume}"; then
    docker volume rm "${current_volume}" >/dev/null 2>&1
  fi
}
trap 'cleanup; exit 129' HUP
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM

if [[ -d "${stage_root}" ]]; then
  for stale in "${stage_root}"/copy.*; do
    [[ -d "${stale}" ]] || continue
    stale_pid="${stale##*/copy.}"
    stale_pid="${stale_pid%%.*}"
    kill -0 "${stale_pid}" 2>/dev/null || rm -rf "${stale}"
  done
fi

options() { # options <opts> <key>: every value of key, one per line
  local field
  for field in $1; do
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
  local src="${main}/$1" dst="${root}/$1" parent expected payload method
  if symlinked "${main}" "$1"; then
    report copy-dir "$1" skipped "source path has a symbolic link"
    return
  fi
  if symlinked "${root}" "$1"; then
    report copy-dir "$1" skipped "target path has a symbolic link"
    return
  fi
  if [[ -e "${dst}" ]]; then
    report copy-dir "$1" skipped "target exists"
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
  parent="$(dirname "${dst}")"
  mkdir -p "${parent}" || { report copy-dir "$1" failed "cannot create parent directory"; return; }
  expected="${root}"
  [[ "$(dirname "$1")" == "." ]] || expected="${root}/$(dirname "$1")"
  if [[ "$(cd "${parent}" && pwd -P)" != "${expected}" ]]; then
    report copy-dir "$1" skipped "target parent resolves outside the worktree"
    return
  fi
  mkdir -p "${stage_root}" && current_stage="$(mktemp -d "${stage_root}/copy.$$.XXXXXX")" ||
    { report copy-dir "$1" failed "cannot create staging directory"; return; }
  payload="${current_stage}/payload.${run_id}"
  if ! method="$(copy_tree "${src}" "${payload}")"; then
    rm -rf "${current_stage}"
    current_stage=""
    report copy-dir "$1" failed "copy error"
    return
  fi
  if [[ -e "${dst}" ]]; then
    rm -rf "${current_stage}"
    current_stage=""
    report copy-dir "$1" skipped "target appeared during copy"
    return
  fi
  if ! mv "${payload}" "${dst}"; then
    rm -rf "${current_stage}"
    current_stage=""
    report copy-dir "$1" failed "cannot move copy into place"
    return
  fi
  if [[ -e "${dst}/${payload##*/}" ]]; then
    # mv moved the copy into a directory created after the check; take it back out.
    rm -rf "${dst:?}/${payload##*/}" "${current_stage}"
    current_stage=""
    report copy-dir "$1" skipped "target appeared during copy"
    return
  fi
  rm -rf "${current_stage}"
  current_stage=""
  report copy-dir "$1" copied "${method}, $(measured "$2")"
}

# compose_facts <dir> <key>: from the resolved Compose config, print
# "project <name>", "volume <name>", "external <value>", and one
# "platform <platform>" per service mounting the volume key.
compose_facts() {
  (cd "$1" && docker compose config 2>/dev/null) | awk -v key="$2" '
    function unquote(s) { gsub(/^["\x27]|["\x27]$/, "", s); return s }
    /^name: / { print "project " unquote(substr($0, 7)); next }
    /^[^ ]/ { section = $1; sub(/:$/, "", section); service = ""; vkey = ""; next }
    section == "services" && /^  [^ ]/ { service = $1; sub(/:$/, "", service); platform[service] = "default"; next }
    section == "services" && /^    platform: / { platform[service] = unquote($2); next }
    section == "services" && /^      - type: / { mtype = $3; next }
    section == "services" && /^        source: / { if (mtype == "volume" && unquote($2) == key) mounts[service] = 1; next }
    section == "volumes" && /^  [^ ]/ { vkey = $1; sub(/:$/, "", vkey); next }
    section == "volumes" && vkey == key && /^    name: / { print "volume " unquote($2); next }
    section == "volumes" && vkey == key && /^    external: / { print "external " $2; next }
    END { for (s in mounts) print "platform " platform[s] }
  ' | sort
}

fact() { # fact <facts> <field>: the first value of field
  printf '%s\n' "$1" | sed -n "s/^$2 //p" | head -n 1
}

copy_volume() { # copy_volume <key> <opts>
  local image image_id src_facts dst_facts src_project dst_project src dst src_platforms dst_platforms busy
  image="$(options "$2" image)"
  if ! command -v docker >/dev/null 2>&1; then
    report copy-volume "$1" skipped "docker not found"
    return
  fi
  if ! docker info >/dev/null 2>&1; then
    report copy-volume "$1" skipped "docker daemon not reachable"
    return
  fi
  if ! image_id="$(docker image inspect --format '{{.Id}}' "${image}" 2>/dev/null)" || [[ -z "${image_id}" ]]; then
    report copy-volume "$1" skipped "image ${image} not present locally"
    return
  fi
  src_facts="$(compose_facts "${main}" "$1")"
  dst_facts="$(compose_facts "${root}" "$1")"
  src_project="$(fact "${src_facts}" project)"
  dst_project="$(fact "${dst_facts}" project)"
  src="$(fact "${src_facts}" volume)"
  dst="$(fact "${dst_facts}" volume)"
  if [[ -z "${src_project}" || -z "${dst_project}" ]]; then
    report copy-volume "$1" skipped "compose project name not found"
    return
  fi
  if [[ -z "${src}" || -z "${dst}" ]]; then
    report copy-volume "$1" skipped "volume key $1 not in both compose configs"
    return
  fi
  if [[ -n "$(fact "${src_facts}" external)" || -n "$(fact "${dst_facts}" external)" ]]; then
    report copy-volume "$1" skipped "external volume"
    return
  fi
  if [[ "${src}" != "${src_project}_$1" || "${dst}" != "${dst_project}_$1" ]]; then
    report copy-volume "$1" skipped "volume has an explicit name, so worktrees share it"
    return
  fi
  if [[ "${src}" == "${dst}" ]]; then
    report copy-volume "$1" skipped "both worktrees use volume ${src}"
    return
  fi
  src_platforms="$(printf '%s\n' "${src_facts}" | sed -n 's/^platform //p' | sort -u | tr '\n' ' ')"
  dst_platforms="$(printf '%s\n' "${dst_facts}" | sed -n 's/^platform //p' | sort -u | tr '\n' ' ')"
  if [[ "${src_platforms}" != "${dst_platforms}" ]]; then
    report copy-volume "$1" skipped "service platform differs between worktrees"
    return
  fi
  if [[ "$(docker volume inspect --format '{{index .Labels "com.docker.compose.project"}}/{{index .Labels "com.docker.compose.volume"}}' "${src}" 2>/dev/null)" != "${src_project}/$1" ]]; then
    report copy-volume "$1" skipped "no source volume ${src} created by compose project ${src_project}"
    return
  fi
  if docker volume inspect "${dst}" >/dev/null 2>&1; then
    report copy-volume "$1" skipped "target volume ${dst} exists"
    return
  fi
  if ! busy="$(docker ps -q --filter "volume=${src}")"; then
    report copy-volume "$1" skipped "cannot check whether ${src} is in use"
    return
  fi
  if [[ -n "${busy}" ]]; then
    report copy-volume "$1" skipped "source volume ${src} is mounted by a running container"
    return
  fi
  current_volume="${dst}"
  if ! docker volume create --label "com.docker.compose.project=${dst_project}" \
    --label "com.docker.compose.volume=$1" --label "worktree-build-warmup.run=${run_id}" "${dst}" >/dev/null; then
    current_volume=""
    report copy-volume "$1" failed "cannot create volume ${dst}"
    return
  fi
  if ! volume_owned "${dst}"; then
    # docker volume create returns an existing volume of the same name.
    current_volume=""
    report copy-volume "$1" skipped "target volume ${dst} was created concurrently"
    return
  fi
  if ! docker run --rm --pull=never --network none --entrypoint sh \
    -v "${src}:/from:ro" -v "${dst}:/to" "${image_id}" -c 'cp -a /from/. /to/' >/dev/null; then
    current_volume=""
    if volume_owned "${dst}" && docker volume rm "${dst}" >/dev/null 2>&1; then
      report copy-volume "$1" failed "copy error; removed ${dst}"
    else
      report copy-volume "$1" failed "copy error; could not remove ${dst}, remove it before the next run"
    fi
    return
  fi
  current_volume=""
  report copy-volume "$1" copied "${src} -> ${dst}, $(measured "$2")"
}

i=0
# A counter loop, because macOS /bin/bash 3.2 rejects an empty "${array[@]}" under set -u.
while ((i < ${#kinds[@]})); do
  case "${kinds[i]}" in
    copy-dir) copy_dir "${names[i]}" "${opts[i]}" ;;
    copy-volume) copy_volume "${names[i]}" "${opts[i]}" ;;
  esac
  i=$((i + 1))
done

printf '%s: done (%d copied, %d skipped, %d failed)\n' \
  "${prefix}" "${copied}" "${skipped}" "${failed}"
exit 0
