#!/usr/bin/env node
// Read one agent-workflow workflow, or list the available ones. Read only.
//
// node read-workflow.mjs --base <full commit ID | none> [<name>]
//
// Run from the project's checkout. Project workflows are the regular files
// .agents/workflows/<name>.md committed at --base. Every other copy, such as
// an uncommitted or changed one, is listed under notUsed and never read as a
// workflow. Use "none" only where no commit exists: outside Git or before the
// first commit.
//
// A project file holds only these level-2 headings, each at most once:
//   Completion, Required rules, Approvals, Suggested steps, After a failure
// One "# Title" line may come first, before any other text. It is ignored and
// never returned. Any other level-1 or level-2 heading, a title underlined with
// "===", or text before the first section is invalid. An empty section counts as
// omitted. A new name needs Completion and Suggested steps.
//
// stdout JSON: outcome, base, candidates [{name, source}], notUsed
// [{path, reason}] and, for a resolved name:
//   source   "built-in", "project", or "project over built-in"
//   builtIn  the absolute path of the built-in file to read, or null
//   project  null, or {path, blob, sections: [{heading, effect, text}]}, where
//            effect is "adds to built-in", "replaces built-in", or "defines"
// Exit 0: resolved or listed. Exit 3: unknown-name or invalid-file, with
// problems. Exit 2: invalid usage or a Git failure, and no result.

import { spawnSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const directory = ".agents/workflows";
const builtIns = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "workflows");
const headings = {
  Completion: "adds to built-in",
  "Required rules": "adds to built-in",
  Approvals: "adds to built-in",
  "Suggested steps": "replaces built-in",
  "After a failure": "replaces built-in",
};
// "one-off" names the record folder of plans that have no workflow file.
const validName = (name) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) && name !== "one-off";

function git(args, allowFailure = false) {
  const result = spawnSync("git", args, {
    timeout: 15000, maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1" },
  });
  if (result.error) throw new Error(`git ${args[0]} failed`);
  if (result.status !== 0) {
    if (allowFailure) return null;
    throw new Error(`git ${args[0]} failed`);
  }
  return result.stdout;
}

function locate(base) {
  const top = git(["rev-parse", "--show-toplevel"], true);
  const root = top === null ? process.cwd() : top.toString().replace(/\r?\n$/, "");
  if (base === "none") {
    // "none" must not hide a committed project workflow.
    if (top !== null && git(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], true) !== null) {
      throw new Error("a commit exists, so pass its full ID as --base");
    }
    return root;
  }
  const commit = git(["rev-parse", "--verify", "--quiet", `${base}^{commit}`], true);
  if (commit?.toString().trim() !== base) throw new Error("--base is not a full commit ID in this repository");
  return root;
}

function committed(base) {
  const files = new Map();
  const problems = [];
  if (base === "none") return { files, problems };
  const rows = (...args) => git(["ls-tree", "-z", "--full-tree", base, "--", ...args])
    .toString().split("\0").filter(Boolean).map((row) => {
      const [, mode, type, blob, file] = /^(\d{6}) (\w+) ([0-9a-f]+)\t([\s\S]*)$/.exec(row);
      return { mode, type, blob, file };
    });
  for (const { type, file } of rows(".agents", directory)) {
    if (type !== "tree") problems.push(`${file} is not a directory at the base`);
  }
  for (const entry of rows(`${directory}/`)) {
    if (entry.file.endsWith(".md")) files.set(entry.file, entry);
  }
  return { files, problems };
}

// Compare bytes, allowing only checkout line-ending conversion.
function notUsed(root, files) {
  const result = [];
  const report = (file, reason) => result.push({ path: file, reason });
  const text = (bytes) => bytes.toString("latin1").replaceAll("\r\n", "\n");
  let names = [];
  try {
    names = readdirSync(path.join(root, directory)).filter((name) => name.endsWith(".md"));
  } catch (error) {
    if (!["ENOENT", "ENOTDIR"].includes(error.code)) throw error;
  }
  for (const file of [...new Set([...files.keys(), ...names.map((name) => `${directory}/${name}`)])].sort()) {
    const entry = files.get(file);
    const onDisk = names.includes(path.posix.basename(file));
    if (!validName(path.posix.basename(file, ".md"))) report(file, "its file name is not a valid workflow name");
    else if (!entry) report(file, "not committed at the base");
    else if (!entry.mode.startsWith("100")) report(file, "not a regular file at the base");
    else if (!onDisk) report(file, "the checkout deletes it; the base version applies");
    else if (!lstatSync(path.join(root, file)).isFile() ||
      text(readFileSync(path.join(root, file))) !== text(git(["cat-file", "blob", entry.blob]))) {
      report(file, "the checkout has a different copy; the base version applies");
    }
  }
  return result;
}

function parse(bytes) {
  const problems = [];
  const sections = [];
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { sections, problems: ["the file is not valid UTF-8"] };
  }
  let fence;
  let previous = "";
  let started = false;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const at = `line ${index + 1}`;
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    const heading = /^ {0,3}(#{1,2})(?:[ \t]+(.*?))??(?:[ \t]+#+)?[ \t]*$/.exec(line);
    const first = !started && line.trim() !== "";
    started ||= first;
    if (first && heading?.[1] === "#") continue;
    if (fence) {
      if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = undefined;
      previous = "";
    } else if (marker && (marker[1][0] === "~" || !marker[2].includes("`"))) {
      fence = marker[1];
    } else if (heading) {
      const name = heading[2] ?? "";
      if (heading[1] !== "##" || !Object.hasOwn(headings, name)) problems.push(`${at}: unknown heading "${line.trim()}"`);
      else if (sections.some((section) => section.heading === name)) problems.push(`${at}: repeated heading "${name}"`);
      sections.push({ heading: name, lines: [] });
      previous = "";
      continue;
    } else if (previous.trim() && /^ {0,3}(?:=+|-+)[ \t]*$/.test(line)) {
      problems.push(`${at}: unknown heading "${previous.trim()}"`);
    }
    if (sections.length) sections.at(-1).lines.push(line);
    else if (line.trim()) problems.push(`${at}: text outside a heading`);
    previous = fence || marker ? "" : line;
  }
  if (fence) problems.push("a code fence is not closed");
  return {
    problems,
    sections: sections.map(({ heading, lines }) => ({ heading, text: lines.join("\n").trim() })).filter((section) => section.text),
  };
}

function main(args) {
  const [flag, base, name, ...rest] = args;
  if (flag !== "--base" || !/^(?:none|[0-9a-f]{40}|[0-9a-f]{64})$/.test(base ?? "") || rest.length) {
    throw new Error("usage: read-workflow.mjs --base <full commit ID | none> [<name>]");
  }
  const root = locate(base);
  const { files, problems } = committed(base);
  const builtIn = readdirSync(builtIns).filter((file) => file.endsWith(".md")).map((file) => file.slice(0, -3));
  const project = [...files.values()].filter((entry) => entry.mode.startsWith("100"))
    .map((entry) => path.posix.basename(entry.file, ".md")).filter(validName);
  const source = (id) => !project.includes(id) ? "built-in" : builtIn.includes(id) ? "project over built-in" : "project";
  const candidates = [...new Set([...builtIn, ...project])].sort().map((id) => ({ name: id, source: source(id) }));
  const finish = (outcome, fields = {}) => {
    process.stdout.write(JSON.stringify({ outcome, base, ...fields, candidates, notUsed: notUsed(root, files) }, null, 2) + "\n");
    return ["resolved", "listed"].includes(outcome) ? 0 : 3;
  };
  if (problems.length) return finish("invalid-file", { problems });
  if (name === undefined) return finish("listed");
  const file = `${directory}/${name}.md`;
  const entry = files.get(file);
  // A name that the project committed in an unusable form must not fall back.
  if (entry && !project.includes(name)) return finish("invalid-file", { name, problems: [`${file} is not a usable regular file at the base`] });
  if (!candidates.some((candidate) => candidate.name === name)) return finish("unknown-name", { name, problems: [`no workflow is named "${name}"`] });
  const overrides = builtIn.includes(name);
  const result = { name, source: source(name), builtIn: overrides ? path.join(builtIns, `${name}.md`) : null, project: null };
  if (entry) {
    const parsed = parse(git(["cat-file", "blob", entry.blob]));
    const missing = overrides ? [] : ["Completion", "Suggested steps"]
      .filter((heading) => !parsed.sections.some((section) => section.heading === heading));
    parsed.problems.push(...missing.map((heading) => `a new workflow needs "## ${heading}"`));
    if (parsed.problems.length) return finish("invalid-file", { name, problems: parsed.problems.map((problem) => `${file}: ${problem}`) });
    result.project = {
      path: file, blob: entry.blob,
      sections: parsed.sections.map(({ heading, text }) => ({ heading, effect: overrides ? headings[heading] : "defines", text })),
    };
  }
  return finish("resolved", result);
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`read-workflow: ${error.message}\n`);
  process.exitCode = 2;
}
