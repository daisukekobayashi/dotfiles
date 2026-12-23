// #610. Run explicitly on POSIX. Nothing here installs a skill or contacts a provider.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync,
  statSync, symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { resolveProfiles } from "../../skill-profiles.js";
import { parseReferences, resolveReference } from "../../skills-export.js";
import { calls, local, providers } from "../skills-current.mjs";

assert.notEqual(process.platform, "win32", "run on POSIX for symlink/.. semantics");
const repoRoot = resolve(import.meta.dirname, "../../..");
const skillsRuntime = join(repoRoot, "setup/skills.js");
const source = join(repoRoot, "skills/local");
const roles = new Map();
const table = readFileSync(join(repoRoot, "docs/skill-composition.md"), "utf8")
  .split("| Local entries |")[1].split("\n\n")[0];
for (const row of table.split("\n").slice(2)) {
  const [, names, use] = row.split("|");
  const role = use.trim().split(" · ")[0];
  assert.match(role, /^(Workflow|Capability|Policy|Provider|Principle|Tooling)$/);
  for (const name of names.match(/[a-z0-9-]+/g)) {
    assert.ok(!roles.has(name), name);
    roles.set(name, role);
  }
}
assert.deepEqual(new Set(roles.keys()), new Set(Object.values(local).flat()));
assert.deepEqual(new Set(roles.keys()), new Set(readdirSync(source)));

const plan = (root, profiles) => resolveProfiles(root, profiles, ["codex", "claude-code"], "project").local;
const script = "delivery-common/scripts/check-branch-name.mjs";
const ref = "../" + script;
const entry = "pr-create/SKILL.md";
assert.ok(parseReferences(readFileSync(join(source, entry), "utf8")).includes(ref));

// Keep the literal slash and .. until stat: join or realpathSync can collapse them first.
function hits(path, target) {
  const actual = statSync(path, { throwIfNoEntry: false, bigint: true });
  const expected = statSync(target, { bigint: true });
  return actual?.ino === expected.ino && actual.dev === expected.dev;
}

function inventory(grouped, links) {
  const records = Object.entries(calls).flatMap(([name, targets]) => targets.map(target => [name, target]));
  const edges = [];
  const files = new Set();
  const affected = new Set();
  let count = 0, broken = 0;
  for (const [name, role] of roles) {
    const dir = join(source, name);
    const targets = new Set();
    for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      const path = join(file.parentPath, file.name);
      if (file.isDirectory() || relative(dir, path).split("/")[0] === "evals") continue;
      assert.ok(file.isFile());
      for (const reference of parseReferences(readFileSync(path, "utf8"))) {
        const dest = resolveReference(dirname(path), reference);
        if (!dest) continue;
        const within = relative(source, dest);
        const target = within.split("/")[0];
        if (target === name || !roles.has(target)) continue;
        targets.add(target);
        files.add(path);
        count++;
        const expected = join(grouped, roles.get(target), within);
        const suffix = relative(source, dirname(path)) + "/" + reference;
        const direct = hits(grouped + "/" + role + "/" + suffix, expected);
        assert.equal(hits(links + "/" + suffix, expected), direct);
        assert.ok(hits(resolve(links, suffix), expected));
        if (!direct) {
          broken++;
          affected.add(path);
        }
      }
    }
    for (const target of targets) edges.push([name, target]);
  }
  const across = pairs => pairs.filter(([a, b]) => roles.has(b) && roles.get(a) !== roles.get(b)).length;
  console.log("calls / crossing / external", records.length, across(records), records.filter(([, b]) => !roles.has(b)).length);
  console.log("direct export pairs / crossing", edges.length, across(edges));
  console.log("occurrences / files / broken / affected files", count, files.size, broken, affected.size);
}

// Only execute the known checker after comparing it with the repository copy.
function check(view, service) {
  const guide = service + "-common/references/pr-create.md";
  for (const file of [entry, guide, script]) {
    assert.deepEqual(readFileSync(join(view, file)), readFileSync(join(source, file)), file);
  }
  const provider = "`" + service + "-common` → `references/pr-create.md`";
  assert.ok(readFileSync(join(view, entry), "utf8").includes(provider));
  const checker = resolve(view, "pr-create", ref);
  for (const [name, code] of [["test/layout", 0], ["-x", 3]]) {
    const result = spawnSync(process.execPath, [checker, "--", name], { timeout: 5000 });
    assert.equal(result.status, code, script);
  }
}

function exportProfile(tmp, service, out, ...options) {
  return spawnSync(process.execPath, [skillsRuntime, "export", "--profile", service, "--out", out, ...options], {
    cwd: tmp, timeout: 30000, encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: tmp, SETUP_DOTFILES_ROOT: repoRoot,
      GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_CEILING_DIRECTORIES: tmp },
  });
}

const tmp = mkdtempSync(join(tmpdir(), "skill-layout-"));
try {
  const grouped = join(tmp, "skills/local");
  const links = join(tmp, "links");
  const copies = join(tmp, "copies");
  mkdirSync(links);
  cpSync(join(repoRoot, "skills/profiles"), join(tmp, "skills/profiles"), { recursive: true });
  for (const [name, role] of roles) {
    const dir = join(grouped, role, name);
    cpSync(join(source, name), dir, { recursive: true, filter: path => path !== join(source, name, "evals") });
    symlinkSync(dir, join(links, name));
  }
  assert.throws(() => plan(tmp, ["github"]), /unknown local skill/);
  inventory(grouped, links);

  const expected = join(grouped, roles.get("delivery-common"), script);
  assert.ok(!hits(links + "/pr-create/" + ref, expected));
  assert.ok(hits(resolve(links, "pr-create", ref), expected));
  const both = plan(repoRoot, providers);
  assert.equal(both.filter(skill => skill.name === "pr-create").length, 1);
  console.log("both providers / with base", both.length, plan(repoRoot, ["base", ...providers]).length);
  for (const service of providers) {
    const selected = plan(repoRoot, [service]);
    const full = plan(repoRoot, ["base", service]);
    assert.ok(!selected.some(skill => skill.name === "delivery-common"));
    const copy = join(copies, service);
    for (const { name } of full) cpSync(join(grouped, roles.get(name), name), join(copy, name), { recursive: true });
    const guide = service + "-common/references/pr-create.md";
    assert.ok(hits(join(links, guide), join(grouped, roles.get(service + "-common"), guide)));
    assert.ok(hits(copy + "/pr-create/" + ref, join(copy, script)));
    check(source, service);
    check(links, service);
    check(copy, service);

    const out = join(tmp, "export-" + service);
    const result = exportProfile(tmp, service, out);
    assert.equal(result.status, 0, result.stderr);
    const manifest = JSON.parse(readFileSync(join(out, "skills-bundle.json"), "utf8"));
    const added = manifest.local.filter(item => item.origin === "dependency").map(item => item.name);
    assert.deepEqual(added.sort(), ["delivery-common", "worktree-runtime-cleanup"]);
    const bundle = join(out, "skills");
    assert.deepEqual(readdirSync(bundle).sort(), [...selected.map(item => item.name), ...added].sort());
    check(bundle, service);
    console.log(service, "selected / with base / exported", selected.length, full.length, manifest.local.length);
  }

  const excluded = join(tmp, "excluded");
  const conflict = exportProfile(tmp, "base,github", excluded, "--exclude", "delivery-common");
  assert.match(conflict.stderr, /delivery-common is required by pr-create/);
  const partial = exportProfile(tmp, "github", excluded, "--exclude", "github-common");
  assert.equal(partial.status, 0, partial.stderr);
  assert.ok(statSync(join(excluded, "skills", entry)).isFile());
  assert.equal(statSync(join(excluded, "skills/github-common"), { throwIfNoEntry: false }), undefined);

  // A provider-only view can reach a file it did not install through a flat source link.
  const sparse = join(tmp, "sparse");
  mkdirSync(sparse);
  for (const { name, path } of plan(repoRoot, ["github"])) symlinkSync(path, join(sparse, name));
  assert.equal(statSync(join(sparse, "azure-devops-common"), { throwIfNoEntry: false }), undefined);
  const raw = sparse + "/pr-create/" + ref;
  assert.ok(hits(raw, join(source, script)));
  assert.equal(statSync(resolve(raw), { throwIfNoEntry: false }), undefined);

  const guide = "github-common/references/pr-create.md";
  appendFileSync(join(grouped, roles.get("github-common"), guide), "\nUpdated guide.\n");
  assert.match(readFileSync(join(links, guide), "utf8"), /Updated guide\.\n$/);
  const original = join(grouped, roles.get("delivery-common"), "delivery-common");
  renameSync(original, original + "-moved");
  assert.ok(!statSync(join(links, script), { throwIfNoEntry: false }));
  check(join(copies, "github"), "github");
  console.log("target checks, exclusion by profile and stale link control passed");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
