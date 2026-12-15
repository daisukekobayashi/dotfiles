#!/usr/bin/env bats

bats_require_minimum_version 1.5.0
load 'helpers/test_helper.bash'

setup() {
  script="$(repo_root)/scripts/compare-delivery-reading.mjs"
  export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
  export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid
  export GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
  unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
  cd "${BATS_TEST_TMPDIR}" || return 1
  git init -q
  skill=skills/local/delivery-common
  mkdir -p "${skill}/scripts" "${skill}/references"
  cp "$(repo_root)/${skill}/scripts/read-phase-sections.mjs" "${skill}/scripts/"
  cat >"${skill}/SKILL.md" <<'EOF'
[Notes](references/notes.md)
## Phase sections
| Prepare and dispatch | Notes: Child |
| Shared understanding and preflight | Notes: Top, Child |
| Implementation | Notes: Child |
| Local reviews and focused follow-up | Notes: Top |
| Publication | Notes: Top |
| Merge | Notes: Top |
| Report and cleanup | Notes: Top |
| Hosted review | Notes: Note |
| Resume, including after context compaction | Notes: Child |
EOF
  printf '## Top\n### Child\nA\n## Note\nB\n' >"${skill}/references/notes.md"
  git add skills
  git commit -qm base
}

@test "compare-delivery-reading counts nested text once, reuses it and starts over on resume" {
  local n
  n="$(wc -c <"${skill}/SKILL.md")"
  printf '## Top\n### Child\nABCDE🐈\n## Note\nC\n' >"${skill}/references/notes.md"
  printf 'x\n' >>"${skill}/SKILL.md"
  git commit -qam candidate
  # No reads from the working copy.
  printf 'dirty\n' >"${skill}/SKILL.md"
  run -0 node "${script}" HEAD~1 HEAD
  [[ "${output}" == *"SKILL.md: $((n)) -> $((n + 2)) (+2)"* ]]
  [[ "${output}" == *"changed references/notes.md#Child: 11 -> 16 (+5)"* ]]
  [[ "${output}" == *"changed references/notes.md#Top: 18 -> 23 (+5)"* ]]
  [[ "${output}" == *"After reuse: 6 -> 6 (0)"* ]]
  [[ "${output}" == *"After reuse: 0 -> 0 (0)"* ]]
  [[ "${output}" == *"Cumulative unique including SKILL.md: $((n + 18)) -> $((n + 25)) (+7)"* ]]
  [[ "${output}" == *"Publication + Hosted review"*'Fresh references: 27 -> 32 (+5)'* ]]
  [[ "${output}" == *"changed references/notes.md#Note: 9 -> 9 (0)"* ]]
  [[ "${output}" == *"Cumulative unique including SKILL.md: $((n + 27)) -> $((n + 34)) (+7)"* ]]
}

@test "compare-delivery-reading reports a missing baseline without a zero substitute" {
  run -1 node "${script}" missing HEAD
  [[ "${output}" == *"Fresh references: unavailable: cannot resolve local commit -> 11"* ]]
  [[ "${output}" != *"(+"* ]]
}

@test "compare-delivery-reading uses each revision's selector and retains available scenarios" {
  echo 'if (process.argv.includes("Hosted review")) process.exitCode = 2;' >>"${skill}/scripts/read-phase-sections.mjs"
  sed 's/Prepare and dispatch | Notes: Child/Prepare and dispatch | Notes: Top/' "${skill}/SKILL.md" >next.md
  mv next.md "${skill}/SKILL.md"
  git commit -qam unsupported
  run -1 node "${script}" HEAD~1 HEAD
  [[ "${output}" == *"After reuse: 6 -> 0 (-6)"* ]]
  [[ "${output}" == *"Publication + Hosted review"*'Fresh references: 27 -> unavailable: selector failed'* ]]
}
