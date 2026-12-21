import assert from "node:assert/strict";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "yaml";
import { catalog } from "./public-calls.mjs";

const source = path.join(import.meta.dirname, "trial");
const entries = { github: "github-issue-triage", azure: "azure-devops-work-item-triage" };
const profile = { github: "github", azure: "azure-devops" };
const shared = "task-triage";
const read = (file) => readFile(file, "utf8");

// #574. Only in a fresh disposable copy, before resolving its profiles.
// Both variants carry the same Markdown, with no executable procedure.
export async function preparePair(fixture, providers, renamed) {
  assert.ok(providers.length && providers.every(p => Object.hasOwn(entries, p)));
  const root = path.join(fixture.dotfiles, "skills");
  const pair = path.join(import.meta.dirname, "pair");
  const template = await read(path.join(pair, "SKILL.md"));
  const catalogArm = renamed ? "renamed" : "description";
  const descriptions = catalog(providers[0], providers.length === 2, catalogArm);
  for (const p of providers) {
    const file = path.join(root, "profiles", profile[p] + ".json");
    const original = await read(file);
    assert.ok(JSON.parse(original).local.includes(entries[p]));
    if (renamed) await writeFile(file, original.replace('"' + entries[p] + '"', '"' + shared + '"'));
  }
  for (const name of renamed ? [shared] : providers.map(p => entries[p])) {
    const allowed = providers.filter(p => renamed || entries[p] === name);
    const dir = path.join(root, "local", name);
    await mkdir(dir, { recursive: true });
    const { description } = descriptions.find(entry => entry.name === name);
    const entry = template.replace(/^name: .+$/m, "name: " + name)
      .replace(/^description: .+$/m, "description: " + description)
      .replace(/^- \[(github|azure)\].*\n/gm, (line, p) => allowed.includes(p) ? line : "");
    await writeFile(path.join(dir, "SKILL.md"), entry);
    for (const p of allowed) await cp(path.join(pair, p + ".md"), path.join(dir, p + ".md"));
  }
}

// Prepare only a fresh createFixture copy of the repository skills.
export async function prepareTrial(fixture, providers, renamed) {
  const root = path.join(fixture.dotfiles, "skills");
  const local = path.join(root, "local");
  const common = path.join(local, "triage-common/trial");
  await mkdir(common);
  const template = await read(path.join(source, "SKILL.md"));
  const descriptions = catalog(providers[0], providers.length === 2, renamed ? "renamed" : "description");
  for (const module of ["workflow", "target", ...providers]) {
    await cp(path.join(source, module + ".mjs"), path.join(common, module + ".mjs"));
  }
  for (const provider of providers) {
    const file = path.join(root, "profiles", profile[provider] + ".json");
    const data = JSON.parse(await read(file));
    if (renamed) {
      data.local = data.local.map(name => name === entries[provider] ? shared : name);
      await writeFile(file, JSON.stringify(data));
    }
  }
  for (const name of renamed ? [shared] : providers.map(p => entries[p])) {
    const allowed = renamed ? providers : providers.filter(p => entries[p] === name);
    const { description } = descriptions.find(entry => entry.name === name);
    const skill = template.replace(/^name: .+$/m, "name: " + name)
      .replace(/^description: .+$/m, "description: " + description)
      .replace(/^- \[(github|azure)\].*\n/gm, (line, p) => allowed.includes(p) ? line : "")
      .replace(/\]\((\w+\.mjs)\)/g, "](../triage-common/trial/$1)");
    await mkdir(path.join(local, name), { recursive: true });
    await writeFile(path.join(local, name, "SKILL.md"), skill);
  }
}

// Tests load the actual installed or exported entry and its references, never
// arbitrary paths from a reply. A stale copy cannot silently pass as current.
export async function loadTrial(view, name, providers) {
  assert.ok([shared, ...Object.values(entries)].includes(name));
  const text = await read(path.join(view, name, "SKILL.md"));
  const metadata = parse(text.split("---")[1]);
  assert.equal(metadata.name, name);
  assert.equal(metadata["disable-model-invocation"], true);
  const fixed = Object.keys(entries).find(p => entries[p] === name);
  assert.ok(!fixed || providers.includes(fixed), "unselected entry");
  const modules = {};
  for (const file of ["workflow", "target", "github", "azure"]) {
    const link = "../triage-common/trial/" + file + ".mjs";
    const selected = !entries[file] || (fixed ? fixed === file : providers.includes(file));
    assert.equal(text.includes("](" + link + ")"), selected, "unexpected or missing link " + file);
    if (!selected) continue;
    const installed = path.join(view, name, link);
    assert.equal(await read(installed), await read(path.join(source, file + ".mjs")), "stale " + file);
    modules[file] = await import(pathToFileURL(installed));
  }
  assert.ok(modules.workflow && modules.target);
  return (request, context, attempt) => {
    if (request.name !== name) return { status: "inactive" };
    return modules.workflow.run({ request, context, fixed, modules, attempt });
  };
}
