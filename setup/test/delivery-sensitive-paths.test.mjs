import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { repoRoot } from "./skills-helpers.mjs";
import { deliveryGuides, local } from "./skills-current.mjs";

const scripts = path.join(repoRoot, "skills/local/delivery-common/scripts");
const policy = "## Delivery sensitive paths\n";

function fixture(t, globalIgnore = "") {
  const root = mkdtempSync(path.join(tmpdir(), "delivery-sensitive-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = path.join(root, "repo");
  mkdirSync(cwd);
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: devNull, XDG_CONFIG_HOME: root };
  mkdirSync(path.join(root, "git"));
  writeFileSync(path.join(root, "git", "ignore"), globalIgnore);
  const git = (...args) => execFileSync("git", args, { cwd, env, encoding: "utf8", timeout: 5000 }).trim();
  git("init", "-q", "--template=");
  function commit(files) {
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(cwd, name);
      if (content === null) rmSync(file);
      else {
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, content);
      }
    }
    git("add", "-f", ".");
    git("-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", "commit", "-qm", "Fixture");
    return git("rev-parse", "HEAD");
  }
  const run = (script, args, status) => {
    const result = spawnSync(process.execPath, [path.join(scripts, script), ...args], { cwd, env, encoding: "utf8", timeout: 10000 });
    assert.equal(result.status, status, result.stderr + result.stdout);
    if (status === 2) {
      assert.equal(result.stdout, "");
      assert.ok(result.stderr.startsWith(script.slice(0, -4) + ": "));
      return;
    }
    return JSON.parse(result.stdout);
  };
  const stateFile = path.join(root, "state.json");
  const factsFile = path.join(root, "facts.json");
  function match(base, state, facts, status = 0) {
    const args = ["--base", base, "--state", stateFile];
    writeFileSync(stateFile, JSON.stringify(state));
    if (facts) {
      writeFileSync(factsFile, typeof facts === "string" ? facts : JSON.stringify(facts));
      args.push("--classifications", factsFile);
    }
    const result = run("match-sensitive-paths.mjs", args, status);
    assert.deepEqual(JSON.parse(readFileSync(stateFile)), state);
    if (status === 3) assert.ok(!Object.hasOwn(result, "state"));
    return result;
  }
  function resolve(state, status = 0) {
    writeFileSync(stateFile, JSON.stringify(state));
    return run("resolve-tier-procedure.mjs", ["--", stateFile], status);
  }
  return { commit, match, resolve };
}

function full(head) {
  return { version: 1, head, tiers: [{ stage: "final", tier: "medium", head, taskDiffSensitive: "unknown" }],
    rounds: [], next: { kind: "full" }, openMaterialSecurityFindings: 0, hostedRoundsSpent: 0,
    userLimits: { localReviewRounds: null, hostedReviewRounds: null, extraLocalReviewRounds: 0, extraHostedReviewRounds: 0 } };
}

test("provider baseline: base policy selects authority-bearing skills, references and evals", (t) => {
  const { commit, match } = fixture(t);
  const base = commit({ "AGENTS.md": readFileSync(path.join(repoRoot, "AGENTS.md")) });
  const entries = [...new Set(Object.values(local).flat())].map((name) => name + "/SKILL.md");
  const needClassification = new Set([
    "triage-common", "principle-boundary-discipline", "principle-experience-first",
    "principle-fix-root-causes", "principle-laziness-protocol", "principle-minimize-reader-load",
    "principle-model-the-domain", "principle-redesign-from-first-principles",
    "principle-subtract-before-you-add", "principle-type-system-discipline",
  ]);
  const references = [
    ...deliveryGuides,
    "triage-common/references/readiness.md",
    "triage-common/references/parallel-work.md",
    "triage-common/references/recommendation.md",
    "github-common/references/triage.md", "azure-devops-common/references/triage.md",
    "github-common/references/pr-publish.md", "azure-devops-common/references/pr-publish.md",
    "github-common/references/pr-create.md", "azure-devops-common/references/pr-create.md",
    "github-common/scripts/create-with-screenshots.mjs",
    "github-common/references/pr-review.md", "azure-devops-common/references/pr-review.md",
    "github-common/references/create.md", "azure-devops-common/references/create.md",
    "github-common/references/start.md", "azure-devops-common/references/start.md",
    "github-common/references/review.md", "azure-devops-common/references/review.md",
    "delivery-common/references/risk-tier.md", "azure-devops-common/references/context.md",
    "azure-devops-common/references/merge-and-state.md",
    "github-pr-review-request/references/codex.md", "github-pr-review-request/references/copilot.md",
    "evaluate-skill/references/execution.md", "statechart/references/render.md",
    "create-verification-skill/references/project-skill-storage.md",
    "create-verification-skill/references/verification-contract.md",
    "learning-partner/references/ai.md", "learning-partner/references/computer-science.md",
    "learning-partner/references/security.md", "worktree-build-warmup/references/measurement.md",
  ];
  const evals = [
    ...["change-review", "change-adversarial-review",
      "task-create", "task-triage", "verification-audit"].flatMap((name) =>
      ["claude-settings.json", "evals.json"].map((file) => name + "/evals/" + file)),
    "task-triage/evals/files/tasklet/bin/gh",
    "github-pr-codex-review-cycle/evals/evals.json", "task-delivery/evals/evals.json",
    "agent-workflow/evals/evals.json", "agent-workflow/workflows/delivery.md",
    "verification-audit/evals/grade_gate.py", "verification-audit/evals/run.sh", "verification-audit/evals/codex-profile.txt",
  ];
  const files = [...entries, ...references, ...evals].map((file) => "skills/local/" + file);
  files.push("ai-rules/agents/codex.md", "ai-rules/agents/claude.md");
  const head = commit(Object.fromEntries(files.map((file) => [file, "fixture"])));
  // An excluded Markdown path with no addition still needs classification.
  const result = match(base, full(head), undefined, 3);
  assert.deepEqual(result.ignoredEntries, []);
  const pending = [...needClassification].map((name) => `skills/local/${name}/SKILL.md`);
  assert.deepEqual(result.unknown.map((entry) => entry.path).sort(), pending.sort());
  assert.deepEqual(result.task.matchedPaths.sort(), files.filter((file) => !pending.includes(file)).sort());
});

test("base policy controls renames, deletions, protected names and independent additions", (t) => {
  const { commit, match, resolve } = fixture(t);
  const risk = "skills/local/delivery-common/references/risk-tier.md";
  const base = commit({
    "AGENTS.md": policy + [
      "- exclude `skills/**/*.md` from Agent Instruction Files",
      "- add `skills/local/delivery-common/**`",
      "- exclude `**` from bogus",
      "- add `../outside`",
      "- add `old.txt`",
      "- add `new.txt`",
      "- add `deleted.txt`",
      "## Other",
      "- add `unrelated`",
    ].join("\n"),
    "old.txt": "rename",
    "deleted.txt": "gone",
    "CODEOWNERS": "* @all\n/skills/owned/** @someone\n",
    "SECURITY.md": "## Sensitive paths\n- `skills/special/**`\n",
  });
  const files = {
    "AGENTS.md": policy + "- exclude `**` from agent instruction files",
    "old.txt": null, "new.txt": "rename", "deleted.txt": null,
    "CODEOWNERS": "* @all\n", "SECURITY.md": "changed",
    "skills/owned/x.md": "owned", "skills/special/x.md": "named",
    "skills/nested/CLAUDE.md": "protected", "skills/nested/GEMINI.md": "protected",
    "skills/nested/REVIEW.md": "protected", [risk]: "explicit",
  };
  const head = commit(files);
  commit({ "AGENTS.md": "unrelated checkout" });
  const result = match(base, full(head));
  assert.equal(result.task.outcome, "matched");
  assert.deepEqual(result.task.matchedPaths.sort(), Object.keys(files).sort());
  assert.deepEqual(result.ignoredEntries.map((entry) => entry.line), [4, 5]);
  assert.equal(result.state.tiers[0].taskDiffSensitive, "matched");
  assert.equal(resolve(result.state).securityReviewer, "selected");
});

test("a known match never hides an unresolved path, and stale answers cannot clear it", (t) => {
  const { commit, match } = fixture(t);
  const base = commit({ "src/session.ts": "old", "SECURITY.md": "Check account changes carefully.",
    "CODEOWNERS": "* @everyone\n", "AGENTS.md": policy + "- add `readme.md`" });
  const head = commit({ "src/session.ts": "new", "readme.md": "added" });
  const state = full(head);
  state.tiers[0].tier = "high";
  const pending = match(base, state, null, 3);
  assert.deepEqual(pending.task.matchedPaths, ["readme.md"]);
  assert.equal(pending.task.outcome, "unknown");
  assert.equal(pending.unknown.length, 4);
  assert.deepEqual(new Set(pending.unknown.map((item) => item.source)), new Set(["defaults", "SECURITY.md"]));
  const answers = pending.unknown.map((item) => ({ ...item, reason: "Checked both revisions and policy",
    ...(item.source === "defaults" ? { defaults: ["auth"] } : { matched: false }) }));
  const evidence = { scope: pending.scope, answers };
  const done = match(base, state, evidence);
  assert.deepEqual(done.task.matchedPaths.sort(), ["readme.md", "src/session.ts"]);
  match(base, state, { ...evidence, answers: answers.slice(1) }, 3);
  match(base, state, { ...evidence, scope: { ...pending.scope, head: base } }, 2);
  for (const change of [{ reason: " " }, { blob: base }, { source: "other" }, { path: "absent" }]) {
    match(base, state, { ...evidence, answers: [{ ...answers[0], ...change }] }, 2);
  }
  match(base, state, { ...evidence, answers: [...answers, answers[0]] }, 2);
  match(base, state, JSON.stringify(evidence).replace('"defaults":["auth"]', '"defaults":[],"defaults":["auth"]'), 2);
  match("0".repeat(40), state, null, 2);
});

test("the repository's exclusions apply per default and add wins over exclude", (t) => {
  const { commit, match, resolve } = fixture(t);
  const base = commit({
    "AGENTS.md": readFileSync(path.join(repoRoot, "AGENTS.md")),
    "SECURITY.md": readFileSync(path.join(repoRoot, "SECURITY.md")),
  });
  const risk = "skills/local/delivery-common/references/risk-tier.md";
  const head = commit({ [risk]: "changed", "setup/test/new.test.mjs": "new" });
  const state = full(head);
  const { scope, unknown, ignoredEntries } = match(base, state, null, 3);
  assert.deepEqual(ignoredEntries, []);
  assert.equal(unknown.length, 2);
  const evidence = (defaults, matched) => ({ scope, answers: unknown.map((fact) => ({
    ...fact, reason: "Reviewed test changes and base policy", ...(fact.source === "defaults" ? { defaults } : { matched }),
  })) });
  const result = match(base, state, evidence(["setup"], false));
  assert.deepEqual(result.task.matchedPaths, [risk]);
  assert.equal(resolve(result.state).securityReviewer, "selected");
  for (const answer of [evidence(["setup", "auth"], false), evidence([], true)]) {
    assert.deepEqual(match(base, state, answer).task.matchedPaths.sort(), ["setup/test/new.test.mjs", risk]);
  }
});

test("a focused review and its resume share old versions, ignore reverted edits and preserve v1 history", (t) => {
  const { commit, match, resolve } = fixture(t);
  const base = commit({ "AGENTS.md": policy + "- add `sensitive/**`", "src/session.ts": "plain" });
  const prior = commit({ "src/session.ts": "authorizes", "sensitive/a": "change" });
  commit({ "sensitive/a": "change and revert" });
  const head = commit({ "src/session.ts": "ordinary", "sensitive/a": "change" });
  const state = full(head);
  state.tiers.unshift({ stage: "final", tier: "medium", head: prior, taskDiffSensitive: "matched" });
  state.rounds.push({ kind: "full", head: prior, fullReviews: ["change-review", "change-adversarial-review", "change-security-review"] });
  state.next = { kind: "focused", deltaSensitive: "unknown", fixesMaterialSecurityFinding: false };
  state.userLimits.localReviewRounds = 2;
  const { scope, unknown } = match(base, state, null, 3);
  assert.deepEqual(scope, { base, previous: prior, head });
  assert.equal(unknown.length, 3);
  // Only the previous reviewed version contains authorization logic.
  const oldBlob = match(base, full(prior), null, 3).unknown.at(-1).blob;
  const answers = unknown.map((item) => ({ ...item, defaults: item.blob === oldBlob ? ["auth"] : [],
    reason: "Checked session handling at this revision" }));
  const evidence = { scope, answers };
  for (const field of ["next", "current"]) {
    if (field === "current") {
      state.current = state.next;
      state.next = null;
      state.rounds.push({ kind: "focused", head, fullReviews: [] });
    }
    const result = match(base, state, evidence);
    assert.deepEqual(result.task.matchedPaths, ["sensitive/a"]);
    assert.deepEqual(result.delta.matchedPaths, ["src/session.ts"]);
    const expected = structuredClone(state);
    expected.tiers.at(-1).taskDiffSensitive = "matched";
    expected[field].deltaSensitive = "matched";
    assert.deepEqual(result.state, expected);
    const decision = resolve(result.state);
    assert.equal(decision[field].securityInFocus, "included");
    assert.equal(decision.localRounds.spent, state.rounds.length);
    assert.deepEqual(match(base, result.state, evidence).state, result.state);
    const cleared = match(base, state, { scope, answers: answers.map((a) => ({ ...a, defaults: [] })) });
    assert.equal(cleared.delta.outcome, "none");
    assert.equal(resolve(cleared.state)[field].securityInFocus, "not included");
  }
});

test("invalid state, confirmed Low and conflicting earlier selections are checked", (t) => {
  const { commit, match, resolve } = fixture(t);
  const base = commit({ "AGENTS.md": policy + "- add `a*`" });
  const state = full(commit({ "abc": "added" }));
  state.tiers[0].taskDiffSensitive = "none";
  match(base, state, null, 2);
  state.tiers[0] = { ...state.tiers[0], tier: "low", lowCheck: "confirmed", taskDiffSensitive: "unknown" };
  match(base, state, null, 2);
  state.head = state.tiers[0].head = commit({ "abc": null });
  const { state: final } = match(base, state);
  assert.equal(final.tiers[0].taskDiffSensitive, "none");
  assert.equal(resolve(final).column, "low");
  match(base, { ...state, version: 2 }, null, 2);
  match(base, { ...state, head: null }, null, 2);
});

test("a suggestive document name or a differently cased glob is insufficient", (t) => {
  const { commit, match } = fixture(t);
  const base = commit({ "AGENTS.md": policy + "- add `Docs/**/*.md`" });
  const state = full(commit({ "docs/setup.md": "guide", "docs/auth.md": "guide", "docs/example.md": "guide" }));
  const { scope, unknown, task } = match(base, state, null, 3);
  assert.equal(unknown.length, 3);
  assert.deepEqual(task.matchedPaths, []);
  const answers = unknown.map((item) => ({ ...item, defaults: [], reason: "Reference text only" }));
  assert.equal(match(base, state, { scope, answers }).task.outcome, "none");
});

test("each default can match independently and exclusions only narrow their named default", (t) => {
  const { commit, match } = fixture(t);
  const base = commit({ "AGENTS.md": policy + [
    "- exclude `skills/**` from AGENT INSTRUCTION FILES",
    "- exclude `*.ts` from install, setup, and bootstrap scripts",
    "- add `reports/[ab]?.txt`",
    "- add `bad[glob`",
    "- exclude `*`",
  ].join("\n") });
  const files = { ".github/workflows/check.yml": "ci", "skills/tool/auth.ts": "auth", "bootstrap.sh": "setup",
    ".claude/settings.json": "permissions", "more/skills/helper/SKILL.md": "instructions", "reports/a1.txt": "added" };
  const state = full(commit(files));
  const result = match(base, state);
  assert.deepEqual(result.task.matchedPaths.sort(), Object.keys(files).sort());
  assert.deepEqual(result.ignoredEntries.map((entry) => entry.line), [5, 6]);
});

test("the user's Git ignores cannot add a match or exclude a default", (t) => {
  const { commit, match, resolve } = fixture(t, "report.txt\nsetup.sh\n");
  const added = commit({ "AGENTS.md": policy + "- add `elsewhere`" });
  const report = full(commit({ "report.txt": "ordinary" }));
  const { scope, unknown } = match(added, report, null, 3);
  const answers = unknown.map((item) => ({ ...item, defaults: [], reason: "Ordinary report" }));
  assert.equal(match(added, report, { scope, answers }).task.outcome, "none");
  const excluded = commit({ "AGENTS.md": policy + "- exclude `elsewhere` from install, setup, and bootstrap scripts" });
  const result = match(excluded, full(commit({ "setup.sh": "setup" })));
  assert.deepEqual(result.task.matchedPaths, ["setup.sh"]);
  assert.equal(resolve(result.state).securityReviewer, "selected");
});

test("a SECURITY heading alone can name a path that needs classification", (t) => {
  const { commit, match, resolve } = fixture(t);
  const base = commit({ "SECURITY.md": "## Sensitive path: `reports.txt`\n" });
  const state = full(commit({ "reports.txt": "report" }));
  const { scope, unknown } = match(base, state, null, 3);
  assert.deepEqual(unknown.map((item) => item.source), ["defaults", "SECURITY.md"]);
  const answers = [{ ...unknown[0], defaults: [], reason: "No default applies" }];
  match(base, state, { scope, answers }, 3);
  answers.push({ ...unknown[1], matched: true, reason: "Named in SECURITY.md line 1" });
  assert.equal(resolve(match(base, state, { scope, answers }).state).securityReviewer, "selected");
});

test("Markdown examples cannot create a policy section or alter the active one", (t) => {
  const { commit, match } = fixture(t);
  const base = commit({
    "AGENTS.md": [
      "```md", "## Delivery sensitive paths", "- add `example`", "```",
      "## Delivery sensitive paths", "  ~~~~md", "~~~",
      "- exclude `setup.sh` from install, setup, and bootstrap scripts",
      "- add `fake`", "## Other", "  ~~~~", "- add `real`", "- add `../invalid`",
      "", "      - add `example`",
    ].join("\n"),
    "SECURITY.md": [
      "~~~", "## Sensitive paths", "- `sample`", "~~~",
      "## Sensitive paths", "````md", "```", "- `fiction`", "## Other", "````", "- `actual`",
      "", "      - `sample`",
    ].join("\n"),
  });
  const files = ["example", "fake", "sample", "fiction", "real", "actual", "setup.sh"];
  const state = full(commit(Object.fromEntries(files.map((file) => [file, "test"]))));
  const result = match(base, state, null, 3);
  assert.deepEqual(result.task.matchedPaths, ["actual", "real", "setup.sh"]);
  assert.deepEqual(result.unknown.map((item) => item.path), ["example", "fake", "fiction", "sample"]);
  assert.deepEqual(result.ignoredEntries.map((item) => item.line), [13]);
});

for (const [prefix, fence] of [["", "```"], ["- ", "```"], ["1. ", "~~~"], ["+ ", "~~~"], ["2) ", "```"]]) {
  test(`a policy after a ${prefix || "standalone "}${fence} example remains active`, (t) => {
    const { commit, match, resolve } = fixture(t);
    const pad = " ".repeat(prefix.length);
    const example = (heading, rule) => [prefix + fence + "md", pad + heading, pad + rule, pad + fence, ""].join("\n");
    const base = commit({
      "AGENTS.md": example("## Delivery sensitive paths", "- add `fake`") + "\n" + policy + "- add `reports.txt`",
      "SECURITY.md": example("## Sensitive paths", "- `fake`") + "\n## Sensitive paths\n- `records.txt`",
    });
    const state = full(commit({ "reports.txt": "report", "records.txt": "record", fake: "example only" }));
    const { scope, unknown, task } = match(base, state, null, 3);
    assert.deepEqual(task.matchedPaths, ["records.txt", "reports.txt"]);
    assert.deepEqual(unknown.map(({ path, source }) => [path, source]), [["fake", "defaults"]]);
    const answers = [{ ...unknown[0], defaults: [], reason: "Example only" }];
    assert.equal(resolve(match(base, state, { scope, answers }).state).securityReviewer, "selected");
  });
}

test("list content columns distinguish nested policy bullets from code and preserve siblings", (t) => {
  const { commit, match } = fixture(t);
  const base = commit({
    "AGENTS.md": [
      "## Delivery sensitive paths", "- add `first`", "    - add `nested`",
      "    - ```md", "      - exclude `setup.sh` from install, setup, and bootstrap scripts",
      "      ```", "    - add `sibling`", "- add `last`",
      "", "1. - add `inline`", "   - add `later`",
    ].join("\n"),
    "SECURITY.md": [
      "## Sensitive paths", "- `one.txt`", "    - `reports.txt`",
      "    - ~~~", "      - `example`", "      ~~~", "    - `after.txt`",
      "    - - `nested-inline`",
    ].join("\n"),
  });
  const names = ["first", "nested", "sibling", "last", "setup.sh", "one.txt", "reports.txt", "after.txt",
    "inline", "later", "nested-inline"];
  const state = full(commit(Object.fromEntries(names.map((name) => [name, "changed"]))));
  const result = match(base, state);
  assert.deepEqual(result.task.matchedPaths, names.sort());
  assert.deepEqual(result.ignoredEntries, []);
});

test("thematic breaks take precedence over list markers at every policy depth", (t) => {
  const { commit, match, resolve } = fixture(t);
  const agents = [policy];
  const security = ["## Sensitive paths", ""];
  const files = {};
  const expected = [];
  const examples = [];
  const breaks = [["---", 4], ["- - -", 4], ["***", 4], ["* * *", 4], ["_\t_\t_", 4], ["1. - - -", 7], ["- * * *", 6]];
  for (const [i, [rule, indent]] of breaks.entries()) {
    const pad = " ".repeat(indent);
    const setup = `dir${i}/setup.sh`;
    const added = `example${i}.txt`;
    const named = `sample${i}.txt`;
    agents.push(rule, "", pad + `- add \`${added}\``, pad + `- exclude \`${setup}\` from install, setup, and bootstrap scripts`, "");
    security.push(rule, "", pad + `- \`${named}\``, "");
    files[setup] = files[added] = files[named] = "changed";
    expected.push(setup);
    examples.push(added, named);
  }
  // A real list item gives the same four spaces a different meaning.
  agents.push("- add `parent`", "    - add `child`");
  security.push("- `parent`", "    - `sibling`");
  files.child = files.sibling = "changed";
  const base = commit({ "AGENTS.md": agents.join("\n"), "SECURITY.md": security.join("\n") });
  const state = full(commit(files));
  const { task, unknown, scope, ignoredEntries } = match(base, state, null, 3);
  assert.deepEqual(task.matchedPaths.sort(), [...expected, "child", "sibling"].sort());
  assert.deepEqual(unknown.map((item) => item.path).sort(), examples.sort());
  assert.deepEqual(ignoredEntries, []);
  const answers = unknown.map((item) => ({ ...item, defaults: [], reason: "Ordinary example file" }));
  assert.equal(resolve(match(base, state, { scope, answers }).state).securityReviewer, "selected");
});

test("an unterminated example cannot silently discard later policy", (t) => {
  const { commit, match } = fixture(t);
  const base = commit({ "AGENTS.md": "```md\n" + policy + "- add `reports.txt`" });
  match(base, full(commit({ "reports.txt": "report" })), null, 2);
  const next = commit({ "AGENTS.md": "", "SECURITY.md": "- ~~~\n  example\n## Sensitive paths\n- `other.txt`" });
  match(next, full(commit({ "other.txt": "report" })), null, 2);
});

test("a repeated rating for one head must agree with the earlier known match", (t) => {
  const { commit, match, resolve } = fixture(t);
  const base = commit({ "AGENTS.md": policy + "- add `reports.txt`" });
  const state = full(commit({ "reports.txt": "new" }));
  state.tiers.unshift({ ...state.tiers[0], taskDiffSensitive: "none" });
  match(base, state, null, 2);
  state.tiers[0].taskDiffSensitive = "matched";
  const result = match(base, state);
  assert.deepEqual(result.state.tiers[0], state.tiers[0]);
  assert.equal(resolve(result.state).securityReviewer, "selected");
  state.tiers[1].taskDiffSensitive = "none";
  state.head = commit({ "reports.txt": null });
  state.tiers.push({ ...state.tiers[0], head: state.head, taskDiffSensitive: "unknown" });
  match(base, state, null, 2);
  resolve(state, 2);
});

test("project workflows are agent instruction files that a project can exclude", (t) => {
  const { commit, match } = fixture(t);
  const files = {
    ".agents/workflows/delivery.md": "changed", ".agents/workflows/hotfix.md": "new",
    ".agents/notes.md": "unrelated", "docs/.agents/workflows/delivery.md": "not read as a workflow",
  };
  const outside = [".agents/notes.md", "docs/.agents/workflows/delivery.md"];
  const defaults = commit({ ".agents/workflows/delivery.md": "base", "readme.md": "" });
  const first = match(defaults, full(commit(files)), null, 3);
  assert.deepEqual(first.task.matchedPaths, [".agents/workflows/delivery.md", ".agents/workflows/hotfix.md"]);
  assert.deepEqual(first.unknown.map((fact) => fact.path), outside);

  // Only the base decides, and an exclusion names the default it narrows.
  const added = commit({ "AGENTS.md": policy + "- exclude `.agents/workflows/**` from agent instruction files" });
  const late = match(defaults, full(added), null, 3);
  assert.ok(late.task.matchedPaths.includes(".agents/workflows/delivery.md"));
  const head = commit({ ".agents/workflows/delivery.md": "again", ".agents/workflows/hotfix.md": null });
  const excluded = match(added, full(head), null, 3);
  assert.deepEqual(excluded.ignoredEntries, []);
  assert.deepEqual(excluded.task.matchedPaths, []);
  const answers = excluded.unknown.map((fact) => ({ ...fact, defaults: ["instructions"], reason: "Excluded by the base" }));
  assert.equal(match(added, full(head), { scope: excluded.scope, answers }).task.outcome, "none");
});
