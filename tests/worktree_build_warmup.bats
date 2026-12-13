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

# No untracked file may be left outside the ignored targets, and no marker inside them.
no_leftovers() {
  local untracked
  untracked="$(git -C "${wt}" status --porcelain --untracked-files=all | grep '^??' || true)"
  [ -z "${untracked}" ] || { echo "${untracked}"; false; }
  local markers
  markers="$(find "${wt}" -name '.worktree-build-warmup-incomplete')"
  [ -z "${markers}" ] || { echo "${markers}"; false; }
}

# removal <target>: the removal advice that ends a failed detail on Linux and macOS.
removal() {
  local q="'${1//\'/\'\\\'\'}'"
  printf 'make sure no warmup is running, then run chmod -R u+rwX %s && rm -rf %s and rerun' "${q}" "${q}"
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

@test "a copy error is reported as failed with exit 0 and deletes nothing" {
  [ "$(id -u)" -ne 0 ] || skip "root reads unreadable directories"
  configure "copy-dir target"
  mkdir -p "${main}/target/secret"
  printf 'x\n' >"${main}/target/secret/file"
  chmod 000 "${main}/target/secret"

  warmup "${wt}" LC_ALL=C
  chmod 755 "${main}/target/secret"

  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: failed (copy error: "*"Permission denied"*"; $(removal "${wt}/target"))"* ]]
  [ -f "${wt}/target/.worktree-build-warmup-incomplete" ]
  [ "$(cat "${wt}/target/debug/app")" = "built" ]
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
    "copy-dir .git/hooks" "copy-dir target/" "copy-dir target lock=../x" "make-dir target" \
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

# slow_cp: a cp that runs the real copy, then sleeps as if still copying, and
# records the target directory's mode when the copy starts.
slow_cp() {
  mkdir -p "${BATS_TEST_TMPDIR}/slow"
  cat >"${BATS_TEST_TMPDIR}/slow/cp" <<'EOF'
#!/bin/sh
for last; do :; done
d="${last%/}"
{ stat -c %a "$d" 2>/dev/null || stat -f %Lp "$d"; } >"${MODE_LOG:-/dev/null}"
/bin/cp "$@" || exit $?
exec sleep "${SLOW_SECONDS:-30}"
EOF
  chmod +x "${BATS_TEST_TMPDIR}/slow/cp"
}

mode_of() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"; }

@test "sh: a copy killed midway is reported as failed on the next run and nothing is deleted" {
  configure "copy-dir target"
  slow_cp
  (cd "${wt}" && PATH="${BATS_TEST_TMPDIR}/slow:${PATH}" exec perl -e 'setpgrp(0,0); exec @ARGV' bash scripts/worktree-build-warmup.sh) 3>&- >/dev/null &
  local pid=$!
  sleep 2
  kill -KILL -- "-${pid}"
  wait "${pid}" || true
  warmup "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: failed (interrupted or in-progress copy; $(removal "${wt}/target"))"* ]]
  [[ "$output" == *"done (0 copied, 0 skipped, 1 failed)"* ]]
  [ -f "${wt}/target/.worktree-build-warmup-incomplete" ]
  [ "$(cat "${wt}/target/debug/app")" = "built" ]
}

@test "sh: overlapping runs delete nothing and at most one copies" {
  configure "copy-dir target"
  slow_cp
  (cd "${wt}" && PATH="${BATS_TEST_TMPDIR}/slow:${PATH}" SLOW_SECONDS=3 exec bash scripts/worktree-build-warmup.sh) 3>&- >"${BATS_TEST_TMPDIR}/a.out" &
  local a=$! n=0
  until [ -f "${wt}/target/.worktree-build-warmup-incomplete" ] || ((n++ > 100)); do sleep 0.1; done
  warmup "${wt}"
  wait "${a}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: failed (interrupted or in-progress copy; $(removal "${wt}/target"))"* ]]
  grep -q "copy-dir target: copied" "${BATS_TEST_TMPDIR}/a.out"
  [ "$(cat "${wt}/target/debug/app")" = "built" ]
  no_leftovers
}

@test "sh: the target is owner-only while copying and takes the source mode after" {
  configure "copy-dir target"
  chmod 750 "${main}/target"
  slow_cp
  run env PATH="${BATS_TEST_TMPDIR}/slow:${PATH}" SLOW_SECONDS=0 MODE_LOG="${BATS_TEST_TMPDIR}/mode" \
    bash -c 'cd "$1" && exec scripts/worktree-build-warmup.sh' _ "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: copied"* ]]
  [ "$(cat "${BATS_TEST_TMPDIR}/mode")" = "700" ]
  [ "$(mode_of "${wt}/target")" = "750" ]
  no_leftovers
}

@test "ps1: the target takes the source mode after the copy" {
  need_pwsh
  configure "copy-dir target"
  chmod 750 "${main}/target"
  warmup "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: copied"* ]]
  [ "$(mode_of "${wt}/target")" = "750" ]
  no_leftovers
}

dir_reports_lost_creation_race() {
  configure "copy-dir target"
  mkdir -p "${BATS_TEST_TMPDIR}/race"
  # Another run creates the target and its marker just before this one does.
  printf '#!/bin/sh\nif [ "$1" = -m ]; then /bin/mkdir "$3" && : >"$3/.worktree-build-warmup-incomplete"; exit 1; fi\nexec /bin/mkdir "$@"\n' >"${BATS_TEST_TMPDIR}/race/mkdir"
  chmod +x "${BATS_TEST_TMPDIR}/race/mkdir"
  warmup "${wt}" PATH="${BATS_TEST_TMPDIR}/race:${PATH}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: failed (another warmup is copying this target; rerun after it finishes)"* ]]
  [[ "$output" != *"rm -rf"* ]]
  [ "$(ls -A "${wt}/target")" = ".worktree-build-warmup-incomplete" ]
}
@test "sh: a run that loses the target creation race never asks for removal" { dir_reports_lost_creation_race; }

@test "ps1: overlapping runs delete nothing and exactly one copies" {
  need_pwsh
  configure "copy-dir target"
  # A slow robocopy stand-in keeps the first run's marker in place while the second runs.
  mkdir -p "${BATS_TEST_TMPDIR}/robo"
  printf '#!/bin/sh\nsleep 3\n/bin/cp -R -p "$1/." "$2/" && exit 1\nexit 8\n' >"${BATS_TEST_TMPDIR}/robo/robocopy"
  chmod +x "${BATS_TEST_TMPDIR}/robo/robocopy"
  local run
  for run in a b; do
    (cd "${wt}" && PATH="${BATS_TEST_TMPDIR}/robo:${PATH}" exec pwsh -NoProfile -File scripts/worktree-build-warmup.ps1) 3>&- >"${BATS_TEST_TMPDIR}/${run}.out" &
  done
  wait
  [ "$(cat "${BATS_TEST_TMPDIR}"/[ab].out | grep -c 'copy-dir target: copied')" -eq 1 ]
  grep -Eq 'copy-dir target: (failed \((interrupted or in-progress copy|another warmup is copying)|skipped \(target)' "${BATS_TEST_TMPDIR}"/[ab].out
  [ "$(cat "${wt}/target/debug/app")" = "built" ]
  no_leftovers
}

dir_copies_read_only_source() {
  configure "copy-dir target"
  chmod 555 "${main}/target"
  warmup "${wt}"
  chmod 755 "${main}/target"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: copied"* ]]
  [ "$(mode_of "${wt}/target")" = "555" ]
  [ ! -e "${wt}/target/.worktree-build-warmup-incomplete" ]
  chmod 755 "${wt}/target"
}
@test "sh: a read-only source copies and keeps its mode" { dir_copies_read_only_source; }
@test "ps1: a read-only source copies and keeps its mode" { need_pwsh; dir_copies_read_only_source; }

dir_fails_marked_target_with_linked_source() {
  configure "copy-dir target"
  mkdir -p "${wt}/target"
  : >"${wt}/target/.worktree-build-warmup-incomplete"
  mv "${main}/target" "${main}/real"
  ln -s real "${main}/target"
  warmup "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: failed (interrupted or in-progress copy; $(removal "${wt}/target"))"* ]]
}
@test "sh: a marked target is failed even when the source is a link" { dir_fails_marked_target_with_linked_source; }
@test "ps1: a marked target is failed even when the source is a link" { need_pwsh; dir_fails_marked_target_with_linked_source; }

dir_fails_source_holding_marker() {
  configure "copy-dir target"
  mkdir "${main}/target/.worktree-build-warmup-incomplete"
  warmup "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: failed (source holds .worktree-build-warmup-incomplete)"* ]]
  [ ! -e "${wt}/target" ]
}
@test "sh: a source holding the marker name fails before the target is made" { dir_fails_source_holding_marker; }
@test "ps1: a source holding the marker name fails before the target is made" { need_pwsh; dir_fails_source_holding_marker; }

dir_fails_source_holding_marker_in_other_case() {
  configure "copy-dir target"
  : >"${main}/target/.Worktree-Build-Warmup-INCOMPLETE"
  warmup "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: failed (source holds .Worktree-Build-Warmup-INCOMPLETE)"* ]]
  [ ! -e "${wt}/target" ]
}
@test "sh: a source name that is the marker name in another case fails before the target is made" { dir_fails_source_holding_marker_in_other_case; }
@test "ps1: a source name that is the marker name in another case fails before the target is made" { need_pwsh; dir_fails_source_holding_marker_in_other_case; }

# The worktree path has a space and a quote, and the source has read-only directories.
dir_removal_command_removes_failed_target() {
  [ "$(id -u)" -ne 0 ] || skip "root reads unreadable directories"
  local wt2
  wt2="$(dirname "${main}")/project it's wt"
  git -C "${main}" worktree add -q --detach "${wt2}"
  printf 'copy-dir target\n' >"${wt2}/scripts/worktree-build-warmup.conf"
  mkdir -p "${main}/target/sub" "${main}/target/secret"
  printf 'x\n' >"${main}/target/sub/file"
  chmod 555 "${main}/target/sub" "${main}/target"
  chmod 000 "${main}/target/secret"
  warmup "${wt2}"
  chmod 755 "${main}/target" "${main}/target/sub" "${main}/target/secret"
  [ "$status" -eq 0 ]
  local advice
  advice="$(removal "${wt2}/target")"
  [[ "$output" == *"copy-dir target: failed (copy error: "*"; ${advice})"* ]]
  [ -d "${wt2}/target" ]
  # GNU cp gives a copied directory its source mode even when it cannot read
  # it; leave the copy of the unreadable directory that way on every host.
  [ ! -d "${wt2}/target/secret" ] || chmod 000 "${wt2}/target/secret"
  local command="${advice#make sure no warmup is running, then run }"
  command="${command% and rerun}"
  eval "${command}"
  [ ! -e "${wt2}/target" ]
  [ -d "${wt2}/scripts" ]
}
@test "sh: the removal command of a failed copy removes the target" { dir_removal_command_removes_failed_target; }
@test "ps1: the removal command of a failed copy removes the target" { need_pwsh; dir_removal_command_removes_failed_target; }

@test "ps1: the Windows removal advice quotes every PowerShell single quote" {
  need_pwsh
  # Define the engine's Format-PSLiteral alone, quote a path holding each
  # PowerShell single quote, and parse the result back as a string literal.
  cat >"${BATS_TEST_TMPDIR}/roundtrip.ps1" <<'EOF'
$ast = [System.Management.Automation.Language.Parser]::ParseFile($args[0], [ref]$null, [ref]$null)
$fn = $ast.Find({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Format-PSLiteral' }, $true)
. ([scriptblock]::Create($fn.Extent.Text))
$path = "C:\w\a'b" + [char]0x2018 + 'c' + [char]0x2019 + 'd' + [char]0x201A + 'e' + [char]0x201B + "f''g"
$literal = Format-PSLiteral $path
$parsed = [System.Management.Automation.Language.Parser]::ParseInput("Remove-Item -LiteralPath $literal -Recurse -Force", [ref]$null, [ref]$null)
$cmd = $parsed.Find({ param($n) $n -is [System.Management.Automation.Language.CommandAst] }, $true)
$arg = $cmd.CommandElements[2]
if ($arg -is [System.Management.Automation.Language.StringConstantExpressionAst] -and $arg.StringConstantType -eq 'SingleQuoted' -and $arg.Value -ceq $path) { 'round-trip ok' } else { "round-trip failed: $arg" }
EOF
  run pwsh -NoProfile -File "${BATS_TEST_TMPDIR}/roundtrip.ps1" "$(repo_root)/${ENGINE_REL}/worktree-build-warmup.ps1"
  [ "$status" -eq 0 ]
  [ "$output" = "round-trip ok" ]
}

dir_fails_unlistable_source() {
  [ "$(id -u)" -ne 0 ] || skip "root reads unreadable directories"
  configure "copy-dir target"
  chmod 000 "${main}/target"
  warmup "${wt}"
  chmod 755 "${main}/target"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: failed (cannot list source: "* ]]
  [[ "$output" == *"done (0 copied, 0 skipped, 1 failed)"* ]]
  [ ! -e "${wt}/target" ]
}
@test "sh: a source root that cannot be listed fails before the target is made" { dir_fails_unlistable_source; }
@test "ps1: a source root that cannot be listed fails before the target is made" { need_pwsh; dir_fails_unlistable_source; }

@test "sh: inherited glob options do not change the source marker check" {
  configure "copy-dir target"
  : >"${main}/target/.Worktree-Build-Warmup-INCOMPLETE"
  local opts
  for opts in BASHOPTS=failglob SHELLOPTS=noglob BASHOPTS=nocaseglob BASHOPTS=nullglob; do
    warmup "${wt}" "${opts}"
    [ "$status" -eq 0 ]
    [[ "$output" == *"copy-dir target: failed (source holds .Worktree-Build-Warmup-INCOMPLETE)"* ]]
    [[ "$output" == *"done (0 copied, 0 skipped, 1 failed)"* ]]
    [ ! -e "${wt}/target" ]
  done
}

@test "sh: inherited display settings do not change the source marker check" {
  configure "copy-dir target"
  # An executable file is one that colored ls output decorates.
  printf 'payload\n' >"${main}/target/.Worktree-Build-Warmup-Incomplete"
  chmod +x "${main}/target/.Worktree-Build-Warmup-Incomplete"
  local env
  for env in "CLICOLOR=1 CLICOLOR_FORCE=1 TERM=xterm-256color" "QUOTING_STYLE=shell-always"; do
    # shellcheck disable=SC2086 # each entry is several assignments
    warmup "${wt}" ${env}
    [ "$status" -eq 0 ]
    [[ "$output" == *"copy-dir target: failed (source holds .Worktree-Build-Warmup-Incomplete)"* ]]
    [ ! -e "${wt}/target" ]
  done
}

@test "sh: a lock pattern is not expanded against the worktree" {
  configure "copy-dir target lock=*/.cargo-lock"
  mkdir -p "${main}/target/release" "${wt}/lock=debug"
  : >"${main}/target/release/.cargo-lock"
  # A name in the worktree that the pattern option itself would match.
  : >"${wt}/lock=debug/.cargo-lock"
  (exec 4<"${main}/target/release/.cargo-lock" && exec sleep 60) 3>&- &
  local holder=$!
  warmup "${wt}"
  kill "${holder}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: skipped (source build in progress: a lock file is open)"* ]]
  [ ! -e "${wt}/target" ]
}

@test "sh: inherited glob options do not hide a held source build lock" {
  configure "copy-dir target lock=*/.cargo-lock"
  : >"${main}/target/debug/.cargo-lock"
  (exec 4<"${main}/target/debug/.cargo-lock" && exec sleep 60) 3>&- &
  local holder=$! opts
  for opts in BASHOPTS=failglob SHELLOPTS=noglob GLOBIGNORE='*/.cargo-lock'; do
    warmup "${wt}" "${opts}"
    [ "$status" -eq 0 ] || break
    [[ "$output" == *"copy-dir target: skipped (source build in progress: a lock file is open)"* ]] || break
    [ ! -e "${wt}/target" ] || break
  done
  kill "${holder}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: skipped (source build in progress: a lock file is open)"* ]]
  [ ! -e "${wt}/target" ]
}

@test "sh: inherited errexit and keyword options still print the result and exit 0" {
  configure "copy-dir target measured-on=plan9-mips"
  local opts
  for opts in SHELLOPTS=errexit SHELLOPTS=keyword; do
    rm -rf "${wt}/target"
    warmup "${wt}" "${opts}"
    [ "$status" -eq 0 ]
    [[ "$output" == *"copy-dir target: copied ("*"unmeasured on ${host_platform})"* ]]
    [[ "$output" == *"done (1 copied, 0 skipped, 0 failed)"* ]]
    [ "$(cat "${wt}/target/debug/app")" = "built" ]
  done
}

@test "sh: an inherited CDPATH does not move the engine away from its config" {
  configure "copy-dir target"
  # A CDPATH entry holding scripts/ is where cd scripts would go first. Run the
  # engine by a relative path, since exec from bash passes an absolute one.
  mkdir -p "${BATS_TEST_TMPDIR}/elsewhere/scripts"
  run env CDPATH="${BATS_TEST_TMPDIR}/elsewhere" bash -c 'cd "$1" && bash scripts/worktree-build-warmup.sh' _ "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: copied ("* ]]
  [[ "$output" == *"done (1 copied, 0 skipped, 0 failed)"* ]]
}

@test "sh: POSIX mode on macOS bash 3.2 still runs the engine" {
  # The suite needs bash 4.1 or later, so this runs the system bash when it is 3.x.
  [[ -x /bin/bash && "$(/bin/bash -c 'echo "${BASH_VERSINFO[0]}"')" == 3 ]] || skip "/bin/bash is not bash 3"
  configure "copy-dir target"
  local env
  for env in POSIXLY_CORRECT=1 SHELLOPTS=posix; do
    rm -rf "${wt}/target"
    run env "${env}" /bin/bash -c 'cd "$1" && exec /bin/bash scripts/worktree-build-warmup.sh' _ "${wt}"
    [ "$status" -eq 0 ]
    [[ "$output" == *"copy-dir target: copied ("* ]]
    [[ "$output" == *"done (1 copied, 0 skipped, 0 failed)"* ]]
  done
}

@test "ps1: a robocopy failure reports its first error line and writes its whole output to stderr" {
  need_pwsh
  configure "copy-dir target"
  mkdir -p "${BATS_TEST_TMPDIR}/robo"
  printf '#!/bin/sh\necho "2026/12/08 ERROR 5 (0x00000005) Copying File x"\necho "Access is denied."\nexit 8\n' >"${BATS_TEST_TMPDIR}/robo/robocopy"
  chmod +x "${BATS_TEST_TMPDIR}/robo/robocopy"
  run --separate-stderr env PATH="${BATS_TEST_TMPDIR}/robo:${PATH}" bash -c 'cd "$1" && exec pwsh -NoProfile -File scripts/worktree-build-warmup.ps1' _ "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: failed (copy error: 2026/12/08 ERROR 5 (0x00000005) Copying File x; $(removal "${wt}/target"))"* ]]
  [[ "$stderr" == *"Access is denied."* ]]
}

# clone_cp: a cp whose clone (-c) fails, after writing a partial file when CLONE_PARTIAL is set.
clone_cp() {
  mkdir -p "${BATS_TEST_TMPDIR}/clone"
  printf '#!/bin/sh\nif [ "$1" = -c ]; then [ -n "${CLONE_PARTIAL:-}" ] && echo partial >"$5/partial"; [ -n "${CLONE_EMPTY:-}" ] && rm -f "$5/.worktree-build-warmup-incomplete"; [ -n "${CLONE_MESSAGE:-}" ] && echo "${CLONE_MESSAGE}" >&2; exit 1; fi\nexec /bin/cp "$@"\n' >"${BATS_TEST_TMPDIR}/clone/cp"
  chmod +x "${BATS_TEST_TMPDIR}/clone/cp"
}

@test "sh: macOS falls back to a full copy only when the clone wrote nothing" {
  [[ "$(uname -s)" == Darwin ]] || skip "macOS clone path"
  configure "copy-dir target"
  clone_cp
  run env PATH="${BATS_TEST_TMPDIR}/clone:${PATH}" bash -c 'cd "$1" && exec scripts/worktree-build-warmup.sh' _ "${wt}"
  [[ "$output" == *"copy-dir target: copied (full copy"* ]]
  no_leftovers
  rm -rf "${wt}/target"
  run env PATH="${BATS_TEST_TMPDIR}/clone:${PATH}" CLONE_PARTIAL=1 bash -c 'cd "$1" && exec scripts/worktree-build-warmup.sh' _ "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: failed (copy error; $(removal "${wt}/target"))"* ]]
  [ "$(cat "${wt}/target/partial")" = "partial" ]
  [ ! -e "${wt}/target/debug" ]
}

@test "sh: macOS does not fall back to a full copy when the clone left the target without its marker" {
  [[ "$(uname -s)" == Darwin ]] || skip "macOS clone path"
  configure "copy-dir target"
  clone_cp
  run env PATH="${BATS_TEST_TMPDIR}/clone:${PATH}" CLONE_EMPTY=1 bash -c 'cd "$1" && exec scripts/worktree-build-warmup.sh' _ "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: failed (copy error; $(removal "${wt}/target"))"* ]]
  [ -z "$(ls -A "${wt}/target")" ]
}

@test "sh: macOS reports a target it cannot list as failed with the cause" {
  [[ "$(uname -s)" == Darwin ]] || skip "macOS clone path"
  configure "copy-dir target"
  clone_cp
  # find fails only on the new target.
  printf '#!/bin/sh\ncase "$1" in */project-wt/target) echo "find: target: Operation not permitted" >&2; exit 1 ;; esac\nexec /usr/bin/find "$@"\n' >"${BATS_TEST_TMPDIR}/clone/find"
  chmod +x "${BATS_TEST_TMPDIR}/clone/find"
  run --separate-stderr env PATH="${BATS_TEST_TMPDIR}/clone:${PATH}" CLONE_MESSAGE="cp: clone: Operation not supported" bash -c 'cd "$1" && exec scripts/worktree-build-warmup.sh' _ "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: failed (cannot list target: find: target: Operation not permitted; $(removal "${wt}/target"))"* ]]
  [[ "$stderr" == *"find: target: Operation not permitted"* ]]
  [[ "$stderr" == *"cp: clone: Operation not supported"* ]]
  [ ! -e "${wt}/target/debug" ]
}

dir_leaves_marked_target() {
  configure "copy-dir target"
  mkdir -p "${wt}/target"
  : >"${wt}/target/.worktree-build-warmup-incomplete"
  printf 'partial\n' >"${wt}/target/leftover"
  warmup "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: failed (interrupted or in-progress copy; $(removal "${wt}/target"))"* ]]
  [ "$(cat "${wt}/target/leftover")" = "partial" ]
  [ -f "${wt}/target/.worktree-build-warmup-incomplete" ]
  [ ! -e "${wt}/target/debug" ]
}
@test "sh: a target holding the marker is left untouched and reported as failed" { dir_leaves_marked_target; }
@test "ps1: a target holding the marker is left untouched and reported as failed" { need_pwsh; dir_leaves_marked_target; }

dir_never_writes_through_marker_link() {
  configure "copy-dir target"
  mkdir -p "${wt}/target"
  printf 'keep\n' >"${BATS_TEST_TMPDIR}/elsewhere"
  ln -s "${BATS_TEST_TMPDIR}/elsewhere" "${wt}/target/.worktree-build-warmup-incomplete"
  warmup "${wt}"
  [ "$status" -eq 0 ]
  [[ "$output" == *"copy-dir target: failed (interrupted or in-progress copy; $(removal "${wt}/target"))"* ]]
  [ "$(cat "${BATS_TEST_TMPDIR}/elsewhere")" = "keep" ]
  [ -L "${wt}/target/.worktree-build-warmup-incomplete" ]
}
@test "sh: a marker that is a link is never written through" { dir_never_writes_through_marker_link; }
@test "ps1: a marker that is a link is never written through" { need_pwsh; dir_never_writes_through_marker_link; }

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
  for bad in "copy-dir ../outside" "copy-dir target/" "shared-cache ccache" "copy-volume deps image=node:24-alpine"; do
    configure "${bad}"
    warmup "${wt}"
    [ "$status" -eq 2 ] || { echo "accepted: ${bad}"; false; }
  done

  warmup "${wt}" WORKTREE_BUILD_WARMUP=off
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped (WORKTREE_BUILD_WARMUP=off)"* ]]
}
