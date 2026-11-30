#!/usr/bin/env bats

load 'helpers/test_helper.bash'

setup() {
  skill="$(repo_root)/skills/local/beads-merge-cleanup/SKILL.md"
  root="$(cd "$BATS_TEST_TMPDIR" && pwd -P)"
  export base_branch=release feature_branch=bead/feature
  export worktree_path="$root/selected tree"
  export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
  export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
  export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid

  git init -q -b "$base_branch" "$root/receiver"
  cd "$root/receiver" || return 1
  git commit -q --allow-empty -m base
  base_tip="$(git rev-parse HEAD)"
  git worktree add -q -b "$feature_branch" "$worktree_path"
  git -C "$worktree_path" commit -q --allow-empty -m feature
  feature_tip="$(git -C "$worktree_path" rev-parse HEAD)"
}

# Exercise the shell blocks from the installed procedure's source.
run_step() {
  local snippet
  snippet="$(awk -v step="$1." '
    /^[0-9]+\. / { selected = ($1 == step) }
    selected && /^[[:space:]]*```sh$/ { code = 1; next }
    code && /^[[:space:]]*```$/ { exit }
    code { print }
  ' "$skill")"
  [[ -n "$snippet" ]] || return 1
  sh -eu -c "$snippet"
}

@test "merge refuses a different branch at the agreed base commit" {
  git switch -q -c other
  run run_step 5
  [ "$status" -ne 0 ]
  [ "$(git symbolic-ref HEAD)" = refs/heads/other ]
  [ "$(git rev-parse HEAD)" = "$base_tip" ]
  [ "$(git rev-parse "$base_branch")" = "$base_tip" ]
}

@test "merge refuses a detached HEAD at the agreed base commit" {
  git switch -q --detach
  run run_step 5
  [ "$status" -ne 0 ]
  [ "$(git rev-parse HEAD)" = "$base_tip" ]
  [ "$(git rev-parse "$base_branch")" = "$base_tip" ]
}

@test "merge advances the agreed base and cleanup preserves an unavailable sibling" {
  git worktree add -q -b sibling "$root/sibling"
  mv "$root/sibling" "$root/offline"
  run_step 5
  [ "$(git rev-parse "$base_branch")" = "$feature_tip" ]
  run_step 8
  [ ! -e "$worktree_path" ]
  run git worktree list --porcelain
  [ "$status" -eq 0 ]
  [[ "$output" != *"worktree $worktree_path"* ]]
  [[ "$output" == *"worktree $root/sibling"* ]]
  # Also catch a repository-wide prune reintroduced as a prose instruction.
  ! grep -Eq 'git[[:space:]]+worktree[[:space:]]+prune' "$skill"
}
