// Disposable #579 rehearsal. The normal installer has no migration mode.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync, constants, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync,
  realpathSync, renameSync, symlinkSync, writeFileSync,
} from "node:fs";
import path from "node:path";
import { copyMarker, parseCopyMarker, snapshot } from "../../../shared-links.js";
import { resolveProfiles } from "../../../skill-profiles.js";
import { repoRoot, runSkills } from "../../skills-helpers.mjs";
import { calls, targets } from "./cases.mjs";
import { compareOldCall, pauseOldCall } from "./migration.mjs";
import { catalog as trialCatalog } from "./public-calls.mjs";

const entry = "task-triage";
const previous = "4fabc33bc85d30ffa3d3143f7f3f17d88bddd40e";
const agents = ["codex", "claude-code"];
const read = file => readFileSync(file, "utf8");
const stat = file => lstatSync(file, { throwIfNoEntry: false });
const copy = (from, to) => cpSync(from, to, { recursive: true, force: false, errorOnExist: true, verbatimSymlinks: true });

// Check both hosts before staging anything at the fixed source path.
// Only the two known user links share a view in this fixture.
function inspect(views, local, selected, userRoot) {
  for (const { dir, project } of views) {
    assert.equal(realpathSync(dir), project ? dir : userRoot, "unexpected physical root");
    const expected = new Set(selected);
    if (!project) expected.add("synced");
    for (const name of readdirSync(dir)) {
      if (project && selected.some(n => name === copyMarker(n))) continue;
      assert.ok(expected.delete(name), "unexpected occupant " + name);
      if (name === "synced") continue;
      const source = path.join(local, name);
      const dest = path.join(dir, name);
      if (project) {
        const marker = path.join(dir, copyMarker(name));
        assert.ok(stat(marker)?.isFile(), "missing copy marker");
        const saved = parseCopyMarker(read(marker));
        assert.equal(saved?.source, source, "wrong owner");
        assert.deepEqual({ ...snapshot(dest) }, saved.files, "edited copy");
        assert.deepEqual(snapshot(dest), snapshot(source), "stale copy");
      } else {
        assert.ok(stat(dest).isSymbolicLink());
        assert.equal(path.resolve(dir, readlinkSync(dest)), source);
        assert.equal(realpathSync(dest), source);
      }
      assert.ok(read(path.join(dest, "SKILL.md")).split(/\r?\n/).includes("name: " + name), "wrong declared name");
    }
    assert.equal(expected.size, 0);
  }
}

// Replay the exported README by hand. Standalone recipients have neither
// setup nor its copy markers. The two exports are retained outside discovery.
function verifyStandalone(root, before, after) {
  const names = bundle => JSON.parse(read(path.join(bundle, "..", "skills-bundle.json"))).local.map(s => s.name);
  const previousNames = names(before);
  const nextNames = names(after);
  const old = previousNames.find(name => Object.values(calls).includes(name));
  assert.ok(old);
  assert.ok(nextNames.includes(entry));
  for (const [host, file] of [[".agents", "AGENTS.md"], [".claude", "CLAUDE.md"]]) {
    const project = path.join(root, "manual-" + host);
    const dir = path.join(project, host, "skills");
    const rule = path.join(project, file);
    const merged = bundle => "Local instructions.\n" + read(path.join(bundle, "..", file));
    const saved = path.join(root, "manual-backup-" + host);
    copy(before, dir);
    writeFileSync(rule, merged(before));
    const unrelated = path.join(dir, "unrelated");
    mkdirSync(unrelated);
    writeFileSync(path.join(unrelated, "SKILL.md"), "name: unrelated\n");
    const original = snapshot(project);
    const check = (bundle, installed) => {
      assert.equal(realpathSync(dir), dir);
      assert.deepEqual(readdirSync(dir).sort(), [...installed, "unrelated"].sort(), "unknown occupant");
      for (const name of installed) {
        const target = path.join(dir, name);
        assert.equal(realpathSync(target), target);
        assert.deepEqual(snapshot(target), snapshot(path.join(bundle, name)), "edited package");
      }
      assert.equal(read(rule), merged(bundle));
      assert.equal(read(path.join(unrelated, "SKILL.md")), "name: unrelated\n");
    };

    // A local edit or an unowned occupant must stop the switch before any move.
    const edit = path.join(dir, old, "local.txt");
    writeFileSync(edit, "local");
    assert.throws(() => check(before, previousNames), /edited package/);
    assert.equal(read(edit), "local");
    mkdirSync(saved);
    renameSync(edit, path.join(saved, "edit"));
    const conflict = path.join(dir, entry);
    mkdirSync(conflict);
    writeFileSync(path.join(conflict, "SKILL.md"), "foreign");
    assert.throws(() => check(before, previousNames), /unknown occupant/);
    renameSync(conflict, path.join(saved, "conflict"));
    check(before, previousNames);

    const setAside = (installed, backup) => {
      mkdirSync(backup);
      for (const name of installed) renameSync(path.join(dir, name), path.join(backup, name));
      renameSync(rule, path.join(backup, file));
    };
    const backup = path.join(saved, "prior");
    copy(project, backup);
    assert.deepEqual(snapshot(backup), original);
    setAside(previousNames, path.join(saved, "retired"));
    for (const name of nextNames) copy(path.join(after, name), path.join(dir, name));
    writeFileSync(rule, merged(after), { flag: "wx" });
    check(after, nextNames);
    assert.match(read(rule), /## Explicit skill requests/);
    for (const name of Object.values(calls)) assert.equal(stat(path.join(dir, name)), undefined);

    const later = path.join(dir, entry, "local.txt");
    writeFileSync(later, "later");
    assert.throws(() => check(after, nextNames), /edited package/);
    renameSync(later, path.join(saved, "later"));
    check(after, nextNames);
    setAside(nextNames, path.join(saved, "replacements"));
    for (const name of previousNames) copy(path.join(backup, host, "skills", name), path.join(dir, name));
    copy(path.join(backup, file), rule);
    check(before, previousNames);
    assert.deepEqual(snapshot(project), original);
    assert.equal(read(path.join(saved, "later")), "later");
    assert.equal(read(path.join(saved, "conflict/SKILL.md")), "foreign");
    copyFileSync(path.join(saved, "edit"), edit, constants.COPYFILE_EXCL);
    assert.equal(read(edit), "local");
  }
}

export function verifySwitch(fixture, profiles, runExport) {
  const { root, dotfiles, project, home } = fixture;
  const local = path.join(dotfiles, "skills/local");
  const userRoot = path.join(dotfiles, ".agents/user/skills");
  const views = [project, home].flatMap(parent => [".agents", ".claude"].map(host =>
    ({ dir: path.join(parent, host, "skills"), project: parent === project })));
  const archive = spawnSync("git", ["archive", previous, "skills", "ai-rules/base", "ai-rules/agents"], {
    cwd: repoRoot, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1" },
  });
  assert.equal(archive.status, 0, archive.stderr.toString());
  const unpack = spawnSync("tar", ["-xf", "-"], { input: archive.stdout, cwd: dotfiles });
  assert.equal(unpack.status, 0, unpack.stderr.toString());
  const ruleFiles = ["ai-rules/agents/codex.md", "ai-rules/agents/claude.md"];
  const profileFiles = profiles.map(p => path.join("skills/profiles", p + ".json"));
  const providers = profiles.map(p => p === "github" ? p : "azure");
  const owners = providers.map(p => calls[p].replace("-triage", "-review"));
  const plan = () => resolveProfiles(dotfiles, profiles, agents, "project");
  const original = plan().local.map(s => s.name);
  const selected = [...original.filter(n => !Object.values(calls).includes(n)), entry].sort();
  const next = resolveProfiles(repoRoot, profiles, agents, "project");
  assert.deepEqual(next.local.map(s => s.name), selected);
  assert.deepEqual(next.external, plan().external);
  const args = ["--profile", profiles.join(",")];
  function install(label, selected) {
    const out = path.join(fixture.outParent, label);
    const result = runExport([...args, "--out", out], fixture);
    assert.equal(result.status, 0, result.stderr);
    for (const file of ["AGENTS.md", "CLAUDE.md"]) {
      assert.equal(read(path.join(out, file)).includes("## Explicit skill requests"), label === "candidate");
    }
    const records = profileFiles.map(file => [path.join(dotfiles, file), read(path.join(dotfiles, file))]);
    // Preserve real external declarations for export. Install only the local packages.
    for (const [file, text] of records) writeFileSync(file, JSON.stringify({ ...JSON.parse(text), external: [] }));
    assert.deepEqual(plan().external, []);
    assert.deepEqual(plan().local.map(s => s.name), selected);
    for (const scope of ["user", "project"]) {
      const installed = runSkills(["--scope", scope, ...args, ...(scope === "project" ? ["--copy"] : [])], fixture, { cwd: project });
      assert.equal(installed.status, 0, installed.stderr);
    }
    assert.equal(existsSync(fixture.log), false);
    for (const [file, text] of records) writeFileSync(file, text);
    return path.join(out, "skills");
  }

  const before = install("before", original);
  const control = trialCatalog(providers[0], providers.length === 2, "current");
  for (const p of providers) {
    const old = read(path.join(before, calls[p], "SKILL.md"));
    assert.ok(old.split(/\r?\n/).includes("description: " + control.find(e => e.name === calls[p]).description));
  }
  mkdirSync(path.join(userRoot, "synced"), { recursive: true });
  const sentinel = path.join(userRoot, "synced/keep");
  writeFileSync(sentinel, "untouched");
  const check = selected => {
    inspect(views, local, selected, userRoot);
    assert.equal(read(sentinel), "untouched");
  };
  check(original);
  const catalog = dir => new Map(readdirSync(dir).filter(n => !n.startsWith(".") && n !== "synced")
    .map(n => [n, read(path.join(dir, n, "SKILL.md"))]));
  const paused = views.flatMap(({ dir }) => providers.map(p => ({ dir, call: pauseOldCall(p, catalog(dir)) })));
  const saved = path.join(root, "saved");
  copy(path.join(dotfiles, "skills"), path.join(saved, "skills"));
  copy(path.join(dotfiles, "ai-rules"), path.join(saved, "ai-rules"));
  assert.deepEqual(snapshot(path.join(saved, "ai-rules")), snapshot(path.join(dotfiles, "ai-rules")));
  assert.deepEqual(snapshot(path.join(saved, "skills")), snapshot(path.join(dotfiles, "skills")));
  for (const [i, { dir }] of views.entries()) {
    const backup = path.join(saved, String(i));
    copy(realpathSync(dir), backup);
    assert.deepEqual(snapshot(backup, true), snapshot(dir, true));
  }

  // Challenge ownership before touching either host. Simulate the owner
  // setting aside each conflict outside the catalog after the stop.
  const projectView = views[1].dir;
  const old = calls[providers[0]];
  const edit = path.join(projectView, old, "local.txt");
  writeFileSync(edit, "local");
  assert.throws(() => check(original), /edited copy/);
  const editBackup = path.join(saved, "local.txt");
  renameSync(edit, editBackup);
  assert.equal(read(editBackup), "local");
  const foreign = path.join(projectView, entry);
  mkdirSync(foreign);
  writeFileSync(path.join(foreign, "SKILL.md"), "foreign");
  assert.throws(() => check(original), /unexpected occupant/);
  renameSync(foreign, path.join(saved, "foreign"));
  const alias = path.join(projectView, "Task-Triage");
  symlinkSync(path.join(projectView, old), alias, "dir");
  assert.throws(() => check(original), /unexpected occupant/);
  renameSync(alias, path.join(saved, "alias"));
  const priorSource = path.join(local, old);
  const changed = path.join(priorSource, "SKILL.md");
  const originalText = read(changed);
  writeFileSync(changed, originalText + "\nModified source.\n");
  assert.throws(() => check(original), /stale copy/);
  writeFileSync(changed, originalText);
  const marker = path.join(projectView, copyMarker(old));
  const text = read(marker);
  writeFileSync(marker, JSON.stringify({ ...JSON.parse(text), source: "other" }));
  assert.throws(() => check(original), /wrong owner/);
  writeFileSync(marker, text);
  check(original);

  // A blanket update of the source first breaks existing user links.
  const withheld = path.join(root, "withheld");
  renameSync(priorSource, withheld);
  for (const { dir, project: isProject } of views) {
    if (isProject) continue;
    assert.ok(stat(path.join(dir, old)).isSymbolicLink());
    assert.equal(existsSync(path.join(dir, old, "SKILL.md")), false);
  }
  renameSync(withheld, priorSource);
  check(original);

  const swap = (from, retired) => {
    for (const file of [...ruleFiles, ...profileFiles, ...owners.map(name => path.join("skills/local", name))]) {
      const target = path.join(dotfiles, file);
      renameSync(target, path.join(root, retired + "-" + path.basename(file)));
      copy(path.join(from, file), target);
    }
  };
  copy(path.join(repoRoot, "skills/local", entry), path.join(local, entry));
  swap(repoRoot, "old");
  const after = install("candidate", selected);
  verifyStandalone(root, before, after);
  check(selected);
  for (const { dir, call } of paused) assert.equal(compareOldCall(call, catalog(dir), targets[call.target.provider]), "stop: name missing");
  for (const dir of [after, ...views.map(v => v.dir)]) {
    assert.ok(catalog(dir).has(entry));
    for (const owner of owners) {
      const guide = path.join(owner, "references/triage.md");
      assert.equal(read(path.join(dir, guide)), read(path.join(repoRoot, "skills/local", guide)));
    }
    for (const n of Object.values(calls)) assert.equal(stat(path.join(dir, n)), undefined);
  }
  for (const p of providers) renameSync(path.join(local, calls[p]), path.join(root, calls[p]));

  // Restore whole Review trees. An overlay would strand references/triage.md.
  for (const p of providers) copy(path.join(saved, "skills/local", calls[p]), path.join(local, calls[p]));
  swap(saved, "new");
  const restored = install("restored", original);
  check(original);
  assert.deepEqual(snapshot(restored), snapshot(before));
  for (const file of ["AGENTS.md", "CLAUDE.md"]) {
    assert.equal(read(path.join(restored, "..", file)), read(path.join(before, "..", file)));
  }
  for (const owner of owners) {
    assert.deepEqual(snapshot(path.join(local, owner)), snapshot(path.join(saved, "skills/local", owner)));
  }
  renameSync(path.join(local, entry), path.join(root, entry));
  for (const { dir } of views) assert.equal(stat(path.join(dir, entry)), undefined);
  copyFileSync(editBackup, edit, constants.COPYFILE_EXCL);
  assert.equal(read(edit), "local");
  writeFileSync(edit, "later");
  assert.throws(() => copyFileSync(editBackup, edit, constants.COPYFILE_EXCL), { code: "EEXIST" });
  assert.equal(read(edit), "later");
  assert.equal(read(editBackup), "local");
  assert.equal(read(path.join(saved, "foreign/SKILL.md")), "foreign");
}
