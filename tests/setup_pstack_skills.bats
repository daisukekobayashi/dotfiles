#!/usr/bin/env bats

load 'helpers/test_helper.bash'
load 'helpers/mock_env.bash'

setup() {
  setup_test_env
  setup_private_skills_cache
  TEST_DOTFILES="${TEST_ROOT}/dotfiles"
  TEST_PROJECT="${TEST_ROOT}/project"
  TEST_BIN="${TEST_ROOT}/bin"
  mkdir -p "${TEST_DOTFILES}" "${TEST_PROJECT}" "${TEST_BIN}"
  cp -R "$(repo_root)/skills" "${TEST_DOTFILES}/skills"
  # Keep the real base local list but drop its external sources, so the
  # install runs without the external skills CLI.
  node - "${TEST_DOTFILES}/skills/profiles/base.json" <<'JS'
const fs = require("node:fs");
const [file] = process.argv.slice(2);
const profile = JSON.parse(fs.readFileSync(file, "utf8"));
profile.external = [];
fs.writeFileSync(file, `${JSON.stringify(profile, null, 2)}\n`);
JS

  cat > "${TEST_BIN}/npx" <<'EOF'
#!/usr/bin/env bash
printf 'unexpected external package execution\n' >&2
exit 99
EOF
  chmod +x "${TEST_BIN}/npx"
}

teardown() {
  teardown_private_skills_cache
  teardown_test_env
}

@test "base user profile installs all twenty-six pstack-adapted local skills for both agents" {
  run env \
    SETUP_HOME="${TEST_HOME}" \
    SETUP_TMPDIR="${TEST_TMP}" \
    SETUP_DOTFILES_ROOT="${TEST_DOTFILES}" \
    PATH="${TEST_BIN}:${PATH}" \
    "$(setup_script_path)" skills --scope user --profile base

  [ "$status" -eq 0 ]
  [ -L "${TEST_HOME}/.agents/skills" ]
  [ -L "${TEST_HOME}/.claude/skills" ]
  [ "$(readlink "${TEST_HOME}/.agents/skills")" = "${TEST_DOTFILES}/.agents/user/skills" ]
  [ "$(readlink "${TEST_HOME}/.claude/skills")" = "${TEST_DOTFILES}/.agents/user/skills" ]
  [ ! -e "${TEST_DOTFILES}/skills-lock.json" ]

  run node - "${TEST_DOTFILES}" "${TEST_HOME}" "$(repo_root)" <<'JS'
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const [root, homeDir, repoRoot] = process.argv.slice(2);
const leaves = [
  "principle-attack-the-premise", "principle-boundary-discipline", "principle-build-the-lever",
  "principle-encode-lessons-in-structure", "principle-experience-first",
  "principle-explain-the-number", "principle-fix-root-causes", "principle-laziness-protocol",
  "principle-make-operations-idempotent", "principle-minimize-reader-load",
  "principle-model-the-domain", "principle-prove-it-works",
  "principle-redesign-from-first-principles", "principle-subtract-before-you-add",
  "principle-type-system-discipline",
];
const expected = [
  "architect", "arena", "benchmark-checklist", "blast-radius", "create-verification-skill",
  "evaluate-skill", "how", "interrogate", "maintain-verification-skill", ...leaves, "principles",
  "why",
];
// Codex keeps every workflow below explicit-only. Claude Code drops
// disable-model-invocation for a workflow that delivery runs as its step,
// which then guards that exception in its description and body.
// The principle leaves are reached through the principles index or by explicit invocation.
const codexExplicitOnly = new Set([
  "arena", "benchmark-checklist", "blast-radius", "create-verification-skill", "evaluate-skill",
  "interrogate", "maintain-verification-skill", ...leaves,
]);
const deliveryStep = new Set(["arena", "benchmark-checklist", "blast-radius", "evaluate-skill"]);
const claudeExplicitOnly = new Set([...codexExplicitOnly].filter((name) => !deliveryStep.has(name)));
const metadata = JSON.parse(fs.readFileSync(path.join(root, ".agents/user/skills-profile.json")));
const baseLocal = JSON.parse(fs.readFileSync(path.join(repoRoot, "skills/profiles/base.json"), "utf8")).local;
for (const name of expected) {
  assert.ok(baseLocal.includes(name), `base.json lists ${name}`);
}
assert.deepEqual(metadata.localSkills, [...baseLocal].sort());
assert.deepEqual(metadata.external, []);
assert.deepEqual(metadata.requestedProfiles, ["base"]);
for (const agentDir of [".agents", ".claude"]) {
  for (const name of expected) {
    const installed = path.join(homeDir, agentDir, "skills", name);
    assert.equal(fs.realpathSync(installed), path.join(root, "skills/local", name));
    assert.ok(fs.statSync(path.join(installed, "LICENSE")).isFile());
    const entry = fs.readFileSync(path.join(installed, "SKILL.md"), "utf8");
    const frontmatter = entry.match(/^---\n([\s\S]*?)\n---/)[1];
    const agentConfig = fs.readFileSync(path.join(installed, "agents/openai.yaml"), "utf8");
    assert.equal(
      /^disable-model-invocation: true$/m.test(frontmatter),
      claudeExplicitOnly.has(name),
      `${agentDir}/${name}: Claude explicit-only policy`,
    );
    assert.equal(
      /^policy:\n  allow_implicit_invocation: false$/m.test(agentConfig),
      codexExplicitOnly.has(name),
      `${agentDir}/${name}: Codex explicit-only policy`,
    );
    if (deliveryStep.has(name)) {
      assert.match(frontmatter, /^description: .*explicitly user-requested `github-issue-delivery` or `azure-devops-work-item-delivery` workflow/m);
      assert.match(entry, /A caller must\s+forward that request and exact target/);
    }
    for (const match of entry.matchAll(/\]\(([^)]+)\)/g)) {
      if (/^https?:/.test(match[1])) continue;
      assert.ok(fs.existsSync(path.resolve(installed, match[1].split("#")[0])), match[1]);
    }
  }
}
JS
  [ "$status" -eq 0 ]
  for agent_dir in .agents .claude; do
    run python3 "${TEST_HOME}/${agent_dir}/skills/evaluate-skill/scripts/prepare.py" --help
    [ "$status" -eq 0 ]
  done
}

@test "base project install of the pstack-adapted skills preserves existing tdd teach and external lockfile" {
  git -C "${TEST_PROJECT}" init -q
  mkdir -p "${TEST_PROJECT}/.agents/skills/tdd" "${TEST_PROJECT}/.claude/skills/teach"
  printf 'existing tdd\n' > "${TEST_PROJECT}/.agents/skills/tdd/SKILL.md"
  printf 'existing teach\n' > "${TEST_PROJECT}/.claude/skills/teach/SKILL.md"
  printf '{"existing":"lock"}\n' > "${TEST_PROJECT}/skills-lock.json"
  cd "${TEST_PROJECT}"

  run env \
    SETUP_HOME="${TEST_HOME}" \
    SETUP_TMPDIR="${TEST_TMP}" \
    SETUP_DOTFILES_ROOT="${TEST_DOTFILES}" \
    XDG_CACHE_HOME="${TEST_SKILLS_CACHE}" \
    PATH="${TEST_BIN}:${PATH}" \
    "$(setup_script_path)" skills --scope project --profile base

  [ "$status" -eq 0 ]
  [ "$(cat .agents/skills/tdd/SKILL.md)" = "existing tdd" ]
  [ "$(cat .claude/skills/teach/SKILL.md)" = "existing teach" ]
  [ "$(cat skills-lock.json)" = '{"existing":"lock"}' ]
  for agent_dir in .agents .claude; do
    for skill in architect arena benchmark-checklist blast-radius create-verification-skill \
      evaluate-skill how interrogate maintain-verification-skill \
      principle-attack-the-premise principle-boundary-discipline principle-build-the-lever \
      principle-encode-lessons-in-structure principle-experience-first \
      principle-explain-the-number principle-fix-root-causes principle-laziness-protocol \
      principle-make-operations-idempotent principle-minimize-reader-load \
      principle-model-the-domain principle-prove-it-works \
      principle-redesign-from-first-principles principle-subtract-before-you-add \
      principle-type-system-discipline principles why; do
      [ -L "${agent_dir}/skills/${skill}" ]
      [ -f "${agent_dir}/skills/${skill}/SKILL.md" ]
    done
  done
}

@test "the real base profile carries the pstack-adapted skills and no pstack profile remains" {
  cp "$(repo_root)/skills/profiles/base.json" "${TEST_DOTFILES}/skills/profiles/base.json"
  [ ! -e "${TEST_DOTFILES}/skills/profiles/pstack.json" ]

  run env \
    SETUP_HOME="${TEST_HOME}" \
    SETUP_TMPDIR="${TEST_TMP}" \
    SETUP_DOTFILES_ROOT="${TEST_DOTFILES}" \
    PATH="${TEST_BIN}:${PATH}" \
    "$(setup_script_path)" skills profile validate --profile base,github,pstack

  [ "$status" -ne 0 ]
  [[ "$output" == *"unknown profile pstack"* ]]
  run env \
    SETUP_HOME="${TEST_HOME}" \
    SETUP_TMPDIR="${TEST_TMP}" \
    SETUP_DOTFILES_ROOT="${TEST_DOTFILES}" \
    PATH="${TEST_BIN}:${PATH}" \
    SETUP_DRY_RUN=1 \
    "$(setup_script_path)" skills --scope user --profile base,github

  [ "$status" -eq 0 ]
  [[ "$output" == *"/skills/local/arena "* ]]
  [[ "$output" == *"/skills/local/interrogate "* ]]
  [ ! -e "${TEST_HOME}/.agents/skills" ]
}
