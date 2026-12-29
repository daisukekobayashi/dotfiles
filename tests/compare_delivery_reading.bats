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
  cp "$(repo_root)/${skill}/scripts/read-sections.mjs" "${skill}/scripts/"
  cat >"${skill}/SKILL.md" <<'EOF'
[Notes](references/notes.md)
## Phase sections
| Phase | Sections |
| --- | --- |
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
  echo 'if (process.argv.includes("Hosted review")) process.exitCode = 2;' >>"${skill}/scripts/read-sections.mjs"
  sed 's/Prepare and dispatch | Notes: Child/Prepare and dispatch | Notes: Top/' "${skill}/SKILL.md" >next.md
  mv next.md "${skill}/SKILL.md"
  git commit -qam unsupported
  run -1 node "${script}" HEAD~1 HEAD
  [[ "${output}" == *"After reuse: 6 -> 0 (-6)"* ]]
  [[ "${output}" == *"Publication + Hosted review"*'Fresh references: 27 -> unavailable: selector failed'* ]]
}

@test "compare-delivery-reading keeps example labels in the body even after partial reuse" {
  local prefix size
  prefix=$'## Top\n\n~~~md\n\n<!-- references/example.md#Demo -->\n## Demo\n~~~\n\n<!-- references/not-a-block -->'
  size=${#prefix}
  printf '%s\n### Child\nA\n### Tail\nC\n## Note\nB\n' "${prefix}" >"${skill}/references/notes.md"
  git commit -qam example
  run -0 node "${script}" HEAD~1 HEAD
  [[ "${output}" == *"changed references/notes.md#Top: 18 -> $((size + 23))"* ]]
  [[ "${output}" == *"After reuse: 6 -> $((size + 11)) "* ]]
  [[ "${output}" != *"added references/example"* ]]
  [[ "${output}" != *"added references/not-a-block"* ]]
}

@test "compare-delivery-reading counts a nested block once in a legacy selector's cumulative total" {
  local before after
  before="$(wc -c <"${skill}/SKILL.md")"
  # Simulate a selector returning a child and then its enclosing parent.
  cat >>"${skill}/scripts/read-sections.mjs" <<'EOF'
if (process.argv.slice(5).join() === "Prepare and dispatch") {
  process.stdout.write("\n<!-- references/notes.md#Top -->\n## Top\n### Child\nA\n");
}
if (process.argv.slice(5).join() === "Prepare and dispatch,Shared understanding and preflight") {
  process.stdout.write("\n<!-- references/notes.md -->\n## Top\n### Child\nA\n");
}
EOF
  # The whole file and its Top section now cover exactly the same range.
  printf '## Top\n### Child\nA\n' >"${skill}/references/notes.md"
  sed 's/Hosted review | Notes: Note/Hosted review | Notes: Top/' "${skill}/SKILL.md" >next.md
  mv next.md "${skill}/SKILL.md"
  after="$(wc -c <"${skill}/SKILL.md")"
  git commit -qam legacy
  run -0 node "${script}" HEAD HEAD~1
  [[ "${output}" == *"Fresh references: 29 -> 11 (-18)"* ]]
  [[ "${output}" == *"Cumulative unique including SKILL.md: $((after + 18)) -> $((before + 11)) (-6)"* ]]
  [[ "${output}" == *"After reuse: 6 -> 6 (0)"$'\n'"Cumulative unique including SKILL.md: $((after + 18)) -> $((before + 18)) (+1)"* ]]
}

@test "compare-delivery-reading reports an ambiguous label instead of inventing a new section" {
  printf '\n~~~\n\n<!-- references/notes.md#Top -->\n## Top\n~~~\n' >>"${skill}/references/notes.md"
  git commit -qam ambiguous
  run -1 node "${script}" HEAD~1 HEAD
  [[ "${output}" == *"Fresh references: 27 -> unavailable: ambiguous selector label"* ]]
}

# The reader before #649 read its own skill and took no --skill.
use_old_reader() {
  local scripts="${skill}/scripts"
  {
    echo 'if (process.argv[2] !== "--") process.exit(2);'
    echo 'process.argv.splice(2, 0, "--skill", ".");'
    cat "${scripts}/read-sections.mjs"
  } >"${scripts}/read-phase-sections.mjs"
  rm "${scripts}/read-sections.mjs"
  git add -A skills
}

@test "compare-delivery-reading runs the reader each commit has, old or new" {
  use_old_reader
  git commit -qm old
  run -0 node "${script}" HEAD HEAD~1
  [[ "${output}" == *"After reuse: 6 -> 6 (0)"* ]]
  [[ "${output}" == *"Publication + Hosted review"*'Fresh references: 27 -> 27 (0)'* ]]
  [[ "${output}" != *"unavailable"* ]]
  run -0 node "${script}" HEAD~1 HEAD
  [[ "${output}" != *"unavailable"* ]]
}

@test "compare-delivery-reading reports a commit without either reader" {
  git rm -q "${skill}/scripts/read-sections.mjs"
  git commit -qm none
  run -1 node "${script}" HEAD~1 HEAD
  [[ "${output}" == *"Fresh references: 11 -> unavailable: missing SKILL.md or selector"* ]]
}
