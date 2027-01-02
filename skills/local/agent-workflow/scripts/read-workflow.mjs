#!/usr/bin/env node
// Read one agent-workflow workflow, or list the available ones. Read only.
//
// node read-workflow.mjs --base <full commit ID | none> [<name>]
//
// Run from the project's checkout. Project workflows are the regular files
// .agents/workflows/<name>.md committed at --base. Every other copy, such as
// an uncommitted or changed one, is listed under notUsed and never read as a
// workflow. Use "none" only outside Git.
//
// A project file is read line by line, not as Markdown:
// - One first line "# Title" is ignored and not returned.
// - A line that starts with "## " is a section heading, also in a code block:
//   Completion, Required rules, Approvals, Suggested steps or After a failure,
//   each at most once. Every other line belongs to the section above it.
// - Another heading, text before the first section, a later "# " line outside a
//   code block, and a section name in another heading form stop.
// An empty section counts as omitted. A new name needs Completion and Suggested
// steps.
//
// stdout JSON: outcome, base, candidates [{name, source}], notUsed
// [{path, reason}] and, for a resolved name:
//   source   "built-in", "project", or "project over built-in"
//   builtIn  the absolute path of the built-in file to read, or null
//            as the caller's path names it, so links stay unresolved
//   project  null, or {path, blob, sections: [{heading, effect, text}]}, where
//            effect is "adds to built-in", "replaces built-in", or "defines"
//   defaultBranch  null when Git does not know the remote's default branch, or
//            {ref, matches, containsBase} for it as last fetched: whether it has
//            the same project file, or also none, and whether it contains the
//            base. null means that local data cannot tell
// Exit 0: resolved or listed. Exit 3: unknown-name or invalid-file, with
// problems. Exit 2: invalid usage or a Git failure, and no result.

import { spawnSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const directory = ".agents/workflows";
// argv[1] keeps the path the caller used. import.meta.url would follow a linked
// skill to its source, where a package that is not installed still exists.
const builtIns = path.resolve(path.dirname(process.argv[1]), "..", "workflows");
const headings = {
  Completion: "adds to built-in",
  "Required rules": "adds to built-in",
  Approvals: "adds to built-in",
  "Suggested steps": "replaces built-in",
  "After a failure": "replaces built-in",
};
// "one-off" names the record folder of plans that have no workflow file.
const validName = (name) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) && name !== "one-off";

const isFile = (entry) => entry.mode.startsWith("100");

function run(args, timeout = 15000) {
  const result = spawnSync("git", args, {
    timeout, maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, LC_ALL: "C", GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1" },
  });
  if (result.error) throw new Error(`git ${args[0]} failed`);
  return result;
}

// Read the base's files: "ls-tree ..." or "cat-file blob <blob>".
function git(base, ...args) {
  const result = run(args);
  if (result.status === 0) return result.stdout;
  if (notDownloaded(base, args)) {
    throw new Error(`this partial clone has not downloaded all workflow files of the base. Download them, then run this again:\n  git ls-tree -r -l --full-tree ${base} ${directory}/`);
  }
  throw new Error(`git ${args[0]} failed: ${result.stderr.toString().split("\n")[0]}`);
}

// True only when Git does not find the object, whatever its exit code, and the
// base lacks nothing but objects that a partial clone's remote promised to send.
function notDownloaded(base, args) {
  let object = args.at(-1);
  if (args[0] === "ls-tree") {
    object = /^tree (\w+)/.exec(lookUp("cat-file", "commit", base))?.[1];
    for (const folder of [".agents", "workflows"]) {
      object = lookUp("rev-parse", "--verify", "--quiet", `${object}:${folder}`) ?? object;
    }
  }
  if (run(["cat-file", "-e", object]).status === 0) return false;
  try { // Slow in a large clone, and only used after a failure.
    return run(["rev-list", "--quiet", "--objects", "--no-walk", "--exclude-promisor-objects", base], 60000).status === 0;
  } catch {
    return false;
  }
}

// A failure only means that nothing is known. Never read it as a fact.
function lookUp(...args) {
  const result = run(args);
  return result.status === 0 ? result.stdout.toString().trim() : null;
}

// True only when Git opens no repository here and no folder from here up has a
// .git entry, readable or not.
function outsideGit() {
  if (process.env.GIT_DIR || run(["rev-parse", "--git-dir"]).status === 0) return false;
  for (let folder = process.cwd(); ; folder = path.dirname(folder)) {
    if (lstatSync(path.join(folder, ".git"), { throwIfNoEntry: false })) return false;
    if (folder === path.dirname(folder)) return true;
  }
}

function locate(base) {
  const top = run(["rev-parse", "--show-toplevel"]);
  if (top.status !== 0) {
    if (base === "none" && outsideGit()) return process.cwd();
    throw new Error(`run it from the project's checkout: ${top.stderr.toString().split("\n")[0]}`);
  }
  if (base === "none") throw new Error("\"none\" is only for work outside Git. Pass a full commit ID, or make a first commit if the repository has none");
  if (lookUp("rev-parse", "--verify", "--quiet", `${base}^{commit}`) !== base) {
    throw new Error("--base is not a full commit ID in this repository");
  }
  return top.stdout.toString().replace(/\r?\n$/, "");
}

const tree = (revision, ...args) => ["ls-tree", "-z", "--full-tree", revision, "--", ...args];
const entries = (output) => output.toString().split("\0").filter(Boolean).map((row) => {
  const [, mode, type, blob, file] = /^(\d{6}) (\w+) ([0-9a-f]+)\t([\s\S]*)$/.exec(row);
  return { mode, type, blob, file };
});

function committed(base) {
  const files = new Map();
  const problems = [];
  if (base === "none") return { files, problems };
  // "x" lists x itself and "x/" its children. Ask for one path at a time: with a
  // path below x in the same call, "x" lists its children too.
  const children = entries(git(base, ...tree(base, ".agents/"))).filter(({ file }) => file.toLowerCase() === directory);
  for (const { type, file } of [...entries(git(base, ...tree(base, ".agents"))), ...children]) {
    if (type !== "tree") problems.push(`${file} is not a directory at the base`);
    else if (file !== ".agents" && file !== directory) problems.push(`${file} must be named ${directory}`);
  }
  for (const entry of entries(git(base, ...tree(base, `${directory}/`)))) {
    if (/\.md$/i.test(entry.file)) files.set(entry.file, entry);
  }
  return { files, problems };
}

// Compare the project file, or its absence, with the remote's default branch.
function defaultBranch(base, file, entry) {
  const remotes = lookUp("remote")?.split("\n").filter(Boolean) ?? [];
  const remote = remotes.includes("origin") ? "origin" : remotes.length === 1 ? remotes[0] : null;
  const ref = remote && lookUp("symbolic-ref", "--quiet", `refs/remotes/${remote}/HEAD`);
  const commit = ref && lookUp("rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
  if (!commit) return null;
  const listed = run(tree(commit, file)); // A partial clone may lack this tree.
  const other = listed.status === 0 ? entries(listed.stdout)[0] : null;
  const ancestor = base === "none" ? null : run(["merge-base", "--is-ancestor", base, commit]).status;
  return {
    ref,
    matches: other === null ? null : other?.blob === entry?.blob && other?.mode.slice(0, 3) === entry?.mode.slice(0, 3),
    containsBase: { 0: true, 1: false }[ancestor] ?? null,
  };
}

// Compare bytes, allowing only checkout line-ending conversion.
function notUsed(root, base, files) {
  const result = [];
  const report = (file, reason) => result.push({ path: file, reason });
  const text = (bytes) => bytes.toString("latin1").replaceAll("\r\n", "\n");
  let names = [];
  try {
    names = readdirSync(path.join(root, directory)).filter((name) => /\.md$/i.test(name));
  } catch (error) {
    if (!["ENOENT", "ENOTDIR"].includes(error.code)) throw error;
  }
  for (const file of [...new Set([...files.keys(), ...names.map((name) => `${directory}/${name}`)])].sort()) {
    const entry = files.get(file);
    const onDisk = names.includes(path.posix.basename(file));
    if (!validName(path.posix.basename(file, ".md"))) report(file, "its file name is not a valid workflow name");
    else if (!entry) report(file, "not committed at the base");
    else if (!isFile(entry)) report(file, "not a regular file at the base");
    else if (!onDisk) report(file, "the checkout deletes it; the base version applies");
    else if (!lstatSync(path.join(root, file)).isFile() ||
      text(readFileSync(path.join(root, file))) !== text(git(base, "cat-file", "blob", entry.blob))) {
      report(file, "the checkout has a different copy; the base version applies");
    }
  }
  return result;
}

const names = Object.keys(headings).join("|");
const marks = String.raw`(?:[ \t>*+-]|\d+[.)])*`; // Indentation, quote and list marks.
// How a line looks: invisible characters are dropped, and every Unicode space counts.
const plain = (line) => line.replace(/\p{DI}/gu, "").replace(/\s+/g, " ");
const nearHeading = new RegExp(`^${marks}#{1,2}[ \\t]*(?:${names})[ \\t#]*$`, "i");
const nearTitle = new RegExp(`^${marks}(?:${names})[ \\t]*$`, "i");
const isBlank = (line) => plain(line).trim() === "";

function parse(bytes) {
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { sections: [], problems: ["the file is not valid UTF-8"] };
  }
  if (/\r(?!\n)/.test(text)) return { sections: [], problems: ["a carriage return must be followed by a line feed"] };
  const problems = [];
  const sections = [];
  const lines = text.split(/\r?\n/);
  const first = lines.findIndex((line) => !isBlank(line));
  let fence = null; // Decides only whether a "# " line is a comment in code.
  for (const [index, line] of lines.entries()) {
    const stop = (problem) => problems.push(`line ${index + 1}: ${problem}`);
    if (index === first && line.startsWith("# ")) continue;
    if (line.startsWith("## ")) {
      const heading = line.slice(3).replace(/[ \t]+#+[ \t]*$/, "").replace(/^[ \t]+|[ \t]+$/g, "");
      if (!Object.hasOwn(headings, heading)) stop(`unknown heading "${line}". "## " starts a section also in a code block; if this is text, put a space before it`);
      else if (sections.some((section) => section.heading === heading)) stop(`repeated heading "${heading}". "## " starts a section also in a code block; use each name once`);
      sections.push({ heading, lines: [] });
      continue;
    }
    const marker = /^(`{3,}|~{3,})(.*)$/.exec(line);
    if (!fence) fence = marker?.[1] ?? null;
    else if (marker?.[1].startsWith(fence) && isBlank(marker[2])) fence = null;
    if ((nearHeading.test(plain(line)) && !line.startsWith("# ")) || (nearTitle.test(plain(line)) && /^[ \t>]*(?:=+|-+)[ \t]*$/.test(plain(lines[index + 1] ?? "")))) {
      stop(`"${line.trim()}" looks like a section; start the line with "## " and the name, or reword it`);
    } else if (!fence && line.startsWith("# ")) {
      stop(`"${line}" is a second title; only the first line can be one`);
    }
    if (sections.length) sections.at(-1).lines.push(line);
    else if (!isBlank(line)) stop("text before the first section");
  }
  for (const { lines: body } of sections) {
    while (body.length && isBlank(body[0])) body.shift();
    while (body.length && isBlank(body.at(-1))) body.pop();
  }
  return { problems, sections: sections.filter(({ lines: body }) => body.length).map(({ heading, lines: body }) => ({ heading, text: body.join("\n") })) };
}

function main(args) {
  const [flag, base, name, ...rest] = args;
  if (flag !== "--base" || !/^(?:none|[0-9a-f]{40}|[0-9a-f]{64})$/.test(base ?? "") || rest.length) {
    throw new Error("usage: read-workflow.mjs --base <full commit ID | none> [<name>]");
  }
  const root = locate(base);
  const { files, problems } = committed(base);
  const builtIn = readdirSync(builtIns).filter((file) => file.endsWith(".md")).map((file) => file.slice(0, -3));
  const project = [...files.values()].filter(isFile)
    .map((entry) => path.posix.basename(entry.file, ".md")).filter(validName);
  // A name that differs only in letter case must not fall back to the built-in.
  for (const file of files.keys()) {
    const exact = [...builtIn, name].map((id) => `${directory}/${id}.md`).find((id) => id.toLowerCase() === file.toLowerCase());
    if (exact && exact !== file) problems.push(`${file} must be named ${exact}`);
  }
  const source = (id) => !project.includes(id) ? "built-in" : builtIn.includes(id) ? "project over built-in" : "project";
  const candidates = [...new Set([...builtIn, ...project])].sort().map((id) => ({ name: id, source: source(id) }));
  const finish = (outcome, fields = {}) => {
    process.stdout.write(JSON.stringify({ outcome, base, ...fields, candidates, notUsed: notUsed(root, base, files) }, null, 2) + "\n");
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
  const result = { name, source: source(name), builtIn: overrides ? path.join(builtIns, `${name}.md`) : null, project: null, defaultBranch: defaultBranch(base, file, entry) };
  if (entry) {
    const parsed = parse(git(base, "cat-file", "blob", entry.blob));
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
