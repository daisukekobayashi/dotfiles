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

# Copies are staged beside their targets; no stage and no untracked file may be left.
no_leftovers() {
  local untracked
  untracked="$(git -C "${wt}" status --porcelain --untracked-files=all | grep '^??' || true)"
  [ -z "${untracked}" ] || { echo "${untracked}"; false; }
  local stages
  stages="$(find "${wt}" -name '.*.worktree-build-warmup.*')"
  [ -z "${stages}" ] || { echo "${stages}"; false; }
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
    "copy-dir target extra" "copy-volume deps image=node:24-alpine" "shared-cache ccache" "copy-dir"; do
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
  mkdir -p "${main}/apps/web/target" "${wt}/apps/web"
  printf 'x\n' >"${main}/apps/web/target/app"
  configure "copy-dir apps/web/target"
  sleep 60 3>&- &
  local live=$!
  # PID 999999 is not running: a run killed without cleanup left this stage.
  mkdir -p "${wt}/apps/web/.target.worktree-build-warmup.999999.abc123/x"
  mkdir -p "${wt}/apps/web/.target.worktree-build-warmup.${live}.def456/x"
  mkdir -p "${wt}/apps/web/.target.worktree-build-warmup.999999.notours"
  warmup "${wt}"
  kill "${live}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir apps/web/target: copied"* ]]
  [ ! -e "${wt}/apps/web/.target.worktree-build-warmup.999999.abc123" ]
  [ -d "${wt}/apps/web/.target.worktree-build-warmup.${live}.def456" ]
  [ -d "${wt}/apps/web/.target.worktree-build-warmup.999999.notours" ]
}
@test "sh: a run removes staging left by a dead run" { dir_removes_stale_staging; }
@test "ps1: a run removes staging left by a dead run" { need_pwsh; dir_removes_stale_staging; }

dir_sweeps_stale_stage_beside_existing_target() {
  configure "copy-dir target"
  mkdir -p "${wt}/target" "${wt}/.target.worktree-build-warmup.999999.abc123/x"
  printf 'mine\n' >"${wt}/target/app"
  warmup "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: skipped (target exists)"* ]]
  [ ! -e "${wt}/.target.worktree-build-warmup.999999.abc123" ]
  [ "$(cat "${wt}/target/app")" = "mine" ]
}
@test "sh: a stale stage is swept even when the target exists" { dir_sweeps_stale_stage_beside_existing_target; }
@test "ps1: a stale stage is swept even when the target exists" { need_pwsh; dir_sweeps_stale_stage_beside_existing_target; }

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
  for bad in "copy-dir ../outside" "shared-cache ccache" "copy-volume deps image=node:24-alpine"; do
    configure "${bad}"
    warmup "${wt}"
    [ "$status" -eq 2 ] || { echo "accepted: ${bad}"; false; }
  done

  warmup "${wt}" WORKTREE_BUILD_WARMUP=off
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (WORKTREE_BUILD_WARMUP=off)"* ]]
}
