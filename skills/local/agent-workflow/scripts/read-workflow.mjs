#!/usr/bin/env node
// Read one agent-workflow workflow, or list the available ones. Read only.
//
// node read-workflow.mjs --base <full commit ID | none> [<name>]
//
// Run from the project's checkout. Project workflows are the regular files
// .agents/workflows/<name>.md committed at --base. Every other copy, such as
// an uncommitted or changed one, is listed under notUsed and never read as a
// workflow. Use "none" only where no commit exists: outside Git or before the
// first commit. Any other Git failure stops.
//
// A project file holds only these level-2 headings, each at most once:
//   Completion, Required rules, Approvals, Suggested steps, After a failure
// One "# Title" line may come first, before any other text. It is ignored and
// never returned. Any other level-1 or level-2 heading, a title underlined with
// "===", or text before the first section is invalid. An empty section counts as
// omitted. A new name needs Completion and Suggested steps. Markdown that could
// move a section boundary is refused instead of interpreted; see parse().
//
// stdout JSON: outcome, base, candidates [{name, source}], notUsed
// [{path, reason}] and, for a resolved name:
//   source   "built-in", "project", or "project over built-in"
//   builtIn  the absolute path of the built-in file to read, or null
//            as the caller's path names it, so links stay unresolved
//   project  null, or {path, blob, sections: [{heading, effect, text}]}, where
//            effect is "adds to built-in", "replaces built-in", or "defines"
//   defaultBranch  null when Git does not know it, or {ref, matches}: whether
//            the remote's default branch, as last fetched, has the same project
//            file, or also has none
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

function run(args) {
  const result = spawnSync("git", args, {
    timeout: 15000, maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, LC_ALL: "C", GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1" },
  });
  if (result.error) throw new Error(`git ${args[0]} failed`);
  return result;
}

function git(...args) {
  const result = run(args);
  if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr.toString().split("\n")[0]}`);
  return result.stdout;
}

// Exit 1 means that the name does not exist. Any other failure is an error.
function lookUp(...args) {
  const result = run(args);
  if (result.status === 1) return null;
  if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr.toString().split("\n")[0]}`);
  return result.stdout.toString().trim();
}

function locate(base) {
  const top = run(["rev-parse", "--show-toplevel"]);
  // Only this message means outside Git. An ownership refusal, a broken
  // repository or a call from inside .git must not hide committed workflows.
  if (base === "none" && top.status !== 0 && /^fatal: not a git repository \(or any /m.test(top.stderr.toString())) return process.cwd();
  if (top.status !== 0) throw new Error(`run it from the project's checkout: ${top.stderr.toString().split("\n")[0]}`);
  const root = top.stdout.toString().replace(/\r?\n$/, "");
  if (base === "none") {
    if (lookUp("rev-parse", "--verify", "--quiet", "HEAD^{commit}") !== null) {
      throw new Error("a commit exists, so pass its full ID as --base");
    }
    return root;
  }
  if (lookUp("rev-parse", "--verify", "--quiet", `${base}^{commit}`) !== base) {
    throw new Error("--base is not a full commit ID in this repository");
  }
  return root;
}

const rows = (revision, ...args) => git("ls-tree", "-z", "--full-tree", revision, "--", ...args)
  .toString().split("\0").filter(Boolean).map((row) => {
    const [, mode, type, blob, file] = /^(\d{6}) (\w+) ([0-9a-f]+)\t([\s\S]*)$/.exec(row);
    return { mode, type, blob, file };
  });

function committed(base) {
  const files = new Map();
  const problems = [];
  if (base === "none") return { files, problems };
  for (const { type, file } of rows(base, ".agents", directory)) {
    if (type !== "tree") problems.push(`${file} is not a directory at the base`);
  }
  for (const { file } of rows(base, ".agents/")) {
    if (file !== directory && file.toLowerCase() === directory) problems.push(`${file} must be named ${directory}`);
  }
  for (const entry of rows(base, `${directory}/`)) {
    if (/\.md$/i.test(entry.file)) files.set(entry.file, entry);
  }
  return { files, problems };
}

// Compare the project file, or its absence, with the remote's default branch.
function defaultBranch(file, entry) {
  if (run(["rev-parse", "--git-dir"]).status !== 0) return null; // locate() allowed only outside Git.
  const remotes = git("remote").toString().split("\n").filter(Boolean);
  const remote = remotes.includes("origin") ? "origin" : remotes.length === 1 ? remotes[0] : null;
  const ref = remote && lookUp("symbolic-ref", "--quiet", `refs/remotes/${remote}/HEAD`);
  const commit = ref && lookUp("rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
  if (!commit) return null;
  const [other] = rows(commit, file);
  return { ref, matches: entry ? other !== undefined && isFile(other) && other.blob === entry.blob : other === undefined };
}

// Compare bytes, allowing only checkout line-ending conversion.
function notUsed(root, files) {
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
      text(readFileSync(path.join(root, file))) !== text(git("cat-file", "blob", entry.blob))) {
      report(file, "the checkout has a different copy; the base version applies");
    }
  }
  return result;
}

// Section headings start in column 1, where CommonMark ends every list and
// quote. What could still hide or create such a heading is refused with its
// reason: HTML blocks, fences opened on a list or quote line, fence content
// left of its fence, and lines that may underline a heading.
const container = String.raw`(?:[ \t]|>|[-+*](?=[ \t])|\d{1,9}[.)](?=[ \t]))`;
const fenceLine = new RegExp(String.raw`^(${container}*)(${"`{3,}(?=[^`]*$)"}|~{3,})(.*)$`, "s");
const nestedHeading = new RegExp(String.raw`^${container}+#{1,2}(?:[ \t]|$)`);
const html = new RegExp(String.raw`<!--|^${container}*<(?:[!?/]|[a-z][a-z0-9-]*(?:[\s/>]|$))`, "i");
const rule = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
// Text under one of these lines starts a new paragraph or stays in the list item.
const listItem = /^( *(?:[-+*]|\d{1,9}[.)]) +)\S/;
const interrupts = /^ {0,3}(?:#{3,6}(?:[ \t]|$)|>|(?:[-+*]|1[.)]) +\S)/;

function parse(bytes) {
  const problems = [];
  const sections = [];
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { sections, problems: ["the file is not valid UTF-8"] };
  }
  // Markdown readers disagree on whether a lone carriage return ends a line.
  if (/\r(?!\n)/.test(text)) return { sections, problems: ["a carriage return must be followed by a line feed"] };
  let fence = null;
  let started = false;
  let paragraph = false; // The previous line may belong to a top-level paragraph.
  let item = 0; // Text indented this far stays in the last list item; 0 is none.
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const stop = (problem) => problems.push(`line ${index + 1}: ${problem}`);
    const blank = /^[ \t]*$/.test(line);
    const first = !started && !blank;
    started ||= first;
    const marker = fenceLine.exec(line);
    const heading = /^(#{1,2})(?:[ \t]+(.*?))??(?:[ \t]+#+)?[ \t]*$/s.exec(line);
    if (fence) {
      if (!blank && !line.startsWith(fence.indent)) {
        stop("text in a code fence must not start left of the fence");
        fence = null;
      } else if (marker?.[2].startsWith(fence.marker) && /^[ \t]*$/.test(marker[3])) {
        if (marker[1] === fence.indent) fence = null;
        else stop("a closing code fence must line up with its opening");
      }
    } else if (heading) {
      paragraph = false;
      item = 0;
      if (first && heading[1] === "#") continue;
      const name = heading[2] ?? "";
      if (heading[1] !== "##" || !Object.hasOwn(headings, name)) stop(`unknown heading "${line.trim()}"`);
      else if (sections.some((section) => section.heading === name)) stop(`repeated heading "${name}"`);
      sections.push({ heading: name, lines: [] });
      continue;
    } else if (marker) {
      if (marker[1].trim()) stop("a code fence must start on its own line, below the list item or quote");
      fence = { indent: marker[1], marker: marker[2] };
      paragraph = false;
      if (!line.startsWith(" ".repeat(item))) item = 0;
    } else if (html.test(line)) {
      stop("an HTML tag or comment must be inside a code fence or backticks");
      paragraph = false;
    } else if (nestedHeading.test(line)) {
      stop("a level-1 or level-2 heading must start the line; put other # text in a code fence");
    } else if (blank) {
      paragraph = false;
    } else if (/^[ \t]*(?:=+|-+)[ \t]*$/.test(line) && (paragraph || /^[ \t]/.test(line))) {
      stop(`"${line.trim()}" may make the text above it a heading; put a blank line before it and do not indent it`);
      paragraph = false;
    } else if (rule.test(line) || /^ {0,3}#{3,6}(?:[ \t]|$)/.test(line)) {
      paragraph = false;
      if (!line.startsWith(" ".repeat(item))) item = 0;
    } else if (interrupts.test(line) || (!paragraph && listItem.test(line))) {
      paragraph = false;
      item = listItem.exec(line)?.[1].length ?? 0;
    } else if (!item || !line.startsWith(" ".repeat(item))) {
      paragraph = true;
      item = 0;
    }
    if (sections.length) sections.at(-1).lines.push(line);
    else if (!blank) stop("text outside a heading");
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
  const result = { name, source: source(name), builtIn: overrides ? path.join(builtIns, `${name}.md`) : null, project: null, defaultBranch: defaultBranch(file, entry) };
  if (entry) {
    const parsed = parse(git("cat-file", "blob", entry.blob));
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
