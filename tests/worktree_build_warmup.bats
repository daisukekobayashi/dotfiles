#!/usr/bin/env bats

bats_require_minimum_version 1.5.0

load 'helpers/test_helper.bash'

ENGINE_REL="skills/local/worktree-build-warmup/scripts"

setup() {
  local base
  base="$(cd "${BATS_TEST_TMPDIR}" && pwd -P)"
  main="${base}/project"
  wt="${base}/project-wt"
  git init -q "${main}"
  git -C "${main}" -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m init
  mkdir -p "${main}/scripts"
  cp "$(repo_root)/${ENGINE_REL}/worktree-build-warmup.sh" "$(repo_root)/${ENGINE_REL}/worktree-build-warmup.ps1" "${main}/scripts/"
  : >"${main}/scripts/worktree-build-warmup.conf"
  printf 'target/\n_build/\nbuild/\napps/\n' >"${main}/.gitignore"
  git -C "${main}" add scripts .gitignore
  git -C "${main}" -c user.name=t -c user.email=t@example.com commit -q -m engine
  git -C "${main}" worktree add -q "${wt}"
  mkdir -p "${main}/target/debug"
  printf 'built\n' >"${main}/target/debug/app"
  touch -t 202001020304 "${main}/target/debug/app"
  host_platform="$(platform)"
  unset WORKTREE_BUILD_WARMUP
}

platform() {
  local os arch
  os="$(uname -s | tr '[:upper:]' '[:lower:]')"
  arch="$(uname -m)"
  case "${arch}" in aarch64) arch="arm64" ;; amd64) arch="x86_64" ;; esac
  printf '%s-%s' "${os}" "${arch}"
}

configure() {
  printf '%s\n' "$@" >"${wt}/scripts/worktree-build-warmup.conf"
}

# warmup <dir> [env assignments...]: run the engine selected by $engine (sh or ps1).
warmup() {
  local dir="$1"
  shift
  if [[ "${engine:-sh}" == ps1 ]]; then
    run env "$@" bash -c 'cd "$1" && exec pwsh -NoProfile -File scripts/worktree-build-warmup.ps1' _ "${dir}"
  else
    run env "$@" bash -c 'cd "$1" && exec scripts/worktree-build-warmup.sh' _ "${dir}"
  fi
}

need_pwsh() {
  command -v pwsh >/dev/null 2>&1 || skip "pwsh not installed"
  engine=ps1
}

# Staged copies live under the worktree's git directory; none may be left.
no_leftovers() {
  local untracked
  untracked="$(git -C "${wt}" status --porcelain --untracked-files=all | grep '^??' || true)"
  [ -z "${untracked}" ] || { echo "${untracked}"; false; }
  local stage
  stage="$(git -C "${wt}" rev-parse --git-dir)/worktree-build-warmup"
  [ -z "$(ls -A "${stage}" 2>/dev/null)" ] || { ls -A "${stage}"; false; }
}

mtime() {
  if stat -f %m "$1" >/dev/null 2>&1; then stat -f %m "$1"; else stat -c %Y "$1"; fi
}

@test "copy-dir copies the main worktree output with its timestamps" {
  configure "copy-dir target measured-on=${host_platform}"

  warmup "${wt}"

  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: copied ("*"measured on ${host_platform})"* ]]
  [[ "$output" == *"done (1 copied, 0 skipped, 0 failed)"* ]]
  [ "$(cat "${wt}/target/debug/app")" = "built" ]
  [ "$(mtime "${wt}/target/debug/app")" = "$(mtime "${main}/target/debug/app")" ]
  no_leftovers
}

@test "copy-dir reports unmeasured when the host is not listed" {
  configure "copy-dir target measured-on=plan9-mips"

  warmup "${wt}"

  [ "$status" -eq 0 ]
  [[ "$output" == *"copied ("*"unmeasured on ${host_platform})"* ]]
}

@test "an existing target is never overwritten and a rerun is a no-op" {
  configure "copy-dir target"
  mkdir -p "${wt}/target/debug"
  printf 'mine\n' >"${wt}/target/debug/app"

  warmup "${wt}"
  warmup "${wt}"

  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: skipped (target exists)"* ]]
  [ "$(cat "${wt}/target/debug/app")" = "mine" ]
}

@test "a rerun after a copy keeps the target unchanged" {
  configure "copy-dir target"
  warmup "${wt}"
  printf 'rebuilt\n' >"${wt}/target/debug/app"

  warmup "${wt}"

  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (target exists)"* ]]
  [ "$(cat "${wt}/target/debug/app")" = "rebuilt" ]
}

@test "a missing source is skipped with exit 0" {
  configure "copy-dir _build"

  warmup "${wt}"

  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir _build: skipped (no source directory in ${main})"* ]]
  [ ! -e "${wt}/_build" ]
}

@test "a CMake build directory is never copied" {
  configure "copy-dir build"
  mkdir -p "${main}/build"
  : >"${main}/build/CMakeCache.txt"

  warmup "${wt}"

  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir build: skipped (CMake build directory; use a shared compiler cache)"* ]]
  [ ! -e "${wt}/build" ]
}

@test "a held source build lock skips the copy" {
  configure "copy-dir target lock=debug/.cargo-lock"
  : >"${main}/target/debug/.cargo-lock"
  # The holder keeps the lock file open on fd 4, as a running cargo would.
  (exec 4<"${main}/target/debug/.cargo-lock" && exec sleep 60) 3>&- &
  local holder=$!

  warmup "${wt}"
  kill "${holder}"

  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (source build in progress: a lock file is open)"* ]]
  [ ! -e "${wt}/target" ]
}

@test "a free source build lock lets the copy run" {
  configure "copy-dir target lock=debug/.cargo-lock"
  : >"${main}/target/debug/.cargo-lock"

  warmup "${wt}"

  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: copied"* ]]
}

@test "a copy error is reported as failed with exit 0 and leaves no partial target" {
  [ "$(id -u)" -ne 0 ] || skip "root reads unreadable directories"
  configure "copy-dir target"
  mkdir -p "${main}/target/secret"
  printf 'x\n' >"${main}/target/secret/file"
  chmod 000 "${main}/target/secret"

  warmup "${wt}"
  chmod 755 "${main}/target/secret"

  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: failed (copy error)"* ]]
  [ ! -e "${wt}/target" ]
  no_leftovers
}

@test "WORKTREE_BUILD_WARMUP opts out with exit 0 and no changes" {
  configure "copy-dir target"
  local value
  for value in off 0 false; do
    run env WORKTREE_BUILD_WARMUP="${value}" bash -c 'cd "$1" && exec scripts/worktree-build-warmup.sh' _ "${wt}"
    [ "$status" -eq 0 ]
    [ "$output" = "worktree-build-warmup: skipped (WORKTREE_BUILD_WARMUP=${value})" ]
  done
  [ ! -e "${wt}/target" ]
}

@test "the main worktree exits 2 without changes" {
  printf 'copy-dir target\n' >"${main}/scripts/worktree-build-warmup.conf"
  rm -rf "${main}/target"

  warmup "${main}"

  [ "$status" -eq 2 ]
  [[ "$output" == *"error: not a linked worktree"* ]]
  [ ! -e "${main}/target" ]
}

@test "invalid config lines exit 2 before any copy" {
  local bad
  for bad in "copy-dir /etc" "copy-dir ../outside" "copy-dir a/../../b" "copy-dir ." \
    "copy-dir .git/hooks" "copy-dir target lock=../x" "make-dir target" \
    "copy-dir target extra" "copy-volume deps" "shared-cache ccache" "copy-dir"; do
    configure "copy-dir target" "${bad}"
    warmup "${wt}"
    [ "$status" -eq 2 ] || { echo "accepted: ${bad}"; false; }
    [[ "$output" == *"error: line 2:"* ]]
    [ ! -e "${wt}/target" ]
  done
}

@test "a missing config exits 2" {
  rm "${wt}/scripts/worktree-build-warmup.conf"

  warmup "${wt}"

  [ "$status" -eq 2 ]
  [[ "$output" == *"error: config not found"* ]]
}

# A docker stub with volumes kept as label files under $DOCKER_STATE. Compose
# names each project after its directory; STUB_* variables vary the configs.
write_docker_stub() {
  stub_bin="${BATS_TEST_TMPDIR}/bin"
  docker_log="${BATS_TEST_TMPDIR}/docker.log"
  docker_state="${BATS_TEST_TMPDIR}/docker-state"
  mkdir -p "${stub_bin}" "${docker_state}/volumes"
  : >"${docker_log}"
  cat >"${stub_bin}/docker" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"${DOCKER_LOG}"
volumes="${DOCKER_STATE:?}/volumes"
last="${*: -1}"
compose_config() {
  local project side platform has_key=1 name external=""
  project="${STUB_PROJECT:-$(basename "$PWD")}"
  side=wt
  [[ "$(basename "$PWD")" == project ]] && side=main
  if [[ "${side}" == main ]]; then platform="${STUB_MAIN_PLATFORM:-}"; else platform="${STUB_WT_PLATFORM:-}"; fi
  [[ "${side}" == wt && "${STUB_WT_NO_KEY:-0}" == 1 ]] && has_key=0
  name="${STUB_VOLUME_NAME:-${project}_deps}"
  [[ "${STUB_EXTERNAL:-0}" == 1 ]] && external=1
  if [[ "$*" == *"--format json"* ]]; then
    printf '{"name":"%s","services":{"app":{"image":"node"' "${project}"
    [[ -n "${platform}" ]] && printf ',"platform":"%s"' "${platform}"
    if ((has_key)); then
      printf ',"volumes":[{"type":"volume","source":"deps","target":"/deps"}]}},"volumes":{"deps":{"name":"%s"' "${name}"
      [[ -n "${external}" ]] && printf ',"external":true'
      printf '}}}\n'
    else
      printf ',"volumes":[]}}}\n'
    fi
  else
    printf 'name: %s\nservices:\n  app:\n    image: node\n' "${project}"
    [[ -n "${platform}" ]] && printf '    platform: %s\n' "${platform}"
    if ((has_key)); then
      printf '    volumes:\n      - type: volume\n        source: deps\n        target: /deps\n        volume: {}\n'
      printf 'volumes:\n  deps:\n    name: %s\n' "${name}"
      [[ -n "${external}" ]] && printf '    external: true\n'
    fi
  fi
}
case "$1 $2" in
  "info "*) exit 0 ;;
  "image inspect") [[ "${STUB_IMAGE:-1}" == 1 ]] || exit 1; echo "sha256:feedface" ;;
  "compose config") compose_config "$@" ;;
  "volume inspect")
    [[ -f "${volumes}/${last}" ]] || exit 1
    if [[ "$3" == --format ]]; then
      out=""
      while read -r key; do
        out+="${out:+/}$(sed -n "s|^${key}=||p" "${volumes}/${last}")"
      done < <(printf '%s\n' "$4" | grep -o 'Labels "[^"]*"' | sed 's/^Labels "//; s/"$//')
      printf '%s\n' "${out}"
    fi
    ;;
  "volume create")
    if [[ "${STUB_CONCURRENT:-0}" == 1 && ! -f "${volumes}/${last}" ]]; then
      printf 'worktree-build-warmup.run=another-run\n' >"${volumes}/${last}"
    fi
    if [[ ! -f "${volumes}/${last}" ]]; then
      : >"${volumes}/${last}"
      shift 2
      while [[ "$1" == --label ]]; do printf '%s\n' "$2" >>"${volumes}/${last}"; shift 2; done
    fi
    echo "${last}"
    ;;
  "volume rm") [[ "${STUB_RM_FAIL:-0}" == 1 ]] && exit 1; rm -f "${volumes:?}/${3:?}" ;;
  "ps -q") [[ "${STUB_PS_FAIL:-0}" == 1 ]] && exit 1; [[ "${STUB_BUSY:-0}" == 1 ]] && echo abc123; exit 0 ;;
  "run --rm") [[ "${STUB_RUN_FAIL:-0}" != 1 ]] ;;
  *) exit 1 ;;
esac
EOF
  chmod +x "${stub_bin}/docker"
  seed_volume project_deps com.docker.compose.project=project com.docker.compose.volume=deps
}

seed_volume() { # seed_volume <name> <label>...
  local name="$1"
  shift
  printf '%s\n' "$@" >"${docker_state}/volumes/${name}"
}

warmup_with_docker() {
  warmup "${wt}" PATH="${stub_bin}:${PATH}" DOCKER_LOG="${docker_log}" DOCKER_STATE="${docker_state}" "$@"
}

# Each copy-volume scenario runs on both engines.
volume_copies_from_local_image_id_without_pull() {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"
  warmup_with_docker
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-volume deps: copied (project_deps -> project-wt_deps, unmeasured)"* ]]
  grep -q -- "com.docker.compose.project=project-wt" "${docker_state}/volumes/project-wt_deps"
  grep -q -- "^run --rm --pull=never --network none --entrypoint sh -v project_deps:/from:ro -v project-wt_deps:/to sha256:feedface " "${docker_log}"
}
@test "sh: copy-volume runs the local image ID with --pull=never" { volume_copies_from_local_image_id_without_pull; }
@test "ps1: copy-volume runs the local image ID with --pull=never" { need_pwsh; volume_copies_from_local_image_id_without_pull; }

volume_skips_without_local_image() {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"
  warmup_with_docker STUB_IMAGE=0
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (image node:24-alpine not present locally)"* ]]
  ! grep -q -- "pull\|volume create\|^run" "${docker_log}"
}
@test "sh: copy-volume skips without a local image" { volume_skips_without_local_image; }
@test "ps1: copy-volume skips without a local image" { need_pwsh; volume_skips_without_local_image; }

volume_refuses_shared_name() {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"
  seed_volume shared_deps com.docker.compose.project=shared com.docker.compose.volume=deps
  warmup_with_docker STUB_PROJECT=shared
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (both worktrees use volume shared_deps)"* ]]
  ! grep -q -- "volume create" "${docker_log}"
}
@test "sh: copy-volume refuses a volume both worktrees share" { volume_refuses_shared_name; }
@test "ps1: copy-volume refuses a volume both worktrees share" { need_pwsh; volume_refuses_shared_name; }

volume_skips_explicit_name() {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"
  seed_volume cache_deps com.docker.compose.project=project com.docker.compose.volume=deps
  warmup_with_docker STUB_VOLUME_NAME=cache_deps
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (volume has an explicit name, so worktrees share it)"* ]]
  ! grep -q -- "volume create" "${docker_log}"
}
@test "sh: copy-volume skips a volume with an explicit name" { volume_skips_explicit_name; }
@test "ps1: copy-volume skips a volume with an explicit name" { need_pwsh; volume_skips_explicit_name; }

volume_skips_missing_key() {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"
  warmup_with_docker STUB_WT_NO_KEY=1
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (volume key deps not in both compose configs)"* ]]
  ! grep -q -- "volume create" "${docker_log}"
}
@test "sh: copy-volume skips a key the worktree's compose config lacks" { volume_skips_missing_key; }
@test "ps1: copy-volume skips a key the worktree's compose config lacks" { need_pwsh; volume_skips_missing_key; }

volume_skips_external() {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"
  warmup_with_docker STUB_EXTERNAL=1
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (external volume)"* ]]
}
@test "sh: copy-volume skips an external volume" { volume_skips_external; }
@test "ps1: copy-volume skips an external volume" { need_pwsh; volume_skips_external; }

volume_skips_foreign_source() {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"
  seed_volume project_deps com.docker.compose.project=intruder com.docker.compose.volume=deps
  warmup_with_docker
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (no source volume project_deps created by compose project project)"* ]]
  ! grep -q -- "volume create" "${docker_log}"
}
@test "sh: copy-volume skips a source volume another project created" { volume_skips_foreign_source; }
@test "ps1: copy-volume skips a source volume another project created" { need_pwsh; volume_skips_foreign_source; }

volume_skips_platform_change() {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"
  warmup_with_docker STUB_MAIN_PLATFORM=linux/amd64 STUB_WT_PLATFORM=linux/arm64
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (service platform differs between worktrees)"* ]]
  ! grep -q -- "volume create" "${docker_log}"
}
@test "sh: copy-volume skips when a service platform differs" { volume_skips_platform_change; }
@test "ps1: copy-volume skips when a service platform differs" { need_pwsh; volume_skips_platform_change; }

volume_skips_existing_target() {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"
  seed_volume project-wt_deps com.docker.compose.project=project-wt com.docker.compose.volume=deps
  warmup_with_docker
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (target volume project-wt_deps exists)"* ]]
  ! grep -q -- "volume create\|^run" "${docker_log}"
}
@test "sh: copy-volume never writes into an existing target volume" { volume_skips_existing_target; }
@test "ps1: copy-volume never writes into an existing target volume" { need_pwsh; volume_skips_existing_target; }

volume_skips_concurrent_target() {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"
  warmup_with_docker STUB_CONCURRENT=1
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (target volume project-wt_deps was created concurrently)"* ]]
  ! grep -q -- "^run\|volume rm" "${docker_log}"
  [ -f "${docker_state}/volumes/project-wt_deps" ]
}
@test "sh: copy-volume leaves a concurrently created volume alone" { volume_skips_concurrent_target; }
@test "ps1: copy-volume leaves a concurrently created volume alone" { need_pwsh; volume_skips_concurrent_target; }

volume_skips_busy_or_unknown() {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"
  warmup_with_docker STUB_BUSY=1
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (source volume project_deps is mounted by a running container)"* ]]
  warmup_with_docker STUB_PS_FAIL=1
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (cannot check whether project_deps is in use)"* ]]
  ! grep -q -- "volume create" "${docker_log}"
}
@test "sh: copy-volume skips a busy source or one it cannot check" { volume_skips_busy_or_unknown; }
@test "ps1: copy-volume skips a busy source or one it cannot check" { need_pwsh; volume_skips_busy_or_unknown; }

volume_failure_reports_removal() {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"
  warmup_with_docker STUB_RUN_FAIL=1
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-volume deps: failed (copy error; removed project-wt_deps)"* ]]
  [ ! -f "${docker_state}/volumes/project-wt_deps" ]
  warmup_with_docker STUB_RUN_FAIL=1 STUB_RM_FAIL=1
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-volume deps: failed (copy error; could not remove project-wt_deps, remove it before the next run)"* ]]
}
@test "sh: copy-volume reports whether it removed the volume after a failed copy" { volume_failure_reports_removal; }
@test "ps1: copy-volume reports whether it removed the volume after a failed copy" { need_pwsh; volume_failure_reports_removal; }

# Each copy-dir scenario below runs on both engines.
dir_refuses_symlinked_target_parent() {
  local outside="${BATS_TEST_TMPDIR}/outside"
  mkdir -p "${outside}" "${main}/apps/web/target"
  printf 'x\n' >"${main}/apps/web/target/app"
  configure "copy-dir apps/web/target"
  ln -s "${outside}" "${wt}/apps"
  warmup "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir apps/web/target: skipped (target path has a symbolic link)"* ]]
  [ -z "$(ls -A "${outside}")" ]
}
@test "sh: copy-dir never writes through a symlinked target parent" { dir_refuses_symlinked_target_parent; }
@test "ps1: copy-dir never writes through a symlinked target parent" { need_pwsh; dir_refuses_symlinked_target_parent; }

dir_refuses_symlinked_source_parent() {
  local outside="${BATS_TEST_TMPDIR}/outside"
  mkdir -p "${outside}/web/target"
  printf 'secret\n' >"${outside}/web/target/app"
  ln -s "${outside}" "${main}/apps"
  configure "copy-dir apps/web/target"
  warmup "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir apps/web/target: skipped (source path has a symbolic link)"* ]]
  [ ! -e "${wt}/apps/web/target" ]
}
@test "sh: copy-dir never reads through a symlinked source parent" { dir_refuses_symlinked_source_parent; }
@test "ps1: copy-dir never reads through a symlinked source parent" { need_pwsh; dir_refuses_symlinked_source_parent; }

dir_checks_every_lock_pattern() {
  mkdir -p "${main}/target/release"
  : >"${main}/target/debug/.cargo-lock"
  : >"${main}/target/release/.cargo-lock"
  configure "copy-dir target lock=*/.cargo-lock lock=*/*/.cargo-lock"
  # A release build holds only target/release/.cargo-lock open.
  (exec 4<"${main}/target/release/.cargo-lock" && exec sleep 60) 3>&- &
  local holder=$!
  warmup "${wt}"
  kill "${holder}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: skipped (source build in progress: a lock file is open)"* ]]
  [ ! -e "${wt}/target" ]
}
@test "sh: copy-dir skips while any matching lock is held" { dir_checks_every_lock_pattern; }
@test "ps1: copy-dir skips while any matching lock is held" {
  need_pwsh
  [[ "$(uname -s)" == MINGW* || "$(uname -s)" == MSYS* ]] || skip "the .ps1 lock check uses Windows sharing modes"
  dir_checks_every_lock_pattern
}

@test "sh: an interrupted copy-dir leaves no staged copy and a rerun copies" {
  configure "copy-dir target"
  mkdir -p "${BATS_TEST_TMPDIR}/slow"
  # A slow copy: the real cp runs, then the copy is still in progress when cut off.
  printf '#!/bin/sh\n/bin/cp "$@" || exit $?\nexec sleep 30\n' >"${BATS_TEST_TMPDIR}/slow/cp"
  chmod +x "${BATS_TEST_TMPDIR}/slow/cp"
  (cd "${wt}" && PATH="${BATS_TEST_TMPDIR}/slow:${PATH}" exec perl -e 'setpgrp(0,0); exec @ARGV' bash scripts/worktree-build-warmup.sh) 3>&- >/dev/null &
  local pid=$!
  sleep 2
  kill -TERM -- "-${pid}"
  wait "${pid}" || true
  no_leftovers
  [ ! -e "${wt}/target" ]
  warmup "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: copied"* ]]
  no_leftovers
}

dir_removes_stale_staging() {
  configure "copy-dir target"
  local stage
  stage="$(git -C "${wt}" rev-parse --git-dir)/worktree-build-warmup"
  # A run killed without its trap left this; PID 999999 is not running.
  mkdir -p "${stage}/copy.999999.abcdef/payload"
  warmup "${wt}"
  [ "$status" -eq 0 ]
  [ ! -e "${stage}/copy.999999.abcdef" ]
  no_leftovers
}
@test "sh: a run removes staging left by a dead run" { dir_removes_stale_staging; }
@test "ps1: a run removes staging left by a dead run" { need_pwsh; dir_removes_stale_staging; }

@test "the PowerShell engine follows the same contract" {
  need_pwsh
  configure "copy-dir target measured-on=${host_platform}" "copy-dir _build"

  warmup "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: copied ("*"measured on ${host_platform})"* ]]
  [[ "$output" == *"copy-dir _build: skipped (no source directory in ${main})"* ]]
  [ "$(cat "${wt}/target/debug/app")" = "built" ]
  no_leftovers

  printf 'mine\n' >"${wt}/target/debug/app"
  warmup "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (target exists)"* ]]
  [ "$(cat "${wt}/target/debug/app")" = "mine" ]

  local bad
  for bad in "copy-dir ../outside" "shared-cache ccache"; do
    configure "${bad}"
    warmup "${wt}"
    [ "$status" -eq 2 ] || { echo "accepted: ${bad}"; false; }
  done

  warmup "${wt}" WORKTREE_BUILD_WARMUP=off
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (WORKTREE_BUILD_WARMUP=off)"* ]]
}
