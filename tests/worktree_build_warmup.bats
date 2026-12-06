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
  git -C "${main}" add scripts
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

warmup() {
  run bash -c 'cd "$1" && exec scripts/worktree-build-warmup.sh' _ "$1"
}

mtime() {
  if stat -f %m "$1" >/dev/null 2>&1; then stat -f %m "$1"; else stat -c %Y "$1"; fi
}

@test "copy-dir copies the main worktree output with its timestamps" {
  configure "copy-dir target measured-on=${host_platform}"

  warmup "${wt}"

  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: copied ("*"measured on ${host_platform})"* ]]
  [[ "$output" == *"done (1 copied, 0 shared, 0 skipped, 0 failed)"* ]]
  [ "$(cat "${wt}/target/debug/app")" = "built" ]
  [ "$(mtime "${wt}/target/debug/app")" = "$(mtime "${main}/target/debug/app")" ]
  [ -z "$(find "${wt}" -name '.*.warmup.*')" ]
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
  [[ "$output" == *"skipped (source build in progress: debug/.cargo-lock is open)"* ]]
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
  [ -z "$(find "${wt}" -name '.*.warmup.*')" ]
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
    "copy-dir target extra" "copy-volume deps" "shared-cache ccache image=x" "copy-dir"; do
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

@test "shared-cache reports whether the tool is on PATH" {
  configure "shared-cache git measured-on=${host_platform}" "shared-cache no-such-cache-tool"

  warmup "${wt}"

  [ "$status" -eq 0 ]
  [[ "$output" == *"shared-cache git: shared (measured on ${host_platform})"* ]]
  [[ "$output" == *"shared-cache no-such-cache-tool: skipped (no-such-cache-tool not found)"* ]]
}

# A docker stub: compose names each project after its directory, unless
# STUB_PROJECT fixes one name; STUB_VOLUMES lists existing volumes.
write_docker_stub() {
  stub_bin="${BATS_TEST_TMPDIR}/bin"
  docker_log="${BATS_TEST_TMPDIR}/docker.log"
  mkdir -p "${stub_bin}"
  cat >"${stub_bin}/docker" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"${DOCKER_LOG}"
case "$1 $2" in
  "info "*) exit 0 ;;
  "image inspect") [[ "${STUB_IMAGE:-1}" == 1 ]] ;;
  "compose config") printf 'name: %s\nservices: {}\n' "${STUB_PROJECT:-$(basename "$PWD")}" ;;
  "volume inspect") [[ " ${STUB_VOLUMES:-} " == *" $3 "* ]] ;;
  "volume create") exit 0 ;;
  "volume rm") exit 0 ;;
  "ps -q") [[ "${STUB_BUSY:-0}" == 1 ]] && echo abc123; exit 0 ;;
  "run --rm") [[ "${STUB_RUN_FAIL:-0}" != 1 ]] ;;
  *) exit 1 ;;
esac
EOF
  chmod +x "${stub_bin}/docker"
}

warmup_with_docker() {
  run env PATH="${stub_bin}:${PATH}" DOCKER_LOG="${docker_log}" "$@" \
    bash -c 'cd "$1" && exec scripts/worktree-build-warmup.sh' _ "${wt}"
}

@test "copy-volume copies into a new labeled volume from a read-only source" {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"

  warmup_with_docker STUB_VOLUMES="project_deps"

  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-volume deps: copied (project_deps -> project-wt_deps, unmeasured)"* ]]
  grep -q -- "volume create --label com.docker.compose.project=project-wt --label com.docker.compose.volume=deps project-wt_deps" "${docker_log}"
  grep -q -- "-v project_deps:/from:ro -v project-wt_deps:/to node:24-alpine" "${docker_log}"
  ! grep -q -- "pull" "${docker_log}"
}

@test "copy-volume skips without a local image and never pulls" {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"

  warmup_with_docker STUB_IMAGE=0 STUB_VOLUMES="project_deps"

  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (image node:24-alpine not present locally)"* ]]
  ! grep -q -- "pull\|volume create\|^run" "${docker_log}"
}

@test "copy-volume refuses a volume both worktrees share" {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"

  warmup_with_docker STUB_PROJECT=shared STUB_VOLUMES="shared_deps"

  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (both worktrees use volume shared_deps)"* ]]
  ! grep -q -- "volume create" "${docker_log}"
}

@test "copy-volume never writes into an existing target volume" {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"

  warmup_with_docker STUB_VOLUMES="project_deps project-wt_deps"

  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (target volume project-wt_deps exists)"* ]]
  ! grep -q -- "volume create\|^run" "${docker_log}"
}

@test "copy-volume skips a source volume a running container mounts" {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"

  warmup_with_docker STUB_VOLUMES="project_deps" STUB_BUSY=1

  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (source volume project_deps is mounted by a running container)"* ]]
  ! grep -q -- "volume create" "${docker_log}"
}

@test "copy-volume removes the volume it created when the copy fails" {
  write_docker_stub
  configure "copy-volume deps image=node:24-alpine"

  warmup_with_docker STUB_VOLUMES="project_deps" STUB_RUN_FAIL=1

  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-volume deps: failed (copy error; removed project-wt_deps)"* ]]
  grep -q -- "volume rm project-wt_deps" "${docker_log}"
}

@test "the PowerShell engine follows the same contract" {
  command -v pwsh >/dev/null 2>&1 || skip "pwsh not installed"
  configure "copy-dir target measured-on=${host_platform}" "copy-dir _build"

  run bash -c 'cd "$1" && exec pwsh -NoProfile -File scripts/worktree-build-warmup.ps1' _ "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: copied ("*"measured on ${host_platform})"* ]]
  [[ "$output" == *"copy-dir _build: skipped (no source directory in ${main})"* ]]
  [ "$(cat "${wt}/target/debug/app")" = "built" ]

  printf 'mine\n' >"${wt}/target/debug/app"
  run bash -c 'cd "$1" && exec pwsh -NoProfile -File scripts/worktree-build-warmup.ps1' _ "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (target exists)"* ]]
  [ "$(cat "${wt}/target/debug/app")" = "mine" ]

  configure "copy-dir ../outside"
  run bash -c 'cd "$1" && exec pwsh -NoProfile -File scripts/worktree-build-warmup.ps1' _ "${wt}"
  [ "$status" -eq 2 ]

  run env WORKTREE_BUILD_WARMUP=off bash -c 'cd "$1" && exec pwsh -NoProfile -File scripts/worktree-build-warmup.ps1' _ "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (WORKTREE_BUILD_WARMUP=off)"* ]]
}
