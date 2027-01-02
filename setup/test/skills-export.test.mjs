import assert from "node:assert/strict";
import { chmod, cp, lstat, mkdir, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { isPathComponentName, resolveProfiles } from "../skill-profiles.js";
import { repoRoot, skillsRuntime, createFixture, runSkills } from "./skills-helpers.mjs";
import { deliveryBase, cleanupBase, prPublishBase, prCreateBase, prReviewBase, createBase, reviewBases, startBase, verifySwitch } from "./fixtures/task-triage/switch.mjs";
import { calls, targets, example } from "./fixtures/task-triage/cases.mjs";
import { controller } from "./fixtures/task-triage/controller.mjs";
import { checkCommands } from "./fixtures/task-triage/commands.mjs";
import { loadTrial, prepareTrial } from "./fixtures/task-triage/package.mjs";
import { catalog } from "./fixtures/task-triage/public-calls.mjs";
import { deliveryGuides, local, providers, triageGuides } from "./skills-current.mjs";

const require = createRequire(import.meta.url);

// Export fixtures never read the real identity or marker file: git sees only a
// fixture global config (no system config, no repository above the fixture),
// and HOME and XDG_CONFIG_HOME point into the fixture.
async function createExportFixture() {
  const fixture = await createFixture();
  const dotfiles = fixture.dotfiles;
  const gitConfig = path.join(fixture.root, "gitconfig");
  const xdgConfig = path.join(fixture.root, "xdg-config");
  await writeFile(gitConfig, "");
  await mkdir(xdgConfig, { recursive: true });
  const env = {
    ...fixture.env,
    ...(process.platform === "win32" ? { USERPROFILE: fixture.home } : {}),
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CEILING_DIRECTORIES: fixture.root,
    XDG_CONFIG_HOME: xdgConfig,
  };
  delete env.SETUP_EXPORT_PERSONAL_MARKERS_FILE;
  delete env.SETUP_DRY_RUN;
  delete env.GIT_DIR;

  await rm(path.join(dotfiles, "skills"), { recursive: true, force: true });
  await writeSkill(dotfiles, "alpha", "Read `../beta/references/guide.md` before acting.\n");
  await writeSkill(dotfiles, "beta", "Run `node ../gamma/scripts/check.mjs`.\n");
  await mkdir(path.join(dotfiles, "skills", "local", "beta", "references"), { recursive: true });
  await writeFile(path.join(dotfiles, "skills", "local", "beta", "references", "guide.md"), "Guide.\n");
  await writeSkill(dotfiles, "gamma", "Leaf skill.\n");
  await mkdir(path.join(dotfiles, "skills", "local", "gamma", "scripts"), { recursive: true });
  await writeFile(path.join(dotfiles, "skills", "local", "gamma", "scripts", "check.mjs"), "#!/usr/bin/env node\n", { mode: 0o755 });
  await chmod(path.join(dotfiles, "skills", "local", "gamma", "scripts", "check.mjs"), 0o755);
  await writeSkill(dotfiles, "delta", "Hand off to `epsilon` when asked.\n");
  await mkdir(path.join(dotfiles, "skills", "local", "delta", "evals", "files"), { recursive: true });
  await writeFile(path.join(dotfiles, "skills", "local", "delta", "evals", "files", "fixture.md"), "See ../zeta/SKILL.md.\n");
  await writeSkill(dotfiles, "epsilon", "Named only.\n");
  await writeSkill(dotfiles, "zeta", "Only an eval fixture links here.\n");

  await writeProfile(dotfiles, "base", {
    description: "Base",
    external: [
      { source: "owner/one", skills: ["ext-a", "ext-b"] },
      { source: "owner/two", skills: ["ext-c"] },
    ],
    local: ["delta"],
  });
  await writeProfile(dotfiles, "work", { description: "Work", includes: ["base"], external: [], local: ["alpha"] });

  await mkdir(path.join(dotfiles, "ai-rules", "base"), { recursive: true });
  await mkdir(path.join(dotfiles, "ai-rules", "agents"), { recursive: true });
  await writeFile(path.join(dotfiles, "ai-rules", "base", "global.md"), "# Global\n\nShared rule.\n");
  await writeFile(path.join(dotfiles, "ai-rules", "agents", "codex.md"), "\n");
  await writeFile(path.join(dotfiles, "ai-rules", "agents", "claude.md"), "Claude rule.\n");

  // Personal configuration that must never reach a bundle.
  for (const [relative, content] of [
    ["claude/settings.json", "{}\n"],
    ["codex/config.toml", "model = 'x'\n"],
    ["codex/profiles/work.toml", "x = 1\n"],
    ["claude/mcp/base.json", "{}\n"],
  ]) {
    await mkdir(path.dirname(path.join(dotfiles, relative)), { recursive: true });
    await writeFile(path.join(dotfiles, relative), content);
  }

  const outParent = path.join(fixture.root, "exports");
  await mkdir(outParent, { recursive: true });
  return { ...fixture, env, gitConfig, xdgConfig, outParent, out: path.join(outParent, "bundle") };
}

async function writeSkill(dotfiles, name, body) {
  const dir = path.join(dotfiles, "skills", "local", name);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: Test skill ${name}\n---\n\n${body}`);
}

async function writeProfile(dotfiles, name, profile) {
  await mkdir(path.join(dotfiles, "skills", "profiles"), { recursive: true });
  await writeFile(path.join(dotfiles, "skills", "profiles", `${name}.json`), `${JSON.stringify(profile, null, 2)}\n`);
}

function runExport(args, fixture, env = {}) {
  return spawnSync(process.execPath, [skillsRuntime, "export", ...args], {
    cwd: fixture.root,
    env: { ...fixture.env, ...env },
    encoding: "utf8",
  });
}

async function listTree(root) {
  const entries = [];
  async function walk(relative) {
    for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
      const child = path.posix.join(relative, entry.name);
      entries.push({ path: child, entry });
      if (entry.isDirectory()) {
        await walk(child);
      }
    }
  }
  await walk("");
  return entries;
}

async function readManifest(out) {
  return JSON.parse(await readFile(path.join(out, "skills-bundle.json"), "utf8"));
}

async function withFixture(body) {
  const fixture = await createExportFixture();
  try {
    await body(fixture);
  } finally {
    await fixture.cleanup();
  }
}

function assertOk(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

test("cleanup YAML runtime matches the pinned npm package", () => {
  assertOk(spawnSync(process.execPath, [path.join(repoRoot, "setup", "sync-cleanup-yaml.mjs"), "--check"], {
    encoding: "utf8",
  }));
});

test("exported Compose volume cleanup loads its bundled YAML runtime", () =>
  withFixture(async (fixture) => {
    const skill = "worktree-runtime-cleanup";
    const source = path.join(fixture.dotfiles, "skills", "local", skill);
    await cp(path.join(repoRoot, "skills", "local", skill), source, { recursive: true });
    await writeProfile(fixture.dotfiles, "cleanup", { description: "Cleanup", external: [], local: [skill] });
    assertOk(runExport(["--profile", "cleanup", "--out", fixture.out], fixture));
    await rm(source, { recursive: true });

    const deployed = path.join(fixture.out, "skills", skill);
    const manifest = await readManifest(fixture.out);
    assert.ok(manifest.files.includes("skills/worktree-runtime-cleanup/vendor/yaml/LICENSE"));
    const helper = path.join(deployed, "scripts", "remove-compose-volumes.mjs");
    const options = {
      cwd: fixture.out,
      env: { ...fixture.env, NODE_PATH: "", NODE_OPTIONS: "" },
      encoding: "utf8",
    };
    const result = spawnSync(process.execPath, [helper], options);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^Compose volume cleanup: usage: remove-compose-volumes\.mjs/);
    if (process.platform === "win32") {
      const apply = spawnSync(process.execPath, [helper, "apply", path.join(fixture.out, "confirmation.json"), "fixture"], options);
      assert.equal(apply.status, 1, apply.stderr);
      assert.match(apply.stderr, /requires POSIX confirmation checks; run cleanup through WSL/);
    }
  }));

// A provider export follows concrete relative references. Named delivery
// prerequisites such as design-preflight-with-docs still need the base profile.
for (const selection of [...providers.map(name => [name]), providers]) {
  const provider = selection.join(",");
  test(`provider baseline: ${provider} export closes over shared scripts and cleanup`, () =>
    withFixture(async (fixture) => {
      await cp(path.join(repoRoot, "skills"), path.join(fixture.dotfiles, "skills"), {
        recursive: true, filter: (source) => path.basename(source) !== "evals",
      });
      assertOk(runExport(["--profile", provider, "--out", fixture.out], fixture));
      const manifest = await readManifest(fixture.out);
      const guide = await readFile(path.join(fixture.out, "README.md"), "utf8");
      const [update, install] = guide.split("Copy every directory under");
      assert.ok(install);
      assert.match(update, /previous bundle.*ownership/);
      assert.match(update, /physical paths.*aliases/);
      assert.match(update, /Stop on .*edits/);
      assert.match(update, /verified backup.*outside/);
      assert.match(update, /only confirmed bundle directories/);
      assert.match(update, /vacant paths only.*Never overlay trees/);
      assert.match(update, /Merge.*rules/);
      assert.match(update, /fresh session/);
      for (const name of Object.values(calls)) {
        assert.ok(update.includes(name));
        assert.ok(update.includes(name.replace("-triage", "-review")));
        assert.ok(update.includes(name.replace("-triage", "-start")));
      }
      assert.match(update, /Restore the exact prior trees and rules/);
      assert.match(update, /references\/triage\.md/);
      const selected = [...new Set(selection.flatMap(name => local[name]))];
      const added = ["delivery-common", "worktree-runtime-cleanup"];
      assert.deepEqual(manifest.local.filter((s) => s.origin === "profile").map((s) => s.name).sort(), [...selected].sort());
      assert.deepEqual(manifest.local.filter((s) => s.origin === "dependency").map((s) => s.name).sort(), added);
      assert.deepEqual(manifest.external, selection.includes("azure-devops")
        ? [{ source: "github/awesome-copilot", skills: ["azure-devops-cli"] }] : []);
      assert.deepEqual((await readdir(path.join(fixture.out, "skills"))).sort(), [...selected, ...added].sort());
      const entries = [...selected, ...added].map((name) => name + "/SKILL.md");
      for (const file of [...entries, ...triageGuides, ...deliveryGuides]) {
        assert.equal(await readFile(path.join(fixture.out, "skills", file), "utf8"),
          await readFile(path.join(repoRoot, "skills/local", file), "utf8"), file);
      }
      for (const service of providers) {
        for (const guide of ["triage.md", "review.md", "start.md", "pr-create.md", "pr-publish.md", "worktree-cleanup.md", "task-delivery.md"]) {
          const relative = path.join(service + "-common", "references", guide);
          const file = path.join(fixture.out, "skills", relative);
          assert.equal(existsSync(file), selection.includes(service));
          if (selection.includes(service)) {
            assert.deepEqual(await readFile(file), await readFile(path.join(repoRoot, "skills/local", relative)));
          }
        }
      }
      for (const service of selection) {
        await checkCommands(path.join(fixture.out, "skills"), service === "github" ? "github" : "azure");
      }
    }));
}

test("provider baseline: standalone guidance follows included entries and missing providers", () =>
  withFixture(async fixture => {
    await useRepositorySources(fixture);
    for (const [exclude, included, absent] of [
      ["task-spec-review", "github-issue-triage", "github-issue-review"],
      ["task-triage", "github-issue-review", "github-issue-triage"],
      ["task-start", "github-issue-review", "github-issue-start"],
      ["task-delivery", "github-issue-review", "github-issue-delivery"],
      ["worktree-cleanup", "github-issue-review", "github-worktree-cleanup"],
      ["pr-publish", "github-issue-review", "github-pr-publish"],
      ["pr-create", "github-issue-review", "github-pr-create"],
      ["pr-review", "github-issue-review", "github-pr-review"],
      ["task-create", "github-issue-review", "github-issue-create"],
    ]) {
      const out = path.join(fixture.outParent, exclude);
      assertOk(runExport(["--profile", "github", "--exclude", exclude, "--out", out], fixture));
      const guide = await readFile(path.join(out, "README.md"), "utf8");
      assert.ok(guide.includes(included));
      assert.ok(!guide.includes("`" + absent + "`"), absent);
      assert.match(guide, /Leave excluded workflows and their callers alone/);
      assert.equal(existsSync(path.join(out, "skills", exclude)), false);
      if (exclude === "task-spec-review") assert.match(guide, /moves from Review to the service's common package/);
    }
    const onlyStart = path.join(fixture.outParent, "only-start");
    assertOk(runExport(["--profile", "github", "--exclude", "task-triage", "--exclude", "task-spec-review", "--exclude", "task-create",
      "--out", onlyStart], fixture));
    const instructions = await readFile(path.join(onlyStart, "README.md"), "utf8");
    assert.match(instructions, /For `task-start`, retire `github-issue-start` and `azure-devops-work-item-start`/);
    assert.doesNotMatch(instructions, /github-issue-(triage|review|create)/);
    const out = path.join(fixture.outParent, "without-github");
    assertOk(runExport(["--profile", "github,azure-devops", "--exclude", "github-common", "--out", out], fixture));
    assert.equal(existsSync(path.join(out, "skills/github-common")), false);
    assert.ok(existsSync(path.join(out, "skills/azure-devops-common/references/review.md")));
    assert.match(await readFile(path.join(out, "README.md"), "utf8"), /excluded, stop requests for that service/);
    // Each entry's own command stops in the exported bundle.
    const stops = async (bundle, remote, entries) => {
      const cwd = mkdtempSync(path.join(fixture.outParent, "checkout-"));
      for (const args of [["init", "-q"], ["remote", "add", "origin", remote]]) {
        assert.equal(spawnSync("git", args, { cwd }).status, 0);
      }
      for (const name of entries) {
        const body = await readFile(path.join(bundle, "skills", name, "SKILL.md"), "utf8");
        const guide = body.match(/`node <target-script> --guide ([a-z-]+)`/)?.[1];
        const link = body.match(/\]\((\.\.\/[a-z-]+\/scripts\/resolve-task-target\.mjs)\)/)?.[1];
        assert.ok(guide && link, name);
        const check = spawnSync(process.execPath, [path.join(bundle, "skills", name, link), "--guide", guide], { cwd, encoding: "utf8" });
        assert.equal(check.status, 3, name + check.stderr);
        assert.equal(JSON.parse(check.stdout).verdict, "missing-guide", name);
        assert.match(body.replace(/\s+/g, " "), /Continue only on a printed verdict `resolved`, with its target and guide alone\. Otherwise stop and report the reason/, name);
      }
    };
    await stops(out, "https://github.com/example/demo.git",
      ["task-delivery", "worktree-cleanup", "pr-publish", "pr-create", "pr-review", "task-spec-review", "task-triage", "task-start", "task-create"]);
    // Like GitHub, an excluded Azure service package leaves that route unavailable.
    const result = runExport(["--profile", "azure-devops", "--exclude", "azure-devops-common",
      "--out", fixture.out], fixture);
    assertOk(result);
    assert.equal(existsSync(path.join(fixture.out, "skills/azure-devops-common")), false);
    await stops(fixture.out, "https://dev.azure.com/example/demo/_git/export", ["task-delivery"]);
  }));

test("provider baseline: partial task updates stop before moving either side of a changed call", () =>
  withFixture(async fixture => {
    await useRepositorySources(fixture);
    const delivery = "task-delivery";
    for (const profile of providers) {
      const scenarios = [
        ["worktree-cleanup"],
        ["pr-publish"],
        ["pr-create"],
        ["pr-review"],
        ["task-start"],
        ["task-create"],
        ["task-create", "task-start", "task-spec-review", "task-triage", "pr-review", "pr-create", "pr-publish", "worktree-cleanup"],
        // GitHub PR creation and publication link to Delivery's screenshot rules.
        [delivery, "pr-create", "pr-publish"],
        ["task-triage"],
      ];
      if (profile === "github") scenarios.push(["github-common"]);
      for (const excluded of scenarios) {
        const out = path.join(fixture.outParent, profile + "-" + excluded.join("-"));
        const args = excluded.flatMap(name => ["--exclude", name]);
        assertOk(runExport(["--profile", profile, ...args, "--out", out], fixture));
        const names = (await readManifest(out)).local.map(skill => skill.name);
        for (const name of local[profile]) assert.equal(names.includes(name), !excluded.includes(name), name);
        if (!excluded.includes("worktree-cleanup")) {
          for (const file of ["delivery-common/scripts/check-branch-name.mjs", "delivery-common/scripts/check-cleanup-targets.mjs",
            "delivery-common/references/worktree-cleanup.md", "worktree-runtime-cleanup/SKILL.md"]) {
            assert.ok(existsSync(path.join(out, "skills", file)), file);
          }
        }
        const readme = await readFile(path.join(out, "README.md"), "utf8");
        const [update, fresh] = readme.split("### Fresh install only");
        assert.ok(fresh, out);
        assert.match(fresh, /Keep intentional exclusions.*remains unavailable/);
        assert.match(fresh, /Copy every directory under .*vacant/);
        assert.doesNotMatch(update, /Copy every directory under/);
        const [check, move] = update.split("Move aside");
        assert.ok(move, out);
        assert.doesNotMatch(check, /Copy the checked|, retire `/);
        assert.match(check, /Before moving anything.*included and retained callers/);
        assert.match(check, /Stop if .*caller.*requires or recommends.*task-create.*task-start/);
        assert.match(check, /replace or retire an entry or guide a retained caller still needs/);
        assert.match(check, /excluded caller, workflow or shared package/);
        assert.match(check, /On a mismatch, re-export.*affected provider profiles.*without.*exclusions/);
        const instructions = check.split("### Updating an existing installation")[1];
        assert.ok(instructions);
        for (const name of [delivery, "task-create", "references/create.md", "references/triage.md", profile + "-common"]) {
          assert.ok(instructions.includes(name), name);
        }
        assert.match(check, /references\/task-delivery.md.*compare-pr-diff.*pr-screenshots.*merge-and-state/s);
        assert.match(check, /Stop if any retained caller or delegated phase needs a different name/);
        assert.equal(move.includes("For `task-delivery`, retire"), !excluded.includes(delivery));
        assert.ok(check.includes("references/worktree-cleanup.md"));
        assert.match(check, /Stop if any caller would lose its matching cleanup procedure/);
        assert.equal(move.includes("For `worktree-cleanup`, retire"), !excluded.includes("worktree-cleanup"));
        assert.ok(check.includes("references/pr-publish.md"));
        assert.equal(move.includes("For `pr-publish`, retire"), !excluded.includes("pr-publish"));
        assert.match(check, /Match `pr-create` to `references\/pr-create\.md`/);
        assert.match(check, /Stop if the switch would leave Publish without its matching Create entry, guide or helper/);
        assert.equal(move.includes("For `pr-create`, retire"), !excluded.includes("pr-create"));
        assert.match(check, /retained `pr-review`.*references\/pr-review\.md/);
        assert.equal(move.includes("For `pr-review`, retire"), !excluded.includes("pr-review"));
        assert.equal(move.includes("For `task-create`, retire"), !excluded.includes("task-create"));
        assert.equal(move.includes("For `task-start`, retire"), !excluded.includes("task-start"));
      }
    }
  }));

// Request the historical packages explicitly and fail on missing history.
if (process.env.TRIAGE_COMPARE === "1") {
  for (const selection of [...providers.map(name => [name]), providers]) {
    test("provider baseline: switch and recover task-triage " + selection, () =>
      withFixture(fixture => verifySwitch(fixture, selection, runExport)));
    test("provider baseline: switch and recover task-delivery " + selection, () =>
      withFixture(fixture => verifySwitch(fixture, selection, runExport, deliveryBase)));
    test("provider baseline: switch and recover worktree-cleanup " + selection, () =>
      withFixture(fixture => verifySwitch(fixture, selection, runExport, cleanupBase)));
    test("provider baseline: switch and recover pr-publish " + selection, () =>
      withFixture(fixture => verifySwitch(fixture, selection, runExport, prPublishBase)));
    test("provider baseline: switch and recover pr-create " + selection, () =>
      withFixture(fixture => verifySwitch(fixture, selection, runExport, prCreateBase)));
    test("provider baseline: switch and recover pr-review " + selection, () =>
      withFixture(fixture => verifySwitch(fixture, selection, runExport, prReviewBase)));
    test("provider baseline: switch and recover task-create " + selection, () =>
      withFixture(fixture => verifySwitch(fixture, selection, runExport, createBase)));
    test("provider baseline: switch and recover task-start " + selection, () =>
      withFixture(fixture => verifySwitch(fixture, selection, runExport, startBase)));
    for (const base of reviewBases) {
      test(`provider baseline: switch and recover task-spec-review ${selection} from ${base.slice(0, 12)}`, () =>
        withFixture(fixture => verifySwitch(fixture, selection, runExport, base)));
    }
  }

  for (const rev of ["d90b79d7a6792786ebb91dd84e5ee2257fdfbe12", "1279e1c40a32867e7b1fb9d35380f5e5a025ed51"]) {
    test("provider baseline: compare triage commands " + rev, () => withFixture(async fixture => {
      const archive = spawnSync("git", ["archive", rev, "skills"], {
        cwd: repoRoot, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1" },
      });
      assert.equal(archive.status, 0, archive.stderr.toString());
      const unpack = spawnSync("tar", ["-xf", "-"], { input: archive.stdout, cwd: fixture.dotfiles });
      assert.equal(unpack.status, 0, unpack.stderr.toString());
      assertOk(runExport(["--profile", "github,azure-devops", "--out", fixture.out], fixture));
      const root = path.join(fixture.out, "skills");
      const historical = rev.startsWith("d90b");
      const gh = await checkCommands(root, "github", rev);
      const az = await checkCommands(root, "azure", rev);
      assert.deepEqual(gh, { missing: historical ? ["gh repo view", "gh pr list", "gh pr view"] : ["gh repo view"],
        unmatched: historical ? 3 : 1 });
      const missing = ["az repos show", "az boards query", "az boards work-item"];
      if (historical) missing.push("az boards work-item", "az repos pr", "az repos pr");
      missing.push("az boards work-item", "az devops invoke", "az repos ref");
      assert.deepEqual(az, { missing, unmatched: historical ? 6 : 5 });
    }));
  }
}

test("provider baseline: the retired Beads profile cannot be exported", () =>
  withFixture(async (fixture) => {
    await useRepositorySources(fixture);
    const result = runExport(["--profile", "beads", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /unknown profile beads/);
    assert.equal(existsSync(fixture.out), false);
  }));

test("export resolves profiles and writes skills, rules, README, and manifest", () =>
  withFixture(async (fixture) => {
    const result = runExport(["--profile", "work", "--out", fixture.out], fixture);
    assertOk(result);

    const manifest = await readManifest(fixture.out);
    assert.equal(manifest.schemaVersion, 1);
    assert.equal(manifest.generatedBy, "dotfiles setup skills export");
    assert.deepEqual(manifest.requestedProfiles, ["work"]);
    assert.deepEqual(manifest.expandedProfiles, ["base", "work"]);
    assert.deepEqual(manifest.agents, ["codex", "claude-code"]);
    assert.deepEqual(manifest.external, [
      { source: "owner/one", skills: ["ext-a", "ext-b"] },
      { source: "owner/two", skills: ["ext-c"] },
    ]);
    assert.deepEqual(manifest.rules, ["AGENTS.md", "CLAUDE.md"]);

    const tree = await listTree(fixture.out);
    const files = tree.filter((item) => item.entry.isFile()).map((item) => item.path).sort();
    assert.deepEqual(manifest.files, files);
    assert.deepEqual(
      tree.filter((item) => item.entry.isSymbolicLink()).map((item) => item.path),
      [],
      "bundle must not contain symbolic links",
    );

    const readme = await readFile(path.join(fixture.out, "README.md"), "utf8");
    assert.match(readme, /npx skills add owner\/one --skill ext-a --skill ext-b --agent codex --agent claude-code/);
    assert.match(readme, /npx skills add owner\/two --skill ext-c/);
    assert.match(readme, /~\/\.claude\/skills\//);
    assert.match(readme, /~\/\.agents\/skills\//);
    assert.match(readme, /AGENTS\.md/);
    assert.match(readme, /CLAUDE\.md/);
    assert.match(readme, /Node\.js/);

    assert.equal(await readFile(path.join(fixture.out, "AGENTS.md"), "utf8"), "# Global\n\nShared rule.\n\n");
    assert.equal(await readFile(path.join(fixture.out, "CLAUDE.md"), "utf8"), "# Global\n\nShared rule.\n\n---\n\nClaude rule.\n\n");
  }));

test("export writes only the selected agent's rules", () =>
  withFixture(async (fixture) => {
    assertOk(runExport(["--profile", "base", "--agent", "codex", "--out", fixture.out], fixture));
    assert.ok(existsSync(path.join(fixture.out, "AGENTS.md")));
    assert.ok(!existsSync(path.join(fixture.out, "CLAUDE.md")));
    const readme = await readFile(path.join(fixture.out, "README.md"), "utf8");
    assert.doesNotMatch(readme, /claude-code|task-triage/);
  }));

test("export never includes personal configuration", () =>
  withFixture(async (fixture) => {
    assertOk(runExport(["--profile", "work", "--out", fixture.out], fixture));
    const files = (await listTree(fixture.out)).filter((item) => item.entry.isFile()).map((item) => item.path);
    for (const file of files) {
      assert.ok(
        ["README.md", "skills-bundle.json", "AGENTS.md", "CLAUDE.md"].includes(file) || file.startsWith("skills/"),
        `unexpected bundle file ${file}`,
      );
      assert.doesNotMatch(file, /settings\.json|config\.toml|profiles\/|mcp/);
    }
  }));

test("export adds linked local skills transitively and reports them", () =>
  withFixture(async (fixture) => {
    const result = runExport(["--profile", "work", "--out", fixture.out], fixture);
    assertOk(result);
    assert.match(result.stdout, /Added as a dependency: beta \(required by alpha\)/);
    assert.match(result.stdout, /Added as a dependency: gamma \(required by beta\)/);

    const manifest = await readManifest(fixture.out);
    assert.deepEqual(manifest.local, [
      { name: "alpha", origin: "profile" },
      { name: "beta", origin: "dependency", requiredBy: ["alpha"] },
      { name: "delta", origin: "profile" },
      { name: "gamma", origin: "dependency", requiredBy: ["beta"] },
    ]);
    // A bare name is not a dependency, and evals/ is neither copied nor scanned.
    assert.ok(!existsSync(path.join(fixture.out, "skills", "epsilon")));
    assert.ok(!existsSync(path.join(fixture.out, "skills", "zeta")));
    assert.ok(!existsSync(path.join(fixture.out, "skills", "delta", "evals")));
  }));

test("export copies whole skill directories and keeps executable bits", () =>
  withFixture(async (fixture) => {
    assertOk(runExport(["--profile", "work", "--out", fixture.out], fixture));
    assert.ok(existsSync(path.join(fixture.out, "skills", "beta", "references", "guide.md")));
    const script = path.join(fixture.out, "skills", "gamma", "scripts", "check.mjs");
    if (process.platform !== "win32") {
      assert.equal((await stat(script)).mode & 0o777, 0o755);
      assert.equal((await stat(path.join(fixture.out, "skills", "gamma", "SKILL.md"))).mode & 0o111, 0);
    }
  }));

test("export fails on a symbolic link inside a selected skill", { skip: process.platform === "win32" }, () =>
  withFixture(async (fixture) => {
    await symlink("SKILL.md", path.join(fixture.dotfiles, "skills", "local", "delta", "alias.md"));
    const result = runExport(["--profile", "base", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /local skill delta contains a symbolic link or special file: alias\.md/);
    assert.ok(!existsSync(fixture.out));
  }));

test("export --exclude drops local and external skills", () =>
  withFixture(async (fixture) => {
    const result = runExport(["--profile", "work", "--exclude", "delta,ext-c", "--exclude", "ext-a", "--out", fixture.out], fixture);
    assertOk(result);
    const manifest = await readManifest(fixture.out);
    assert.deepEqual(manifest.local.map((skill) => skill.name), ["alpha", "beta", "gamma"]);
    assert.deepEqual(manifest.excluded, ["delta", "ext-a", "ext-c"]);
    assert.deepEqual(manifest.external, [{ source: "owner/one", skills: ["ext-b"] }]);
    const readme = await readFile(path.join(fixture.out, "README.md"), "utf8");
    assert.doesNotMatch(readme, /owner\/two|ext-a/);
  }));

test("export --exclude of a dependency fails naming both skills", () =>
  withFixture(async (fixture) => {
    const result = runExport(["--profile", "work", "--exclude", "gamma", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /gamma is required by beta/);
    assert.ok(!existsSync(fixture.out));

    const direct = runExport(["--profile", "work", "--exclude", "beta", "--out", fixture.out], fixture);
    assert.notEqual(direct.status, 0);
    assert.match(direct.stderr, /beta is required by alpha/);
  }));

test("export --exclude rejects names the profiles do not select", () =>
  withFixture(async (fixture) => {
    const result = runExport(["--profile", "base", "--exclude", "epsilon", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /do not include: epsilon/);
  }));

async function assertPersonalFailure(fixture, env, pattern) {
  const result = runExport(["--profile", "work", "--out", fixture.out], fixture, env);
  assert.notEqual(result.status, 0, "personal data check must fail the export");
  assert.match(result.stderr, pattern);
  assert.ok(!existsSync(fixture.out), "a failed check must not create the output directory");
  assert.deepEqual(await readdir(fixture.outParent), [], "a failed check must remove its staging directory");
  return result;
}

test("personal data check rejects the home path", () =>
  withFixture(async (fixture) => {
    await writeFile(path.join(fixture.dotfiles, "skills", "local", "gamma", "notes.md"), `Path ${fixture.home}/work\n`);
    const result = await assertPersonalFailure(fixture, {}, /skills\/gamma\/notes\.md: home path/);
    assert.ok(!result.stderr.includes(fixture.home), "the check must not print the home path");
  }));

async function assertHomeMarker(fixture, home, written = home) {
  const notes = path.join(fixture.dotfiles, "skills", "local", "gamma", "notes.md");
  await writeFile(notes, `See ${written}\n`);
  const env = { SETUP_HOME: home };
  await assertPersonalFailure(fixture, env, /skills\/gamma\/notes\.md: home path/);
  const result = runExport(["--profile", "work", "--out", fixture.out, "--agent", written], fixture, env);
  assert.notEqual(result.status, 0);
  assert.equal(result.stderr.trim(), "unsupported skills agent: <home>");
}

test("export detects and redacts the literal SETUP_HOME spelling", () =>
  withFixture(async (fixture) => {
    // A backslash in a POSIX name is literal; Windows accepts mixed separators.
    const homeName = process.platform === "win32" ? "fixture/home" : "fixture\\home";
    const nativeHome = `fixture-parent${path.sep}.${path.sep}fixture-home`;
    for (const home of [nativeHome, `fixture-parent${path.sep}./${homeName}`]) {
      await mkdir(path.resolve(fixture.root, home), { recursive: true });
      await assertHomeMarker(fixture, home);
    }
  }));

test("personal data check rejects git user.name and user.email case-insensitively", () =>
  withFixture(async (fixture) => {
    await writeFile(fixture.gitConfig, "[user]\n\tname = Fixture Person\n\temail = fixture.person@example.test\n");
    await writeFile(path.join(fixture.dotfiles, "skills", "local", "alpha", "credit.md"), "By fixture person.\n");
    const nameResult = await assertPersonalFailure(fixture, {}, /skills\/alpha\/credit\.md: git user\.name/);
    assert.doesNotMatch(nameResult.stderr, /Fixture Person/i);

    await writeFile(path.join(fixture.dotfiles, "skills", "local", "alpha", "credit.md"), "Mail FIXTURE.PERSON@example.test.\n");
    await assertPersonalFailure(fixture, {}, /skills\/alpha\/credit\.md: git user\.email/);
  }));

test("personal data check reads the marker file under XDG_CONFIG_HOME without printing markers", () =>
  withFixture(async (fixture) => {
    await mkdir(path.join(fixture.xdgConfig, "dotfiles"), { recursive: true });
    await writeFile(path.join(fixture.xdgConfig, "dotfiles", "export-personal-markers"), "# comment\n\nsecret-handle\n");
    await writeFile(path.join(fixture.dotfiles, "ai-rules", "base", "global.md"), "Ask Secret-Handle.\n");
    const result = await assertPersonalFailure(fixture, {}, /AGENTS\.md: personal marker on line 3 of the marker file/);
    assert.doesNotMatch(result.stderr, /secret-handle/i);
  }));

test("personal marker file defaults to HOME/.config without XDG_CONFIG_HOME", () =>
  withFixture(async (fixture) => {
    await mkdir(path.join(fixture.home, ".config", "dotfiles"), { recursive: true });
    await writeFile(path.join(fixture.home, ".config", "dotfiles", "export-personal-markers"), "leaf skill\n");
    const env = { ...fixture.env };
    delete env.XDG_CONFIG_HOME;
    const result = spawnSync(process.execPath, [skillsRuntime, "export", "--profile", "work", "--out", fixture.out], {
      cwd: fixture.root,
      env,
      encoding: "utf8",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /skills\/gamma\/SKILL\.md: personal marker on line 1/);
  }));

test("SETUP_EXPORT_PERSONAL_MARKERS_FILE overrides the marker file and must exist", () =>
  withFixture(async (fixture) => {
    const markers = path.join(fixture.root, "markers.txt");
    await writeFile(markers, "leaf skill\n");
    await assertPersonalFailure(fixture, { SETUP_EXPORT_PERSONAL_MARKERS_FILE: markers }, /skills\/gamma\/SKILL\.md: personal marker on line 1/);

    const missing = runExport(["--profile", "work", "--out", fixture.out], fixture, {
      SETUP_EXPORT_PERSONAL_MARKERS_FILE: path.join(fixture.root, "missing.txt"),
    });
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /SETUP_EXPORT_PERSONAL_MARKERS_FILE names a missing file/);
    assert.deepEqual(await readdir(fixture.outParent), []);
  }));

async function linkToNestedDirectory(root) {
  const target = path.join(root, "physical", "nested");
  const link = path.join(root, "fixture-link");
  await mkdir(target, { recursive: true });
  await symlink(target, link, process.platform === "win32" ? "junction" : "dir");
  return `fixture-link${path.sep}..`;
}

test("export follows links before dot-dot in default and override marker paths", () =>
  withFixture(async (fixture) => {
    const base = path.join(fixture.root, "config-root");
    const linkedParent = await linkToNestedDirectory(base);
    const shadow = path.join(base, "dotfiles");
    const physical = path.join(base, "physical", "dotfiles");
    await mkdir(shadow);
    await mkdir(physical);
    await writeFile(path.join(shadow, "export-personal-markers"), "shared rule\n");
    const xdg = { XDG_CONFIG_HOME: `${base}${path.sep}${linkedParent}` };
    const absentOut = path.join(fixture.root, "no-marker-bundle");
    assertOk(runExport(["--profile", "work", "--out", absentOut], fixture, xdg));

    await writeFile(path.join(physical, "export-personal-markers"), "leaf skill\n");
    for (const env of [
      xdg,
      { SETUP_EXPORT_PERSONAL_MARKERS_FILE: `config-root${path.sep}${linkedParent}${path.sep}dotfiles${path.sep}export-personal-markers` },
    ]) {
      const result = await assertPersonalFailure(fixture, env, /skills\/gamma\/SKILL\.md: personal marker on line 1/);
      assert.doesNotMatch(result.stderr, /leaf skill/i);
    }
  }));

test("Windows marker lookup does not require a DOS volume name", async () => {
  const volume = String.raw`\\?\Volume{00000000-0000-0000-0000-000000000001}`;
  const marker = "fixture-private-marker";
  const directory = (ino) => ({ dev: 1n, ino, isDirectory: () => true, isSymbolicLink: () => false });
  const file = { dev: 1n, ino: 3n, isDirectory: () => false, isSymbolicLink: () => false, isFile: () => true };
  const nested = directory(2n);
  const home = "C:\\home";
  const link = "C:\\link";
  const rootLink = "C:\\volume-link";
  const defaultPath = volume + "\\dotfiles\\export-personal-markers";
  const entries = new Map([
    [volume + "\\nested", nested],
    [volume + "\\markers", file],
    [volume + "\\dotfiles", directory(5n)],
    [defaultPath, file],
    ["C:", directory(4n)],
    [link, { isSymbolicLink: () => true }],
    [rootLink, { isSymbolicLink: () => true }],
    [link + "\\markers", file],
  ]);
  const reads = [];
  const nativeLookups = [];
  const statEntry = (name) => {
    const entry = name.replace(/\\$/, "");
    if (entry === volume) {
      throw Object.assign(new Error("fixture volume device cannot be statted"), { code: "EACCES" });
    }
    return entries.get(entry);
  };
  const fs = {
    lstatSync: statEntry,
    statSync: (name) => {
      if (name === link) return nested;
      if (name === rootLink) return directory(1n);
      return statEntry(name);
    },
    realpathSync: {
      native: (name) => {
        if (name === home) {
          return home;
        }
        nativeLookups.push(name);
        throw Object.assign(new Error("fixture has no DOS volume name"), { code: "ENOENT" });
      },
    },
    readlinkSync: (name) => {
      assert.ok(name === link || name === rootLink);
      return "\\??\\" + volume.slice(4) + (name === link ? "\\nested" : "\\");
    },
    readFileSync: (name) => {
      assert.equal(entries.get(name), file);
      reads.push(name);
      return Buffer.from(marker + "\n");
    },
  };
  const sandbox = {
    exports: {},
    Buffer,
    TextDecoder,
    process: { platform: "win32" },
    require(name) {
      switch (name) {
        case "node:fs": return fs;
        case "node:path": return path.win32;
        case "node:os": return { homedir: () => home, userInfo: () => ({ homedir: home }) };
        case "node:child_process": return { spawnSync: () => ({ status: 1 }) };
        case "./skill-profiles": return require("../skill-profiles.js");
        default: return require(name);
      }
    },
  };
  runInNewContext(await readFile(path.join(repoRoot, "setup", "skills-export.js"), "utf8"), sandbox);
  for (const [env, selected, canonicalized] of [
    [{ XDG_CONFIG_HOME: volume }, defaultPath, []],
    [{ SETUP_EXPORT_PERSONAL_MARKERS_FILE: volume + "\\markers" }, volume + "\\markers", []],
    [{ SETUP_EXPORT_PERSONAL_MARKERS_FILE: link + "\\markers" }, link + "\\markers", []],
    [{ SETUP_EXPORT_PERSONAL_MARKERS_FILE: link + "\\..\\markers" }, volume + "\\markers", [link]],
    [{ SETUP_EXPORT_PERSONAL_MARKERS_FILE: rootLink + "\\..\\markers" }, volume + "\\markers", [rootLink]],
  ]) {
    // An invalid agent echoes its name only after the marker file is loaded.
    const args = ["--profile", "work", "--out", "C:\\bundle", "--agent", marker];
    assert.throws(() => sandbox.exports.runExportCommand(args, {
      dotfilesRoot: "C:\\fixture",
      home,
      env,
      gitCommand: () => "git",
    }), /^Error: unsupported skills agent: <redacted>$/);
    assert.equal(reads.pop(), selected);
    assert.deepEqual(nativeLookups.splice(0), canonicalized);
  }
});

test("export refuses a non-empty output directory without --force", () =>
  withFixture(async (fixture) => {
    await mkdir(fixture.out);
    await writeFile(path.join(fixture.out, "notes.txt"), "mine\n");
    const result = runExport(["--profile", "base", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /output directory is not empty/);

    const forced = runExport(["--profile", "base", "--out", fixture.out, "--force"], fixture);
    assert.notEqual(forced.status, 0);
    assert.match(forced.stderr, /no valid skills-bundle\.json/);
    assert.deepEqual(await readdir(fixture.out), ["notes.txt"]);
  }));

test("export writes into an existing empty directory", () =>
  withFixture(async (fixture) => {
    await mkdir(fixture.out);
    assertOk(runExport(["--profile", "base", "--out", fixture.out], fixture));
    assert.ok(existsSync(path.join(fixture.out, "skills-bundle.json")));
  }));

test("export --force replaces a previous bundle and drops stale skills", () =>
  withFixture(async (fixture) => {
    assertOk(runExport(["--profile", "work", "--out", fixture.out], fixture));
    assert.ok(existsSync(path.join(fixture.out, "skills", "alpha")));
    assertOk(runExport(["--profile", "base", "--out", fixture.out, "--force"], fixture));
    assert.ok(!existsSync(path.join(fixture.out, "skills", "alpha")));
    assert.deepEqual((await readManifest(fixture.out)).requestedProfiles, ["base"]);
    assert.deepEqual((await readdir(fixture.outParent)).sort(), ["bundle"]);
  }));

test("export --force refuses a previous bundle with entries it did not write", () =>
  withFixture(async (fixture) => {
    assertOk(runExport(["--profile", "work", "--out", fixture.out], fixture));
    await writeFile(path.join(fixture.out, "skills", "alpha", "my-notes.md"), "mine\n");
    await mkdir(path.join(fixture.out, ".git"));
    const result = runExport(["--profile", "base", "--out", fixture.out, "--force"], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /entries not written by skills export: \.git\/, skills\/alpha\/my-notes\.md/);
    assert.ok(existsSync(path.join(fixture.out, "skills", "alpha", "my-notes.md")));
    assert.deepEqual((await readManifest(fixture.out)).requestedProfiles, ["work"]);
  }));

test("a failed export leaves a previous bundle unchanged", () =>
  withFixture(async (fixture) => {
    assertOk(runExport(["--profile", "work", "--out", fixture.out], fixture));
    const before = await readFile(path.join(fixture.out, "skills-bundle.json"), "utf8");
    await writeFile(path.join(fixture.dotfiles, "skills", "local", "gamma", "notes.md"), `Path ${fixture.home}\n`);
    const result = runExport(["--profile", "work", "--out", fixture.out, "--force"], fixture);
    assert.notEqual(result.status, 0);
    assert.equal(await readFile(path.join(fixture.out, "skills-bundle.json"), "utf8"), before);
    assert.ok(!existsSync(path.join(fixture.out, "skills", "gamma", "notes.md")));
    assert.deepEqual(await readdir(fixture.outParent), ["bundle"]);
  }));

test("export dry run writes nothing", () =>
  withFixture(async (fixture) => {
    const result = runExport(["--profile", "work", "--out", fixture.out], fixture, { SETUP_DRY_RUN: "1" });
    assertOk(result);
    assert.match(result.stdout, /DRY-RUN write skills bundle/);
    assert.deepEqual(await readdir(fixture.outParent), []);
  }));

test("export refuses an output directory inside the dotfiles repository", () =>
  withFixture(async (fixture) => {
    const result = runExport(["--profile", "base", "--out", path.join(fixture.dotfiles, "bundle")], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /must be outside the dotfiles repository/);
  }));

test("export validates its arguments", () =>
  withFixture(async (fixture) => {
    assert.match(runExport(["--out", fixture.out], fixture).stderr, /--profile is required/);
    assert.match(runExport(["--profile", "base"], fixture).stderr, /--out is required/);
    assert.match(runExport(["--profile", "base", "--out", fixture.out, "--agent", "claude"], fixture).stderr, /unsupported skills agent: claude/);
    assert.match(runExport(["--profile", "base", "--out", fixture.out, "--copy"], fixture).stderr, /Unknown skills export argument: --copy/);
    assert.match(runExport(["--profile", "nope", "--out", fixture.out], fixture).stderr, /unknown profile nope/);
  }));

// Real profiles: copy this repository's skills and rules into the fixture so
// the export reads them without touching the real identity.
async function useRepositorySources(fixture, filter) {
  for (const relative of ["skills", "ai-rules"]) {
    await rm(path.join(fixture.dotfiles, relative), { recursive: true, force: true });
    await cp(path.join(repoRoot, relative), path.join(fixture.dotfiles, relative), { recursive: true, filter });
  }
}

test("repository bundles resolve every ../ link inside the bundle", () =>
  withFixture(async (fixture) => {
    await useRepositorySources(fixture);
    for (const profiles of ["base,github", "github", "azure-devops", "base"]) {
      const out = path.join(fixture.outParent, profiles.replace(/,/g, "-"));
      const result = runExport(["--profile", profiles, "--out", out], fixture);
      assertOk(result);
      const tree = await listTree(out);
      assert.deepEqual(tree.filter((item) => item.entry.isSymbolicLink()).map((item) => item.path), []);
      const skills = new Set((await readdir(path.join(out, "skills"))));
      const missing = [];
      for (const item of tree.filter((entry) => entry.entry.isFile() && entry.path.startsWith("skills/"))) {
        const text = await readFile(path.join(out, item.path), "utf8");
        for (const match of text.matchAll(/\.\.\/([A-Za-z0-9_][A-Za-z0-9._-]*)\/([A-Za-z0-9._/-]*)/g)) {
          const [, skill, rest] = match;
          if (!existsSync(path.join(repoRoot, "skills", "local", skill))) {
            continue;
          }
          const target = rest.replace(/[./]+$/, "");
          if (!skills.has(skill) || (target && !existsSync(path.join(out, "skills", skill, target)))) {
            missing.push(`${profiles}: ${item.path} -> ../${skill}/${target}`);
          }
        }
      }
      assert.deepEqual(missing, []);
    }
  }));

test("repository github bundle adds delivery-common and worktree-runtime-cleanup", () =>
  withFixture(async (fixture) => {
    await useRepositorySources(fixture);
    const result = runExport(["--profile", "github", "--out", fixture.out], fixture);
    assertOk(result);
    assert.match(result.stdout, /Added as a dependency: delivery-common \(required by .*task-delivery/);
    assert.match(result.stdout, /Added as a dependency: worktree-runtime-cleanup \(required by .*worktree-cleanup/);
    const manifest = await readManifest(fixture.out);
    assert.deepEqual(
      manifest.local.filter((skill) => skill.origin === "dependency").map((skill) => skill.name),
      ["delivery-common", "worktree-runtime-cleanup"],
    );
    const mode = (await stat(path.join(fixture.out, "skills", "worktree-runtime-cleanup", "scripts"))).isDirectory();
    assert.ok(mode);
  }));

// The principles index links its leaves, so they travel with it; nothing links the index.
test("repository principles index requires its leaves and no skill requires the index", () =>
  withFixture(async (fixture) => {
    await useRepositorySources(fixture);
    const leaves = [
      "attack-the-premise", "boundary-discipline", "build-the-lever", "encode-lessons-in-structure",
      "experience-first", "explain-the-number", "fix-root-causes", "laziness-protocol",
      "make-operations-idempotent", "minimize-reader-load", "model-the-domain", "prove-it-works",
      "redesign-from-first-principles", "subtract-before-you-add", "type-system-discipline",
    ].map((name) => `principle-${name}`);
    for (const name of leaves) {
      const leaf = runExport(["--profile", "base", "--exclude", name, "--out", fixture.out], fixture);
      assert.notEqual(leaf.status, 0, name);
      assert.match(leaf.stderr, new RegExp(`${name} is required by principles`));
    }
    assertOk(runExport(["--profile", "base", "--out", fixture.out], fixture));
    const exported = new Set((await readManifest(fixture.out)).local.map((skill) => skill.name));
    for (const name of leaves) {
      assert.ok(exported.has(name), name);
      for (const file of ["SKILL.md", "LICENSE", "agents/openai.yaml"]) {
        assert.ok(existsSync(path.join(fixture.out, "skills", name, file)), `${name}/${file}`);
      }
    }
    const out = path.join(fixture.outParent, "without-index");
    assertOk(runExport(["--profile", "base", "--exclude", "principles", "--out", out], fixture));
  }));

test("export rules match compose-rules.sh", { skip: process.platform === "win32" }, () =>
  withFixture(async (fixture) => {
    await useRepositorySources(fixture);
    assertOk(runExport(["--profile", "base", "--out", fixture.out], fixture));
    for (const [agent, file] of [
      ["codex", "AGENTS.md"],
      ["claude", "CLAUDE.md"],
    ]) {
      const expected = path.join(fixture.root, `expected-${file}`);
      const composed = spawnSync("bash", [path.join(repoRoot, "ai-rules", "scripts", "compose-rules.sh"), agent, expected], {
        encoding: "utf8",
      });
      assert.equal(composed.status, 0, composed.stderr);
      const exported = await readFile(path.join(fixture.out, file), "utf8");
      assert.equal(exported, await readFile(expected, "utf8"), file);
      assert.equal(exported.match(/^## Explicit skill requests$/gm)?.length, 1);
      assert.match(exported, /stop that request and\s+explain why/);
    }
  }));

test("repository bundle README lists the optional Codex plugin for change reviews", () =>
  withFixture(async (fixture) => {
    await useRepositorySources(fixture);
    assertOk(runExport(["--profile", "base", "--out", fixture.out], fixture));
    const readme = await readFile(path.join(fixture.out, "README.md"), "utf8");
    assert.match(readme, /Optional: the Codex plugin for Claude Code/);
    assert.match(readme, /By default, .* run in a fresh\n  subagent of the current agent/);
    assert.match(readme, /explicitly names Codex/);
    assert.match(readme, /codex-companion\.mjs`; if the plugin is missing, that review reports the failure and stops/);
    const script = path.join(fixture.out, "skills", "worktree-runtime-cleanup", "scripts");
    if (process.platform !== "win32" && existsSync(script)) {
      for (const name of await readdir(script)) {
        const source = await lstat(path.join(repoRoot, "skills", "local", "worktree-runtime-cleanup", "scripts", name));
        assert.equal((await stat(path.join(script, name))).mode & 0o777, source.mode & 0o777, name);
      }
    }
  }));

// Runs the export with fs patched by `patch`, a function body that receives
// fs, path, and the resolved --out path, to inject failures at boundaries.
function runExportPatched(args, fixture, patch, env = {}) {
  const launcher = `
const fs = require("node:fs");
const path = require("node:path");
const runtime = process.argv[1];
const args = process.argv.slice(2);
const outIndex = args.indexOf("--out");
const out = path.resolve(args[outIndex + 1]);
(function (fs, path, out) { ${patch} })(fs, path, out);
process.argv = [process.execPath, runtime, ...args];
require(runtime);
`;
  return spawnSync(process.execPath, ["-e", launcher, skillsRuntime, "export", ...args], {
    cwd: fixture.root,
    env: { ...fixture.env, ...env },
    encoding: "utf8",
  });
}

// D1: the documented PowerShell entry point.
const pwsh = spawnSync(process.platform === "win32" ? "where" : "which", ["pwsh"], { encoding: "utf8" }).stdout?.trim().split(/\r?\n/)[0];

test("setup.ps1 skills export passes --out and other flags through to Node", { skip: !pwsh && "pwsh is not installed" }, () =>
  withFixture(async (fixture) => {
    await mkdir(path.join(fixture.dotfiles, "setup"), { recursive: true });
    for (const name of await readdir(path.join(repoRoot, "setup"))) {
      if (name.endsWith(".js")) {
        await cp(path.join(repoRoot, "setup", name), path.join(fixture.dotfiles, "setup", name));
      }
    }
    const quote = (value) => `'${value.replace(/'/g, "''")}'`;
    const command = `& ${quote(path.join(repoRoot, "setup.ps1"))} skills export --profile 'work' --agent codex --exclude ext-a --out ${quote(fixture.out)}`;
    const result = spawnSync(pwsh, ["-NoProfile", "-NonInteractive", "-Command", command], {
      cwd: fixture.root,
      env: { ...fixture.env, CUSTOM_HOME: fixture.home, SETUP_DOTFILES_ROOT: fixture.dotfiles },
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const manifest = await readManifest(fixture.out);
    assert.deepEqual(manifest.agents, ["codex"]);
    assert.deepEqual(manifest.excluded, ["ext-a"]);
    assert.deepEqual(manifest.rules, ["AGENTS.md"]);

    const copy = spawnSync(pwsh, ["-NoProfile", "-NonInteractive", "-Command", `${command} -Copy`], {
      cwd: fixture.root,
      env: { ...fixture.env, CUSTOM_HOME: fixture.home, SETUP_DOTFILES_ROOT: fixture.dotfiles },
      encoding: "utf8",
    });
    assert.notEqual(copy.status, 0);
    assert.match(copy.stderr + copy.stdout, /-Copy is not supported for skills export/);
  }));

// D2: path confinement.
test("export rejects profile and skill names that are not one path component", () =>
  withFixture(async (fixture) => {
    await writeProfile(fixture.dotfiles, "escape", { description: "Escape", local: ["../../claude"] });
    let result = runExport(["--profile", "escape", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Invalid or reserved skill name: \.\.\/\.\.\/claude/);

    await writeProfile(fixture.dotfiles, "includer", { description: "Includer", includes: ["../profiles/base"], local: [] });
    result = runExport(["--profile", "includer", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Invalid profile name: \.\.\/profiles\/base/);

    result = runExport(["--profile", "../profiles/base", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Invalid profile name/);
    assert.deepEqual(await readdir(fixture.outParent), []);
  }));

test("export rejects a selected skill root that is a symbolic link", { skip: process.platform === "win32" }, () =>
  withFixture(async (fixture) => {
    const outside = path.join(fixture.root, "outside-skill");
    await mkdir(outside);
    await writeFile(path.join(outside, "SKILL.md"), "---\nname: linked\n---\n");
    await symlink(outside, path.join(fixture.dotfiles, "skills", "local", "linked"));
    await writeProfile(fixture.dotfiles, "linked", { description: "Linked", local: ["linked"] });
    const result = runExport(["--profile", "linked", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /skills\/local\/linked is a symbolic link/);
    assert.deepEqual(await readdir(fixture.outParent), []);
  }));

async function linkOutsideExportSkill(fixture, name) {
  const outside = path.join(fixture.root, `outside-${name}`);
  await mkdir(outside);
  await writeFile(path.join(outside, "SKILL.md"), `---\nname: ${name}\n---\n`);
  await symlink(outside, path.join(fixture.dotfiles, "skills", "local", name));
}

test("export skips the link check for a symbolic-link skill that --exclude drops and checks it when kept", { skip: process.platform === "win32" }, () =>
  withFixture(async (fixture) => {
    await linkOutsideExportSkill(fixture, "linked");
    await writeProfile(fixture.dotfiles, "mixed", { description: "Mixed", local: ["gamma", "linked"] });

    const excluded = runExport(["--profile", "mixed", "--exclude", "linked", "--out", fixture.out], fixture);
    assertOk(excluded);
    const manifest = await readManifest(fixture.out);
    assert.deepEqual(manifest.local.map((skill) => skill.name), ["gamma"]);
    assert.deepEqual(manifest.excluded, ["linked"]);

    const kept = runExport(["--profile", "mixed", "--out", path.join(fixture.outParent, "kept")], fixture);
    assert.notEqual(kept.status, 0);
    assert.match(kept.stderr, /skills\/local\/linked is a symbolic link; setup reads only real files in the dotfiles repository/);
    assert.ok(!existsSync(path.join(fixture.outParent, "kept")));
  }));

test("export rejects a symbolic-link skill that a kept skill depends on", { skip: process.platform === "win32" }, () =>
  withFixture(async (fixture) => {
    await linkOutsideExportSkill(fixture, "linked");
    await writeSkill(fixture.dotfiles, "user", "Read `../linked/SKILL.md` first.\n");
    await writeProfile(fixture.dotfiles, "dependent", { description: "Dependent", local: ["user"] });

    const result = runExport(["--profile", "dependent", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /skills\/local\/linked is a symbolic link/);
    assert.deepEqual(await readdir(fixture.outParent), []);
  }));

test("export rejects profile and rule files that resolve outside their roots", { skip: process.platform === "win32" }, () =>
  withFixture(async (fixture) => {
    const outsideProfile = path.join(fixture.root, "outside.json");
    await writeFile(outsideProfile, JSON.stringify({ description: "Outside", local: ["gamma"] }));
    await symlink(outsideProfile, path.join(fixture.dotfiles, "skills", "profiles", "outside.json"));
    let result = runExport(["--profile", "outside", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /skills\/profiles\/outside\.json is a symbolic link/);

    const outsideRule = path.join(fixture.root, "claude-rule.md");
    await writeFile(outsideRule, "Outside rule.\n");
    await rm(path.join(fixture.dotfiles, "ai-rules", "agents", "claude.md"));
    await symlink(outsideRule, path.join(fixture.dotfiles, "ai-rules", "agents", "claude.md"));
    result = runExport(["--profile", "base", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /ai-rules\/agents\/claude\.md is a symbolic link/);
    assert.deepEqual(await readdir(fixture.outParent), []);
  }));

test("export refuses an output directory that resolves inside the dotfiles repository", { skip: process.platform === "win32" }, () =>
  withFixture(async (fixture) => {
    const alias = path.join(fixture.root, "alias");
    await symlink(fixture.dotfiles, alias);
    const result = runExport(["--profile", "base", "--out", path.join(alias, "bundle")], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /must be outside the dotfiles repository/);
  }));

// D3: manifest validation and recheck before deletion.
test("export --force refuses manifests that are not a complete version 1 manifest", () =>
  withFixture(async (fixture) => {
    assertOk(runExport(["--profile", "base", "--out", fixture.out], fixture));
    const original = await readManifest(fixture.out);
    const cases = [
      { ...original, schemaVersion: undefined },
      { ...original, schemaVersion: 2 },
      { generatedBy: original.generatedBy, files: original.files },
      { ...original, files: [...original.files, "../escape.txt"] },
      { ...original, files: [...original.files, "/tmp/abs.txt"] },
      { ...original, files: [...original.files, "notes.txt"] },
    ];
    for (const manifest of cases) {
      await writeFile(path.join(fixture.out, "skills-bundle.json"), JSON.stringify(manifest));
      const result = runExport(["--profile", "base", "--out", fixture.out, "--force"], fixture);
      assert.notEqual(result.status, 0, JSON.stringify(manifest).slice(0, 80));
      assert.match(result.stderr, /no valid skills-bundle\.json/);
      assert.ok(existsSync(path.join(fixture.out, "AGENTS.md")));
    }
  }));

test("export --force rechecks the moved directory and restores it when entries appeared", () =>
  withFixture(async (fixture) => {
    assertOk(runExport(["--profile", "work", "--out", fixture.out], fixture));
    const result = runExportPatched(["--profile", "base", "--out", fixture.out, "--force"], fixture, `
      const rename = fs.renameSync;
      let done = false;
      fs.renameSync = (from, to) => {
        if (!done && path.resolve(from) === out) {
          done = true;
          fs.writeFileSync(path.join(from, "late-note.txt"), "mine\\n");
        }
        return rename(from, to);
      };
    `);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /entries not written by skills export: late-note\.txt/);
    assert.equal(await readFile(path.join(fixture.out, "late-note.txt"), "utf8"), "mine\n");
    assert.deepEqual((await readManifest(fixture.out)).requestedProfiles, ["work"]);
    assert.deepEqual(await readdir(fixture.outParent), ["bundle"]);
  }));

// D4: rollback.
test("a failed promotion keeps an existing empty output directory", () =>
  withFixture(async (fixture) => {
    await mkdir(fixture.out);
    const result = runExportPatched(["--profile", "base", "--out", fixture.out], fixture, `
      const rename = fs.renameSync;
      fs.renameSync = (from, to) => {
        if (path.basename(from).startsWith(".skx-s")) {
          throw new Error("injected promotion failure");
        }
        return rename(from, to);
      };
    `);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /injected promotion failure/);
    assert.ok((await stat(fixture.out)).isDirectory());
    assert.deepEqual(await readdir(fixture.out), []);
    assert.deepEqual(await readdir(fixture.outParent), ["bundle"]);
  }));

test("a failed promotion keeps a previous bundle", () =>
  withFixture(async (fixture) => {
    assertOk(runExport(["--profile", "work", "--out", fixture.out], fixture));
    const before = await readFile(path.join(fixture.out, "skills-bundle.json"), "utf8");
    const result = runExportPatched(["--profile", "base", "--out", fixture.out, "--force"], fixture, `
      const rename = fs.renameSync;
      fs.renameSync = (from, to) => {
        if (path.basename(from).startsWith(".skx-s")) {
          throw new Error("injected promotion failure");
        }
        return rename(from, to);
      };
    `);
    assert.notEqual(result.status, 0);
    assert.equal(await readFile(path.join(fixture.out, "skills-bundle.json"), "utf8"), before);
    assert.deepEqual(await readdir(fixture.outParent), ["bundle"]);
  }));

test("a failed backup removal reports the installed bundle and where the backup remains", () =>
  withFixture(async (fixture) => {
    assertOk(runExport(["--profile", "work", "--out", fixture.out], fixture));
    const result = runExportPatched(["--profile", "base", "--out", fixture.out, "--force"], fixture, `
      const rmdir = fs.rmdirSync;
      fs.rmdirSync = (target, options) => {
        if (path.basename(target).startsWith(".skx-b")) {
          throw new Error("injected cleanup failure");
        }
        return rmdir(target, options);
      };
    `);
    assertOk(result);
    assert.match(result.stderr, /the new bundle is installed at .*bundle, but the previous one was not fully removed and remains at .*\.skx-b/);
    assert.match(result.stdout, /Skills bundle written/);
    assert.deepEqual((await readManifest(fixture.out)).requestedProfiles, ["base"]);
    const left = (await readdir(fixture.outParent)).filter((name) => name.startsWith(".skx-b"));
    assert.equal(left.length, 1);
  }));

// D5: no marker value is printed.
test("markers in file names, skill names, and paths are redacted from all output", () =>
  withFixture(async (fixture) => {
    await mkdir(path.join(fixture.xdgConfig, "dotfiles"), { recursive: true });
    await writeFile(path.join(fixture.xdgConfig, "dotfiles", "export-personal-markers"), "hush-word\n");
    await writeFile(path.join(fixture.dotfiles, "skills", "local", "gamma", "hush-word.md"), "Plain.\n");
    await writeSkill(fixture.dotfiles, "hush-word-skill", "Plain.\n");
    await writeProfile(fixture.dotfiles, "hush", { description: "Hush", local: ["gamma", "hush-word-skill"] });
    const result = runExport(["--profile", "hush", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /skills\/gamma\/<redacted>\.md: personal marker on line 1/);
    assert.match(result.stdout, /<redacted>-skill/);
    assert.doesNotMatch(result.stdout + result.stderr, /hush-word/i);
  }));

test("the home path is redacted from progress output", () =>
  withFixture(async (fixture) => {
    const out = path.join(fixture.home, "share", "bundle");
    const result = runExport(["--profile", "base", "--out", out], fixture);
    assertOk(result);
    assert.match(result.stdout, /Skills bundle written: <home>[\\/]share[\\/]bundle/);
    assert.ok(!result.stdout.includes(fixture.home));
  }));

// D6: fail closed on unreadable identity and undecodable text.
test("a git config read error fails the export", () =>
  withFixture(async (fixture) => {
    await writeFile(fixture.gitConfig, "[user\n\tname = broken\n");
    const result = runExport(["--profile", "base", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /cannot read git config user\.name: git exited with status 128/);
    assert.deepEqual(await readdir(fixture.outParent), []);
  }));

test("a missing git fails the export", () =>
  withFixture(async (fixture) => {
    const empty = path.join(fixture.root, "empty-bin");
    await mkdir(empty);
    const result = runExport(["--profile", "base", "--out", fixture.out], fixture, { PATH: empty });
    assert.notEqual(result.status, 0);
    assert.equal(result.stderr.trim(), "cannot read git config user.name: ENOENT");
  }));

test("a Git spawn failure reports the setting and code without the executable path", () =>
  withFixture(async (fixture) => {
    const result = runExportPatched(["--profile", "base", "--out", fixture.out], fixture, `
      const { spawnSync } = require("node:child_process");
      require("node:child_process").spawnSync = (command, args, options) => {
        if (args[0] === "config" && args[1] === "--get") {
          return { error: Object.assign(new Error("spawnSync /fixture-private-location/bin/git EACCES"), { code: "EACCES" }) };
        }
        return spawnSync(command, args, options);
      };
    `);
    assert.notEqual(result.status, 0);
    assert.equal(result.stderr.trim(), "cannot read git config user.name: EACCES");
    assert.deepEqual(await readdir(fixture.outParent), []);
  }));

test("skill files that are not strict UTF-8 without NUL fail the export", () =>
  withFixture(async (fixture) => {
    const file = path.join(fixture.dotfiles, "skills", "local", "gamma", "credit.md");
    for (const bytes of [
      Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("By someone\n", "utf16le")]),
      Buffer.from("By someone\n", "utf16le"),
      Buffer.from([0x41, 0xc3, 0x28, 0x0a]),
      Buffer.from([0x41, 0x00, 0x42, 0x0a]),
    ]) {
      await writeFile(file, bytes);
      await assertPersonalFailure(fixture, {}, /cannot read skills\/gamma\/credit\.md: it (is not UTF-8 text|contains NUL characters)/);
    }
  }));

test("the default marker file is read from both SETUP_HOME and the OS home", () =>
  withFixture(async (fixture) => {
    const setupHome = path.join(fixture.root, "setup-home");
    await mkdir(setupHome);
    await mkdir(path.join(fixture.home, ".config", "dotfiles"), { recursive: true });
    await writeFile(path.join(fixture.home, ".config", "dotfiles", "export-personal-markers"), "leaf skill\n");
    const env = { ...fixture.env, SETUP_HOME: setupHome };
    delete env.XDG_CONFIG_HOME;
    const result = spawnSync(process.execPath, [skillsRuntime, "export", "--profile", "work", "--out", fixture.out], { cwd: fixture.root, env, encoding: "utf8" });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /skills\/gamma\/SKILL\.md: personal marker on line 1/);
  }));

test("export follows links before dot-dot in home markers and home marker files", () =>
  withFixture(async (fixture) => {
    const linkedParent = await linkToNestedDirectory(fixture.root);
    const configured = `${linkedParent}${path.sep}fixture-home`;
    const actual = path.join(fixture.root, "physical", "fixture-home");
    const shadow = path.join(fixture.root, "fixture-home", ".config", "dotfiles");
    await mkdir(actual);
    await mkdir(shadow, { recursive: true });
    await writeFile(path.join(shadow, "export-personal-markers"), "shared rule\n");

    for (const written of [configured, actual]) {
      await assertHomeMarker(fixture, configured, written);
    }
    const notes = path.join(fixture.dotfiles, "skills", "local", "gamma", "notes.md");
    await writeFile(notes, "No home path here.\n");

    const homeEnvs = [
      { SETUP_HOME: configured, XDG_CONFIG_HOME: undefined },
      { SETUP_HOME: undefined, HOME: configured, XDG_CONFIG_HOME: undefined },
    ];
    for (const [index, env] of homeEnvs.entries()) {
      const absentOut = path.join(fixture.root, `no-home-marker-bundle-${index}`);
      assertOk(runExport(["--profile", "work", "--out", absentOut], fixture, env));
    }

    const config = path.join(actual, ".config", "dotfiles");
    await mkdir(config, { recursive: true });
    await writeFile(path.join(config, "export-personal-markers"), "leaf skill\n");
    for (const env of homeEnvs) {
      await assertPersonalFailure(fixture, env, /skills\/gamma\/SKILL\.md: personal marker on line 1/);
    }
  }));

test("an empty SETUP_EXPORT_PERSONAL_MARKERS_FILE fails the export", () =>
  withFixture(async (fixture) => {
    const result = runExport(["--profile", "base", "--out", fixture.out], fixture, { SETUP_EXPORT_PERSONAL_MARKERS_FILE: "" });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /SETUP_EXPORT_PERSONAL_MARKERS_FILE is set but empty/);
  }));

// D7: links and name ownership after closure.
test("export fails when a relative link does not resolve inside the bundle", () =>
  withFixture(async (fixture) => {
    for (const [body, pattern] of [
      ["See ../beta/references/missing.md.\n", /skills\/alpha\/SKILL\.md -> \.\.\/beta\/references\/missing\.md/],
      ["See ../nowhere/SKILL.md.\n", /skills\/alpha\/SKILL\.md -> \.\.\/nowhere\/SKILL\.md/],
      ["See ../delta/evals/files/fixture.md.\n", /skills\/alpha\/SKILL\.md -> \.\.\/delta\/evals\/files\/fixture\.md/],
    ]) {
      await writeSkill(fixture.dotfiles, "alpha", `Read \`../beta/references/guide.md\`. ${body}`);
      await writeProfile(fixture.dotfiles, "work", { description: "Work", includes: ["base"], external: [], local: ["alpha"] });
      const result = runExport(["--profile", "work", "--out", fixture.out], fixture);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /relative links in the bundle do not resolve inside it/);
      assert.match(result.stderr, pattern);
      assert.deepEqual(await readdir(fixture.outParent), []);
    }
  }));

test("export accepts links relative to the referring file", () =>
  withFixture(async (fixture) => {
    await mkdir(path.join(fixture.dotfiles, "skills", "local", "beta", "references", "deep"), { recursive: true });
    await writeFile(path.join(fixture.dotfiles, "skills", "local", "beta", "references", "deep", "note.md"), "See [guide](../guide.md) and [gamma](../../../gamma/SKILL.md).\n");
    assertOk(runExport(["--profile", "work", "--out", fixture.out], fixture));
  }));

test("export fails when a dependency collides with an external skill name", () =>
  withFixture(async (fixture) => {
    await writeProfile(fixture.dotfiles, "clash", {
      description: "Clash",
      external: [{ source: "owner/three", skills: ["gamma"] }],
      local: ["beta"],
    });
    const result = runExport(["--profile", "clash", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /skill name collision between a local dependency and an external skill: gamma/);
  }));

// D8: external values reach shell commands.
test("export rejects hostile external sources and names", () =>
  withFixture(async (fixture) => {
    for (const external of [
      [{ source: "owner/repo; touch /tmp/pwned", skills: ["ok"] }],
      [{ source: "owner/repo", skills: ["$(touch /tmp/pwned)"] }],
      [{ source: "--global", skills: ["ok"] }],
    ]) {
      await writeProfile(fixture.dotfiles, "hostile", { description: "Hostile", external, local: [] });
      const result = runExport(["--profile", "hostile", "--out", fixture.out], fixture);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /unsupported external skill (source|name) for export/);
    }
    assert.deepEqual(await readdir(fixture.outParent), []);
  }));

test("README shell arguments are quoted", () => {
  const { shellArg } = require("../skills-export.js");
  assert.equal(shellArg("owner/repo"), "owner/repo");
  assert.equal(shellArg("a b"), "'a b'");
  assert.equal(shellArg("x; rm -rf ~"), "'x; rm -rf ~'");
  assert.equal(shellArg("it's"), "'it'\\''s'");
  if (process.platform !== "win32") {
    const parsed = spawnSync("sh", ["-c", `printf '%s\\n' ${shellArg("x; $(id) 'q'")}`], { encoding: "utf8" });
    assert.equal(parsed.stdout, "x; $(id) 'q'\n");
  }
});

// D10: Windows resolves git to an absolute path.
test("export resolves git through the Windows command search", () => {
  const source = require("node:fs").readFileSync(path.join(repoRoot, "setup", "src", "skills.ts"), "utf8");
  assert.match(source, /gitCommand: \(\) => \(process\.platform === "win32" \? resolveWindowsCommand\("git"\) : "git"\)/);
});

// Round 2.
// D11: source roots and containment.
test("export refuses source roots that are symbolic links", { skip: process.platform === "win32" }, () =>
  withFixture(async (fixture) => {
    for (const relative of ["ai-rules", "skills/local", "skills/profiles"]) {
      const real = path.join(fixture.dotfiles, relative);
      const moved = path.join(fixture.root, `moved-${relative.replace("/", "-")}`);
      await cp(real, moved, { recursive: true });
      await rm(real, { recursive: true });
      await symlink(moved, real);
      const result = runExport(["--profile", "base", "--out", fixture.out], fixture);
      assert.notEqual(result.status, 0, relative);
      assert.match(result.stderr, new RegExp(`${relative.replace("/", "\\/")} is a symbolic link`));
      await rm(real);
      await cp(moved, real, { recursive: true });
    }
    assert.deepEqual(await readdir(fixture.outParent), []);
  }));

test("export refuses an included profile that is a symbolic link before reading it", { skip: process.platform === "win32" }, () =>
  withFixture(async (fixture) => {
    const outside = path.join(fixture.root, "outside.json");
    await writeFile(outside, "{ not json: outside-fragment }");
    await symlink(outside, path.join(fixture.dotfiles, "skills", "profiles", "linked.json"));
    await writeProfile(fixture.dotfiles, "includer", { description: "Includer", includes: ["linked"], local: [] });
    const result = runExport(["--profile", "includer", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /skills\/profiles\/linked\.json is a symbolic link/);
    assert.doesNotMatch(result.stderr, /outside-fragment/);
  }));

test("profile parse errors do not echo the profile contents", () =>
  withFixture(async (fixture) => {
    await writeFile(path.join(fixture.dotfiles, "skills", "profiles", "broken.json"), "{ \"local\": [secret-fragment] }");
    const result = runExport(["--profile", "broken", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /broken\.json: invalid JSON/);
    assert.doesNotMatch(result.stderr, /secret-fragment/);
  }));

test("a child directory named ..share counts as inside the dotfiles repository", () =>
  withFixture(async (fixture) => {
    const result = runExport(["--profile", "base", "--out", path.join(fixture.dotfiles, "..share", "bundle")], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /must be outside the dotfiles repository/);
  }));

// D12: the backup keeps entries added after the recheck.
test("entries added to the backup after the recheck are kept, with a warning", () =>
  withFixture(async (fixture) => {
    for (const setup of ["bundle", "empty"]) {
      await rm(fixture.out, { recursive: true, force: true });
      for (const name of await readdir(fixture.outParent)) {
        await rm(path.join(fixture.outParent, name), { recursive: true, force: true });
      }
      if (setup === "bundle") {
        assertOk(runExport(["--profile", "work", "--out", fixture.out], fixture));
      } else {
        await mkdir(fixture.out);
      }
      const result = runExportPatched(["--profile", "base", "--out", fixture.out, ...(setup === "bundle" ? ["--force"] : [])], fixture, `
        const rename = fs.renameSync;
        fs.renameSync = (from, to) => {
          if (path.basename(from).startsWith(".skx-s")) {
            const previous = fs.readdirSync(path.dirname(out)).find((name) => name.startsWith(".skx-b"));
            fs.writeFileSync(path.join(path.dirname(out), previous, "late-note.txt"), "mine\\n");
          }
          return rename(from, to);
        };
      `);
      assertOk(result);
      assert.match(result.stderr, /the previous one was not fully removed and remains at .*\.skx-b/, setup);
      const previous = (await readdir(fixture.outParent)).find((name) => name.startsWith(".skx-b"));
      assert.ok(previous, setup);
      assert.deepEqual(await readdir(path.join(fixture.outParent, previous)), ["late-note.txt"], setup);
      assert.deepEqual((await readManifest(fixture.out)).requestedProfiles, ["base"]);
    }
  }));

// D13: unsafe parents.
test("export refuses an output parent that others can write without the sticky bit", { skip: process.platform === "win32" }, () =>
  withFixture(async (fixture) => {
    const shared = path.join(fixture.root, "shared");
    await mkdir(shared);
    await chmod(shared, 0o777);
    let result = runExport(["--profile", "base", "--out", path.join(shared, "bundle")], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /other users can write to it and it has no sticky bit/);
    assert.deepEqual(await readdir(shared), []);


    await chmod(shared, 0o1777);
    result = runExport(["--profile", "base", "--out", path.join(shared, "bundle")], fixture);
    assertOk(result);
  }));

// D14: strict manifests.
test("export --force refuses manifests whose fields disagree or list files export would not write", () =>
  withFixture(async (fixture) => {
    assertOk(runExport(["--profile", "work", "--out", fixture.out], fixture));
    const original = await readManifest(fixture.out);
    const dependency = original.local.find((skill) => skill.origin === "dependency");
    const cases = {
      "missing README": { ...original, files: original.files.filter((file) => file !== "README.md") },
      "dependency without requiredBy": { ...original, local: original.local.map((skill) => (skill === dependency ? { name: skill.name, origin: "dependency" } : skill)) },
      "dependency without name": { ...original, local: original.local.map((skill) => (skill === dependency ? { origin: "dependency", requiredBy: ["alpha"] } : skill)) },
      "unselected skill files": { ...original, files: [...original.files, "skills/bogus/evals/unrelated.txt"].sort() },
      "evals files": { ...original, files: [...original.files, "skills/alpha/evals/unrelated.txt"].sort() },
      "rules without agent": { ...original, agents: ["codex"] },
      "extra key": { ...original, note: "x" },
      "requiredBy unknown": { ...original, local: original.local.map((skill) => (skill === dependency ? { ...skill, requiredBy: ["ghost"] } : skill)) },
      "requested profile not expanded": { ...original, requestedProfiles: ["base", "other"] },
      "joined rules": { ...original, rules: [original.rules.join("\n")] },
      "excluded selected skill": { ...original, excluded: ["alpha"] },
      "unsafe source": { ...original, external: [{ source: "a b/c", skills: ["x"] }] },
    };
    for (const [label, manifest] of Object.entries(cases)) {
      await writeFile(path.join(fixture.out, "skills-bundle.json"), JSON.stringify(manifest));
      const result = runExport(["--profile", "base", "--out", fixture.out, "--force"], fixture);
      assert.notEqual(result.status, 0, label);
      assert.match(result.stderr, /no valid skills-bundle\.json/, label);
    }
    await writeFile(path.join(fixture.out, "skills-bundle.json"), `${JSON.stringify(original, null, 2)}\n`);
    assertOk(runExport(["--profile", "base", "--out", fixture.out, "--force"], fixture));
  }));

// D15: redaction everywhere.
test("argument errors and Unicode paths never print a marker", () =>
  withFixture(async (fixture) => {
    await mkdir(path.join(fixture.xdgConfig, "dotfiles"), { recursive: true });
    await writeFile(path.join(fixture.xdgConfig, "dotfiles", "export-personal-markers"), "hush-word\n");
    let result = runExport(["--profile", "base", "--agent", "hush-word", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /unsupported skills agent: <redacted>/);
    assert.doesNotMatch(result.stderr, /hush-word/i);

    result = runExport(["--profile", "base", "--out", fixture.out, "--bogus-hush-word"], fixture);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stderr, /hush-word/i);

    const out = path.join(fixture.outParent, "İİİİ-hush-word", "bundle");
    result = runExport(["--profile", "base", "--out", out], fixture);
    assertOk(result);
    assert.match(result.stdout, /İİİİ-<redacted>/);
    assert.doesNotMatch(result.stdout + result.stderr, /hush-word|ush-word|sh-word/i);
  }));

// D16: strict decoding of inputs.
test("a marker file that is not strict UTF-8 without NUL fails the export", () =>
  withFixture(async (fixture) => {
    await mkdir(path.join(fixture.xdgConfig, "dotfiles"), { recursive: true });
    const markerFile = path.join(fixture.xdgConfig, "dotfiles", "export-personal-markers");
    for (const bytes of [Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("leaf skill\n", "utf16le")]), Buffer.from([0x41, 0xc3, 0x28, 0x0a])]) {
      await writeFile(markerFile, bytes);
      const result = runExport(["--profile", "work", "--out", fixture.out], fixture);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /cannot read the default personal marker file: it (is not UTF-8 text|contains NUL characters)/);
    }
  }));

test("a default marker path that cannot be read fails the export", () =>
  withFixture(async (fixture) => {
    await mkdir(path.join(fixture.xdgConfig, "dotfiles", "export-personal-markers"), { recursive: true });
    const result = runExport(["--profile", "base", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /the default personal marker file is not a regular file/);
  }));

test("rule files that are not strict UTF-8 fail the export", () =>
  withFixture(async (fixture) => {
    await writeFile(path.join(fixture.dotfiles, "ai-rules", "base", "global.md"), Buffer.from([0x41, 0xc3, 0x28, 0x0a]));
    const result = runExport(["--profile", "base", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /cannot read ai-rules\/base\/global\.md: it is not UTF-8 text/);
    assert.deepEqual(await readdir(fixture.outParent), []);
  }));

// D17: references resolve exactly from their file.
test("a reference that climbs out of skills/ fails even when a same-named skill exists", () =>
  withFixture(async (fixture) => {
    await writeSkill(fixture.dotfiles, "alpha", "Read `../beta/references/guide.md` and ../../beta/SKILL.md.\n");
    const result = runExport(["--profile", "work", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /skills\/alpha\/SKILL\.md -> \.\.\/\.\.\/beta\/SKILL\.md/);
  }));

// Round 3.
// D18a: every bundle export writes can be replaced by the next --force.
test("export bundles round-trip through --force", () =>
  withFixture(async (fixture) => {
    const noteName = process.platform === "win32" ? "note v2 draft.md" : "note:v2 \\ draft.md";
    await writeFile(path.join(fixture.dotfiles, "skills", "local", "beta", "references", noteName), "Note.\n");
    await mkdir(path.join(fixture.dotfiles, "skills", "local", "empty", "evals"), { recursive: true });
    await writeFile(path.join(fixture.dotfiles, "skills", "local", "empty", "SKILL.md"), "---\nname: empty\n---\n");
    await writeFile(path.join(fixture.dotfiles, "skills", "local", "empty", "evals", "only.md"), "Fixture.\n");
    await writeProfile(fixture.dotfiles, "hollow", { description: "Hollow", local: ["empty"] });
    for (const args of [
      ["--profile", "work,work"],
      ["--profile", "work", "--exclude", "delta,ext-a"],
      ["--profile", "base", "--agent", "codex"],
      ["--profile", "hollow,work", "--agent", "claude-code"],
    ]) {
      await rm(fixture.out, { recursive: true, force: true });
      assertOk(runExport([...args, "--out", fixture.out], fixture));
      const result = runExport([...args, "--out", fixture.out, "--force"], fixture);
      assertOk(result);
    }
    assert.deepEqual((await readManifest(fixture.out)).local.find((skill) => skill.name === "empty"), { name: "empty", origin: "profile" });
    assertOk(runExport(["--profile", "work,work", "--out", fixture.out, "--force"], fixture));
    assert.deepEqual((await readManifest(fixture.out)).requestedProfiles, ["work"]);
  }));

// D18b: values are registered before later steps can print them.
test("a marker file path error does not print the git identity", { skip: process.platform === "win32" }, () =>
  withFixture(async (fixture) => {
    await writeFile(fixture.gitConfig, "[user]\n\tname = Fixture Person\n");
    const blocker = path.join(fixture.root, "Fixture Person");
    await writeFile(blocker, "a file, not a directory\n");
    const result = runExport(["--profile", "base", "--out", fixture.out], fixture, { XDG_CONFIG_HOME: path.join(blocker, "config") });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /cannot read the default personal marker file: ENOTDIR/);
    assert.doesNotMatch(result.stderr, /Fixture Person/i);
  }));

test("anything the personal data check finds is redacted in its report", () =>
  withFixture(async (fixture) => {
    await writeFile(fixture.gitConfig, "[user]\n\tname = Fixture Person\n");
    await writeFile(path.join(fixture.dotfiles, "skills", "local", "gamma", "FIXTURE PERSON notes.md"), "Plain.\n");
    const result = runExport(["--profile", "work", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /skills\/gamma\/<redacted> notes\.md: git user\.name/);
    assert.doesNotMatch(result.stderr, /fixture person/i);
  }));

// D18c: reference parsing.
test("references with %-encoding, non-ASCII names, and .. resolve as written", () =>
  withFixture(async (fixture) => {
    await writeFile(path.join(fixture.dotfiles, "skills", "local", "beta", "references", "guide one.md"), "One.\n");
    await writeFile(path.join(fixture.dotfiles, "skills", "local", "beta", "日本語.md"), "Nihongo.\n");
    const { parseReferences } = require("../skills-export.js");
    assert.deepEqual(parseReferences("See [g](../beta/references/guide%20one.md#top), `../beta/日本語.md`, and ../beta/references/.."), [
      "../beta/references/guide%20one.md",
      "../beta/日本語.md",
      "../beta/references/..",
    ]);
    assert.deepEqual(parseReferences("Ignore ../../.agents/skills and x/../y."), []);

    await writeSkill(fixture.dotfiles, "alpha", "Read `../beta/references/guide.md`, [g](../beta/references/guide%20one.md), `../beta/日本語.md`, and ../beta/references/...\n");
    assertOk(runExport(["--profile", "work", "--out", fixture.out], fixture));

    for (const [body, written] of [
      ["See ../beta/missing/../SKILL.md now.\n", "../beta/missing/../SKILL.md"],
      ["See `../beta/存在しない.md`.\n", "../beta/存在しない.md"],
      ["See [g](../beta/references/guide%20two.md).\n", "../beta/references/guide%20two.md"],
    ]) {
      await rm(fixture.out, { recursive: true, force: true });
      await writeSkill(fixture.dotfiles, "alpha", `Read \`../beta/references/guide.md\`. ${body}`);
      const result = runExport(["--profile", "work", "--out", fixture.out], fixture);
      assert.notEqual(result.status, 0, written);
      assert.ok(result.stderr.includes(`skills/alpha/SKILL.md -> ${written}`), result.stderr);
    }
  }));

// D18d: README isolates npx from projects.
test("README runs npx skills add from a new empty directory outside any project", () =>
  withFixture(async (fixture) => {
    assertOk(runExport(["--profile", "base", "--out", fixture.out], fixture));
    const readme = await readFile(path.join(fixture.out, "README.md"), "utf8");
    assert.match(readme, /from a new, empty directory outside any\nproject/);
    assert.match(readme, /```sh\ncd "\$\(mktemp -d\)"\nnpx skills add owner\/one/);
  }));

// D18e: cleanup removes only files seen at the recheck.
test("a listed file that was missing at the recheck is kept when it appears later", () =>
  withFixture(async (fixture) => {
    assertOk(runExport(["--profile", "work", "--out", fixture.out], fixture));
    await rm(path.join(fixture.out, "README.md"));
    const result = runExportPatched(["--profile", "base", "--out", fixture.out, "--force"], fixture, `
      const rename = fs.renameSync;
      fs.renameSync = (from, to) => {
        if (path.basename(from).startsWith(".skx-s")) {
          const previous = fs.readdirSync(path.dirname(out)).find((name) => name.startsWith(".skx-b"));
          fs.writeFileSync(path.join(path.dirname(out), previous, "README.md"), "late\\n");
        }
        return rename(from, to);
      };
    `);
    assertOk(result);
    assert.match(result.stderr, /not fully removed and remains at/);
    const previous = (await readdir(fixture.outParent)).find((name) => name.startsWith(".skx-b"));
    assert.deepEqual(await readdir(path.join(fixture.outParent, previous)), ["README.md"]);
    assert.equal(await readFile(path.join(fixture.outParent, previous, "README.md"), "utf8"), "late\n");
  }));

// D18f: the manifest is checked to be a regular file before it is read.
test("a manifest that is a FIFO is refused without blocking", { skip: process.platform === "win32" }, () =>
  withFixture(async (fixture) => {
    assertOk(runExport(["--profile", "base", "--out", fixture.out], fixture));
    await rm(path.join(fixture.out, "skills-bundle.json"));
    assert.equal(spawnSync("mkfifo", [path.join(fixture.out, "skills-bundle.json")]).status, 0);
    const result = spawnSync(process.execPath, [skillsRuntime, "export", "--profile", "base", "--out", fixture.out, "--force"], {
      cwd: fixture.root,
      env: fixture.env,
      encoding: "utf8",
      timeout: 20000,
    });
    assert.notEqual(result.status, 0);
    assert.equal(result.signal, null, "export must not block on the FIFO");
    assert.match(result.stderr, /no valid skills-bundle\.json \(it has no regular manifest file\)/);
  }));

// Round 4.
// Probes whether the fixture volume tells letter cases apart.
const caseSensitiveTemp = (() => {
  // Fixtures live in setup/node_modules/.cache, so probe that volume.
  const probe = mkdtempSync(path.join(repoRoot, "setup", "node_modules", ".cache", "skills-case-"));
  try {
    writeFileSync(path.join(probe, "Probe"), "");
    return !existsSync(path.join(probe, "probe"));
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
})();

// D19: an option never takes another option as its value.
test("a value option followed by another option fails as missing its value", () =>
  withFixture(async (fixture) => {
    for (const args of [
      ["--profile", "base", "--out", "--force"],
      ["--profile", "--out", fixture.out],
      ["--profile", "base", "--agent", "--force", "--out", fixture.out],
      ["--profile", "base", "--exclude", "--out", fixture.out],
    ]) {
      const result = runExport(args, fixture);
      assert.notEqual(result.status, 0, args.join(" "));
      assert.match(result.stderr, /--(out|profile|agent|exclude) requires a value/);
    }
    assert.deepEqual(await readdir(fixture.root).then((names) => names.filter((name) => name.startsWith("--"))), []);
    assertOk(runExport(["--profile", "base", "--out", "./--force"], fixture));
    assert.ok(existsSync(path.join(fixture.root, "--force", "skills-bundle.json")));
  }));

// D20: every exported skill has a regular SKILL.md.
test("selected and dependency skills without a SKILL.md file fail the export", () =>
  withFixture(async (fixture) => {
    await rm(path.join(fixture.dotfiles, "skills", "local", "gamma", "SKILL.md"));
    let result = runExport(["--profile", "work", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /local skill gamma has no SKILL\.md file/);

    await mkdir(path.join(fixture.dotfiles, "skills", "local", "gamma", "SKILL.md"));
    result = runExport(["--profile", "work", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /local skill gamma has no SKILL\.md file/);

    await rm(path.join(fixture.dotfiles, "skills", "local", "delta", "SKILL.md"));
    result = runExport(["--profile", "base", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /local skill delta has no SKILL\.md file/);
  }));

// D21: only directories may be followed by more components.
test("references through a file or with a trailing slash on a file fail", () =>
  withFixture(async (fixture) => {
    const { resolveReference } = require("../skills-export.js");
    const from = path.join(fixture.dotfiles, "skills", "local", "alpha");
    assert.equal(resolveReference(from, "../beta/SKILL.md/../SKILL.md"), undefined);
    assert.equal(resolveReference(from, "../beta/SKILL.md/"), undefined);
    assert.ok(resolveReference(from, "../beta/references/"));
    assert.ok(resolveReference(from, "../beta/references/../SKILL.md"));
    for (const written of ["../beta/SKILL.md/../SKILL.md", "../beta/SKILL.md/"]) {
      await writeSkill(fixture.dotfiles, "alpha", `Read \`../beta/references/guide.md\` and \`${written}\`.\n`);
      const result = runExport(["--profile", "work", "--out", fixture.out], fixture);
      assert.notEqual(result.status, 0, written);
      assert.ok(result.stderr.includes(`skills/alpha/SKILL.md -> ${written}`), result.stderr);
    }
  }));

// D22: the destination is resolved physically and compared by identity.
test("links are resolved before .. in --out, and the resolved path is used", () =>
  withFixture(async (fixture) => {
    const linkType = process.platform === "win32" ? "junction" : "dir";
    const inside = path.join(fixture.root, "inside-link");
    await symlink(path.join(fixture.dotfiles, "skills"), inside, linkType);
    let result = runExport(["--profile", "base", "--out", `${inside}/../bundle`, "--force"], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /must be outside the dotfiles repository/);
    assert.ok(!existsSync(path.join(fixture.dotfiles, "bundle")));
    assert.ok(!existsSync(path.join(fixture.root, "bundle")));

    const elsewhere = path.join(fixture.root, "elsewhere", "deep");
    await mkdir(elsewhere, { recursive: true });
    const outside = path.join(fixture.root, "outside-link");
    await symlink(elsewhere, outside, linkType);
    const written = `${outside}/../bundle`;
    const physicalBundle = path.join(fixture.root, "elsewhere", "bundle");
    const lexicalBundle = path.join(fixture.root, "bundle");
    assertOk(runExport(["--profile", "base", "--out", written], fixture));
    assert.deepEqual((await readManifest(physicalBundle)).requestedProfiles, ["base"]);
    assert.ok(!existsSync(lexicalBundle));

    assertOk(runExport(["--profile", "base", "--out", lexicalBundle], fixture));
    assertOk(runExport(["--profile", "work", "--out", written, "--force"], fixture));
    assert.deepEqual((await readManifest(physicalBundle)).requestedProfiles, ["work"]);
    assert.deepEqual((await readManifest(lexicalBundle)).requestedProfiles, ["base"]);

    result = runExport(["--profile", "base", "--out", `${fixture.root}/missing/../bundle`], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /has "\.\." after a directory that does not exist/);
    assert.deepEqual((await readManifest(lexicalBundle)).requestedProfiles, ["base"]);

    const file = path.join(fixture.root, "plain-file");
    await writeFile(file, "keep me\n");
    result = runExport(["--profile", "work", "--out", `${file}/../bundle`, "--force"], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /output path continues below a file/);
    assert.equal(await readFile(file, "utf8"), "keep me\n");
    assert.deepEqual((await readManifest(lexicalBundle)).requestedProfiles, ["base"]);
  }));

test("an --out that is an ancestor of the checkout is refused", () =>
  withFixture(async (fixture) => {
    const result = runExport(["--profile", "base", "--out", fixture.root, "--force"], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /must be outside the dotfiles repository/);
  }));

// D23: case-insensitive collisions and the staged tree.
test("case collisions are found in synthetic path lists", () => {
  const { requireNoCaseCollisions } = require("../skills-export.js");
  assert.throws(() => requireNoCaseCollisions(["skills/gamma/Notes.md", "skills/gamma/notes.md"]), /skills\/gamma\/Notes\.md and skills\/gamma\/notes\.md/);
  assert.throws(() => requireNoCaseCollisions(["skills/Gamma/SKILL.md", "skills/gamma/SKILL.md"]), /skills\/Gamma and skills\/gamma/);
  assert.throws(() => requireNoCaseCollisions(["README.md", "readme.md"]), /README\.md and readme\.md/);
  requireNoCaseCollisions(["skills/a/SKILL.md", "skills/b/SKILL.md", "README.md"]);
});

test("bundle paths that differ only in letter case fail the export", { skip: !caseSensitiveTemp && "the temporary volume is case-insensitive" }, () =>
  withFixture(async (fixture) => {
    await writeFile(path.join(fixture.dotfiles, "skills", "local", "gamma", "Notes.md"), "One.\n");
    await writeFile(path.join(fixture.dotfiles, "skills", "local", "gamma", "notes.md"), "Two.\n");
    let result = runExport(["--profile", "work", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /differ only in letter case: skills\/gamma\/Notes\.md and skills\/gamma\/notes\.md/);
    await rm(path.join(fixture.dotfiles, "skills", "local", "gamma", "Notes.md"));

    await writeSkill(fixture.dotfiles, "Gamma", "Upper.\n");
    await writeProfile(fixture.dotfiles, "cased", { description: "Cased", local: ["gamma", "Gamma"] });
    result = runExport(["--profile", "cased", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /differ only in letter case: skills\/Gamma and skills\/gamma/);
    assert.deepEqual(await readdir(fixture.outParent), []);
  }));

test("a staged tree that differs from the manifest is not promoted", () =>
  withFixture(async (fixture) => {
    const result = runExportPatched(["--profile", "base", "--out", fixture.out], fixture, `
      const write = fs.writeFileSync;
      fs.writeFileSync = (file, ...rest) => {
        write(file, ...rest);
        if (String(file).endsWith("README.md") && path.basename(path.dirname(String(file))).startsWith(".skx-s")) {
          write(path.join(path.dirname(String(file)), "stray.txt"), "x");
        }
      };
    `);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /the staged bundle does not match its manifest/);
    assert.deepEqual(await readdir(fixture.outParent), []);
  }));

// D24: personal check inputs.
test("setup.ps1 keeps an explicit SETUP_HOME and still checks the PowerShell home", { skip: !pwsh && "pwsh is not installed" }, () =>
  withFixture(async (fixture) => {
    await mkdir(path.join(fixture.dotfiles, "setup"), { recursive: true });
    for (const name of await readdir(path.join(repoRoot, "setup"))) {
      if (name.endsWith(".js")) {
        await cp(path.join(repoRoot, "setup", name), path.join(fixture.dotfiles, "setup", name));
      }
    }
    const explicit = path.join(fixture.root, "explicit-home");
    const psHome = path.join(fixture.root, "ps-home");
    await mkdir(explicit);
    await mkdir(psHome);
    const quote = (value) => `'${value.replace(/'/g, "''")}'`;
    const command = `& ${quote(path.join(repoRoot, "setup.ps1"))} skills export --profile 'work' --out ${quote(fixture.out)}`;
    for (const home of [explicit, psHome]) {
      await writeFile(path.join(fixture.dotfiles, "skills", "local", "gamma", "notes.md"), `See ${home}/x\n`);
      const result = spawnSync(pwsh, ["-NoProfile", "-NonInteractive", "-Command", command], {
        cwd: fixture.root,
        env: { ...fixture.env, SETUP_HOME: explicit, CUSTOM_HOME: psHome, SETUP_DOTFILES_ROOT: fixture.dotfiles },
        encoding: "utf8",
      });
      assert.notEqual(result.status, 0, home);
      assert.match(result.stderr + result.stdout, /skills\/gamma\/notes\.md: home path/);
    }
  }));

test("escaped forms of the home path are detected and redacted", () =>
  withFixture(async (fixture) => {
    const backslashed = fixture.home.split("/").join("\\");
    for (const written of [fixture.home.split("/").join("\\/"), backslashed.split("\\").join("\\\\")]) {
      await writeFile(path.join(fixture.dotfiles, "skills", "local", "gamma", "notes.md"), `{"path": "${written}"}\n`);
      await assertPersonalFailure(fixture, {}, /skills\/gamma\/notes\.md: home path/);
    }
    const out = path.join(fixture.outParent, "x");
    const result = runExport(["--profile", "base", "--out", out, "--agent", fixture.home.split("/").join("\\\\")], fixture);
    assert.notEqual(result.status, 0);
    assert.ok(!result.stderr.includes(fixture.home.split("/").join("\\\\")));
  }));

test("a default marker path that is a broken link fails, and errors never print marker paths", { skip: process.platform === "win32" }, () =>
  withFixture(async (fixture) => {
    await mkdir(path.join(fixture.xdgConfig, "dotfiles"), { recursive: true });
    await symlink(path.join(fixture.root, "secret-missing-target"), path.join(fixture.xdgConfig, "dotfiles", "export-personal-markers"));
    let result = runExport(["--profile", "base", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /cannot read the default personal marker file: ENOENT/);
    assert.doesNotMatch(result.stderr, /secret-missing-target|xdg-config/);

    const configLink = path.join(fixture.root, "secret-config-link");
    await symlink(path.join(fixture.root, "secret-missing-config"), configLink, "dir");
    result = await assertPersonalFailure(fixture, { XDG_CONFIG_HOME: configLink }, /cannot read the default personal marker file: ENOENT/);
    assert.doesNotMatch(result.stderr, /secret-config-link|secret-missing-config/);

    const overrideDir = path.join(fixture.root, "secret-override-dir");
    await mkdir(overrideDir);
    result = runExport(["--profile", "base", "--out", fixture.out], fixture, { SETUP_EXPORT_PERSONAL_MARKERS_FILE: overrideDir });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /the override personal marker file is not a regular file/);
    assert.doesNotMatch(result.stderr, /secret-override-dir/);
  }));

test("the git identity lookup ignores repository and config overrides in the environment", () =>
  withFixture(async (fixture) => {
    await writeFile(fixture.gitConfig, "[user]\n\tname = Fixture Person\n");
    await writeFile(path.join(fixture.dotfiles, "skills", "local", "gamma", "credit.md"), "By Fixture Person.\n");
    for (const env of [
      { GIT_CONFIG_PARAMETERS: "'user.name'='Someone Else'" },
      { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "Someone Else" },
      { GIT_DIR: path.join(fixture.root, "not-a-repo"), GIT_WORK_TREE: fixture.root },
    ]) {
      await assertPersonalFailure(fixture, env, /skills\/gamma\/credit\.md: git user\.name/);
    }
  }));

// D26: short work names.
test("a long --out name still works with --force", () =>
  withFixture(async (fixture) => {
    const out = path.join(fixture.outParent, "b".repeat(240));
    assertOk(runExport(["--profile", "base", "--out", out], fixture));
    assertOk(runExport(["--profile", "work", "--out", out, "--force"], fixture));
    assert.deepEqual(await readdir(fixture.outParent), ["b".repeat(240)]);
  }));

// D27: README installs copies.
test("README install commands pass --copy", () =>
  withFixture(async (fixture) => {
    assertOk(runExport(["--profile", "base", "--out", fixture.out], fixture));
    const readme = await readFile(path.join(fixture.out, "README.md"), "utf8");
    assert.match(readme, /npx skills add owner\/one --skill ext-a --skill ext-b --agent codex --agent claude-code --copy\n/);
  }));

// D28: scanning happens before staging, and files are written from buffers.
test("the personal data check runs before any staging directory is created", () =>
  withFixture(async (fixture) => {
    await writeFile(path.join(fixture.dotfiles, "skills", "local", "gamma", "notes.md"), `Path ${fixture.home}\n`);
    const patch = `
      const mkdtemp = fs.mkdtempSync;
      fs.mkdtempSync = (...args) => { process.stderr.write("STAGING-CREATED\\n"); return mkdtemp(...args); };
      fs.copyFileSync = () => { throw new Error("copyFileSync must not be used"); };
    `;
    let result = runExportPatched(["--profile", "work", "--out", fixture.out], fixture, patch);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /personal data check failed/);
    assert.doesNotMatch(result.stderr, /STAGING-CREATED/);
    await rm(path.join(fixture.dotfiles, "skills", "local", "gamma", "notes.md"));
    result = runExportPatched(["--profile", "work", "--out", fixture.out], fixture, patch);
    assertOk(result);
    if (process.platform !== "win32") {
      assert.equal((await stat(path.join(fixture.out, "skills", "gamma", "scripts", "check.mjs"))).mode & 0o777, 0o755);
    }
  }));

// D29: a byte order mark in rules is kept, like compose-rules.sh.
test("rules keep a UTF-8 byte order mark", () =>
  withFixture(async (fixture) => {
    await writeFile(path.join(fixture.dotfiles, "ai-rules", "base", "global.md"), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("# Global\n")]));
    assertOk(runExport(["--profile", "base", "--agent", "codex", "--out", fixture.out], fixture));
    const bytes = await readFile(path.join(fixture.out, "AGENTS.md"));
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  }));

// Round 5.
// R5a: --out uses the platform's path syntax.
test("--out keeps a POSIX backslash in a name and refuses a path below a file", { skip: process.platform === "win32" }, () =>
  withFixture(async (fixture) => {
    const out = path.join(fixture.outParent, "back\\slash");
    assertOk(runExport(["--profile", "base", "--out", out], fixture));
    assert.deepEqual(await readdir(fixture.outParent), ["back\\slash"]);

    await writeFile(path.join(fixture.root, "plain-file"), "x");
    const result = runExport(["--profile", "base", "--out", path.join(fixture.root, "plain-file", "bundle")], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /output path continues below a file/);
  }));

test("a drive-relative --out is refused on Windows", { skip: process.platform !== "win32" && "Windows only" }, () =>
  withFixture(async (fixture) => {
    const result = runExport(["--profile", "base", "--out", "C:bundle"], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /relative to a drive's current directory/);
  }));

// R5b: every spelling of a home is a marker.
test("homes are matched as given, trimmed, and through their real path", { skip: process.platform === "win32" }, () =>
  withFixture(async (fixture) => {
    const realHome = path.join(fixture.root, "real-home");
    await mkdir(realHome);
    const linkHome = path.join(fixture.root, "link-home");
    await symlink(realHome, linkHome);
    const notes = path.join(fixture.dotfiles, "skills", "local", "gamma", "notes.md");
    for (const [home, written] of [
      [`${linkHome}/`, `${linkHome}/x`],
      [linkHome, `${realHome}/x`],
    ]) {
      await writeFile(notes, `See ${written}\n`);
      await assertPersonalFailure(fixture, { HOME: home, SETUP_HOME: home }, /skills\/gamma\/notes\.md: home path/);
    }
  }));

// R5c: names must be UTF-8, and no two sources share an output path.
test("a skill file name that is not UTF-8 fails the export, and such an entry blocks --force", { skip: process.platform !== "linux" && "needs a filesystem that allows non-UTF-8 names" }, () =>
  withFixture(async (fixture) => {
    const badName = Buffer.concat([Buffer.from(path.join(fixture.dotfiles, "skills", "local", "gamma") + "/"), Buffer.from([0x62, 0xff, 0x2e, 0x6d, 0x64])]);
    writeFileSync(badName, "x");
    let result = runExport(["--profile", "work", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /local skill gamma contains a file name that is not UTF-8/);
    rmSync(badName);

    assertOk(runExport(["--profile", "work", "--out", fixture.out], fixture));
    writeFileSync(Buffer.concat([Buffer.from(`${fixture.out}/`), Buffer.from([0x62, 0xff])]), "x");
    result = runExport(["--profile", "work", "--out", fixture.out, "--force"], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /entries not written by skills export: <a name that is not UTF-8>/);
  }));

// R5f: Windows environment names are case-insensitive.
test("git override variables are removed in any letter case on Windows", () => {
  const { gitEnvironment } = require("../skills-export.js");
  const env = { Git_Dir: "x", git_config_parameters: "y", GIT_CONFIG_KEY_0: "z", GIT_CONFIG_GLOBAL: "keep", PATH: "keep" };
  assert.deepEqual(Object.keys(gitEnvironment(env, "win32")).sort(), ["GIT_CONFIG_GLOBAL", "PATH"]);
  assert.deepEqual(Object.keys(gitEnvironment(env, "linux")).sort(), ["GIT_CONFIG_GLOBAL", "Git_Dir", "PATH", "git_config_parameters"]);
});

// R5g: the entry must be named exactly SKILL.md.
test("a skill with only skill.md, not SKILL.md, fails the export", () =>
  withFixture(async (fixture) => {
    const dir = path.join(fixture.dotfiles, "skills", "local", "delta");
    await rm(path.join(dir, "SKILL.md"));
    await writeFile(path.join(dir, "skill.md"), "---\nname: delta\n---\n");
    const result = runExport(["--profile", "base", "--out", fixture.out], fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /local skill delta has no SKILL\.md file/);
  }));

// R5h: a byte order mark alone counts as content, as in compose-rules.sh.
test("an override holding only a byte order mark is composed like compose-rules.sh", { skip: process.platform === "win32" }, () =>
  withFixture(async (fixture) => {
    await writeFile(path.join(fixture.dotfiles, "ai-rules", "agents", "codex.md"), Buffer.from([0xef, 0xbb, 0xbf, 0x0a]));
    assertOk(runExport(["--profile", "base", "--agent", "codex", "--out", fixture.out], fixture));
    const expected = path.join(fixture.root, "expected-AGENTS.md");
    const script = path.join(fixture.dotfiles, "ai-rules", "scripts", "compose-rules.sh");
    await mkdir(path.dirname(script), { recursive: true });
    await cp(path.join(repoRoot, "ai-rules", "scripts", "compose-rules.sh"), script);
    const composed = spawnSync("bash", [script, "codex", expected], { encoding: "utf8" });
    assert.equal(composed.status, 0, composed.stderr);
    assert.deepEqual(await readFile(path.join(fixture.out, "AGENTS.md")), await readFile(expected));
    assert.match(await readFile(path.join(fixture.out, "AGENTS.md"), "utf8"), /\n---\n/);
  }));

// Only after export and collision checks, replace external declarations in
// the disposable profiles. Never rely on PATH to intercept an npx launch.
async function localizeTrialProfiles(dotfiles, plan) {
  for (const { skills } of plan.external) {
    for (const name of skills) {
      assert.ok(isPathComponentName(name));
      await mkdir(path.join(dotfiles, "skills", "local", name));
      await writeSkill(dotfiles, name, "Inert trial placeholder.\n");
    }
  }
  for (const profile of plan.expandedProfiles) {
    const file = path.join(dotfiles, "skills", "profiles", profile + ".json");
    const data = JSON.parse(await readFile(file, "utf8"));
    if (!data.external?.length) continue;
    data.local = [...(data.local ?? []), ...data.external.flatMap(source => source.skills)];
    data.external = [];
    await writeProfile(dotfiles, profile, data);
  }
}

for (const renamed of [false, true]) {
  for (const selected of [["github"], ["azure"], ["github", "azure"]]) {
    const profiles = ["base", ...selected.map(p => p === "azure" ? "azure-devops" : p)].join(",");
    test("trial install and export " + profiles + (renamed ? " shared" : " existing"), () =>
      withFixture(async fixture => {
        // Keep the shipped entry, metadata and provider files out of the
        // old experiment, even when its shared arm spells the name the same.
        // Rebuild the retired names from the catalog even if empty directories remain.
        const omit = new Set(["task-delivery", "github-issue-delivery", "azure-devops-work-item-delivery",
          "azure-devops-common/references/task-delivery.md", "azure-devops-common/references/merge-and-state.md",
          "azure-devops-common/scripts/pr-screenshots.mjs", "worktree-cleanup", "github-worktree-cleanup", "azure-devops-worktree-cleanup",
          "azure-devops-common/references/worktree-cleanup.md", "pr-publish", "github-pr-publish", "azure-devops-pr-publish", "azure-devops-common/references/pr-publish.md",
          "pr-create", "github-pr-create", "azure-devops-pr-create",
          "azure-devops-common/references/pr-create.md", "pr-review", "github-pr-review", "azure-devops-pr-review",
          "azure-devops-common/references/pr-review.md", "task-triage", "task-spec-review", "task-start", "task-create", "github-common",
          "azure-devops-common/references/create.md",
          "azure-devops-common/references/start.md",
          "azure-devops-common/references/triage.md", "azure-devops-common/references/review.md"].map(file => path.join(repoRoot, "skills/local", file)));
        for (const host of ["codex", "claude"]) omit.add(path.join(repoRoot, "ai-rules/agents", host + ".md"));
        await useRepositorySources(fixture, source => !omit.has(source));
        // Restore the historical Azure link to the provider entry. This trial omits the new guide.
        if (selected.includes("azure")) {
          const file = path.join(fixture.dotfiles, "skills/local/azure-devops-common/references/context.md");
          const context = await readFile(file, "utf8");
          const link = "[the Azure DevOps publication guide](pr-publish.md#resolve-the-target)";
          assert.ok(context.includes(link));
          await writeFile(file, context.replace(link, "[`azure-devops-pr-publish`](../../azure-devops-pr-publish/SKILL.md#resolve-the-target)"));
        }
        // Keep the old Review, Start, Create and Publish names and descriptions in this trial.
        const prior = catalog(selected[0], selected.length === 2, "current");
        for (const p of selected) {
          const profile = p === "github" ? "github" : "azure-devops";
          const file = path.join(fixture.dotfiles, "skills/profiles", profile + ".json");
          const data = JSON.parse(await readFile(file, "utf8"));
          data.local = data.local.filter(n => !["github-common", "agent-workflow"].includes(n));
          for (const role of ["review", "start", "create", "delivery", "pr-review", "pr-create", "pr-publish", "worktree-cleanup"]) {
            const sharedRole = role.startsWith("pr-") || role === "worktree-cleanup";
            const name = sharedRole ? profile + "-" + role : calls[p].replace("-triage", "-" + role);
            const shared = sharedRole ? role : role === "review" ? "task-spec-review" : "task-" + role;
            data.local = data.local.map(n => n === shared ? name : n);
            const dir = path.join(fixture.dotfiles, "skills/local", name);
            await mkdir(dir);
            const { description } = prior.find(e => e.name === name);
            await writeFile(path.join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: ${description}\n---\n`);
          }
          await writeProfile(fixture.dotfiles, profile, data);
        }
        await prepareTrial(fixture, selected, renamed);
        const args = ["--profile", profiles];
        const agents = ["codex", "claude-code"];
        assert.equal(fixture.env.SETUP_DOTFILES_ROOT, fixture.dotfiles);
        assert.deepEqual(Object.keys(fixture.env).filter(key => key.toUpperCase() === "SETUP_DOTFILES_ROOT"),
          ["SETUP_DOTFILES_ROOT"]);
        const resolve = () => resolveProfiles(fixture.dotfiles, profiles.split(","), agents, "project");
        const original = resolve();
        assertOk(runExport([...args, "--out", fixture.out], fixture));
        const manifest = await readManifest(fixture.out);
        assert.deepEqual(manifest.external, original.external);
        for (const file of ["AGENTS.md", "CLAUDE.md"]) {
          assert.doesNotMatch(await readFile(path.join(fixture.out, file), "utf8"), /^## Explicit skill requests$/m);
        }
        const name = renamed ? "task-triage" : calls[selected[0]];
        await writeProfile(fixture.dotfiles, "trial-collision", {
          includes: profiles.split(","), external: [{ source: "example/skills", skills: [name] }],
        });
        const collision = path.join(fixture.outParent, "collision");
        assert.throws(() => resolveProfiles(fixture.dotfiles, ["trial-collision"], agents, "validate"),
          /skill name collision/);
        const rejected = runExport(["--profile", "trial-collision", "--out", collision], fixture);
        assert.notEqual(rejected.status, 0);
        assert.match(rejected.stderr, /skill name collision/);
        assert.equal(existsSync(collision), false);

        function requireLocalPlan() {
          assert.deepEqual(resolve().external, [], "trial installs must be local only");
        }
        assert.throws(requireLocalPlan, /trial installs must be local only/);
        await localizeTrialProfiles(fixture.dotfiles, original);
        const install = async () => {
          requireLocalPlan();
          assertOk(runSkills(["--scope", "project", "--copy", ...args], fixture, { cwd: fixture.project }));
          assert.equal(existsSync(fixture.log), false, "unexpected npx invocation");
          const metadata = path.join(fixture.project, ".agents", "skills-profile.json");
          assert.deepEqual(JSON.parse(await readFile(metadata, "utf8")).external, []);
        };
        await install();
        const entries = catalog(selected[0], selected.length === 2, renamed ? "renamed" : "description");
        const external = new Set(manifest.external.flatMap(source => source.skills));
        const expected = entries.map(e => e.name);
        const bundled = expected.filter(name => !external.has(name)).sort();
        assert.deepEqual(manifest.local.map(e => e.name).sort(), bundled);
        const projectViews = [".agents", ".claude"].map(dir => path.join(fixture.project, dir, "skills"));
        const exported = path.join(fixture.out, "skills");
        for (const view of [...projectViews, exported]) {
          const names = (await readdir(view)).filter(name => !name.startsWith(".")).sort();
          assert.deepEqual(names, view === exported ? bundled : expected.sort());
          if (view !== exported) {
            for (const skill of external) {
              assert.match(await readFile(path.join(view, skill, "SKILL.md"), "utf8"), /Inert trial placeholder/);
            }
          }
          assert.equal(existsSync(path.join(view, "task-triage/agents/openai.yaml")), false);
          for (const owner of ["github-issue-review", "azure-devops-work-item-review"]) {
            assert.equal(existsSync(path.join(view, owner, "references/triage.md")), false);
          }
          assert.deepEqual((await readdir(path.join(view, "triage-common/trial"))).sort(),
            ["target", "workflow", ...selected].map(f => f + ".mjs").sort());
          for (const guide of triageGuides) {
            assert.equal(await readFile(path.join(view, guide), "utf8"),
              await readFile(path.join(repoRoot, "skills/local", guide), "utf8"));
          }
          for (const provider of selected) {
            const name = renamed ? "task-triage" : calls[provider];
            const entry = await readFile(path.join(view, name, "SKILL.md"), "utf8");
            assert.ok(entry.includes(entries.find(e => e.name === name).description));
            assert.match(entry, /Never contact services,[\s\S]*substitute another skill/);
            const run = await loadTrial(view, name, selected);
            const target = targets[provider];
            const io = controller(target, example(provider));
            const result = run({ name }, { targets: [target] }, io.attempt);
            io.check();
            assert.equal(result.next, 7);
            assert.deepEqual(result.wave, [7, 9]);
            if (selected.length === 1) {
              const absent = provider === "github" ? "azure" : "github";
              assert.ok(!entry.includes(absent + ".mjs"));
              assert.equal(run({ name }, { targets: [targets[absent]] }, assert.fail).status,
                renamed ? "unavailable" : "conflict");
            }
          }
        }
        const file = path.join(projectViews[0], "triage-common/trial/workflow.mjs");
        await writeFile(file, "// stale copy\n");
        await assert.rejects(loadTrial(projectViews[0], name, selected), /stale workflow/);
        await install();
        await loadTrial(projectViews[0], name, selected);
        if (renamed && selected.length === 2) {
          await assert.rejects(loadTrial(projectViews[0], name, ["github"]), /unexpected or missing link azure/);
        }

        // Simulate a stale module from a joint copy left beside a new
        // single-provider entry. Its mere presence cannot select it.
        if (renamed && selected.length === 1) {
          const absent = selected[0] === "github" ? "azure" : "github";
          await cp(path.join(repoRoot, "setup/test/fixtures/task-triage/trial", absent + ".mjs"),
            path.join(projectViews[0], "triage-common/trial", absent + ".mjs"));
          const run = await loadTrial(projectViews[0], name, selected);
          assert.equal(run({ name }, { targets: [targets[absent]] }, assert.fail).status, "unavailable");
        }
      }));
  }
}
