#!/usr/bin/env node
// Compute the sensitive inputs to resolve-tier-procedure.mjs in the target repo.
//
// node match-sensitive-paths.mjs --base <commit> --state <v1.json>
//                               [--classifications <evidence.json>]
//
// Start with "unknown" in the latest final taskDiffSensitive and, for a
// focused next/current, deltaSensitive. A known value must agree on replay.
// Use full commit IDs. Policy always comes from base. The task compares base
// to head and the optional delta compares the preceding reviewed head to head.
//
// stdout JSON: scope {base, head, previous}, task and optional delta (each
// {outcome, matchedPaths}), ignoredEntries from root AGENTS.md, and unknown
// facts. Each fact identifies a path, mode, blob (or gitlink ID) and source.
// Exit 3: unknown. Check the relevant committed versions and each named base
// policy. Save {scope, answers} privately. Each answer copies one fact and
// adds a nonempty reason citing the evidence, plus:
//   source "defaults": defaults, an array of applicable categories BEFORE
//     exclusions (ci, auth, setup, permissions, instructions), [] if none.
//   source <policy path>: matched, a boolean for that source's free text.
// Only a bullet containing a single backtick-quoted pattern under
// "## Sensitive paths" in SECURITY.md is an automatic addition. Review
// other prose, including headings, explicitly. In both Markdown documents
// interpret bullet entries relative to their enclosing list items. Skip
// indented code and backtick or tilde fences, including fences inside
// bullet or ordered lists. Require an explicit close in the same container.
// Unsupported CODEOWNERS patterns also need review.
// Re-run with those answers. Do not copy secret values into reasons.
// Exit 0: matched or none for each range. Only then does the result also
// contain state, the v1 input with only those sensitivity fields populated.
// Exit 2: invalid input, conflicting evidence or Git failure. No result.
// No edits to the input files, index or worktree.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { readState, resolve } from "./resolve-tier-procedure.mjs";

const protectedName = /(?:^|\/)(?:(?:AGENTS|CLAUDE|GEMINI|SECURITY|REVIEW)\.md|CODEOWNERS)$/;
// Only positive, recognizable conventions. A miss cannot establish that a
// file contains no authorization logic, installation script, etc.
const categories = {
  ci: ["CI/CD workflow and pipeline definitions", /^(?:\.github\/workflows\/[^/]+\.ya?ml|\.circleci\/config\.yml|\.gitlab-ci\.yml|azure-pipelines\.ya?ml|Jenkinsfile)$/],
  auth: ["authentication, authorization, secret, and credential handling", /(?:^|\/)(?:auth(?:entication|orization)?|credentials?|secrets?)\.(?:py|rb|go|rs|ex|[cm]?[jt]s)$/i],
  setup: ["install, setup, and bootstrap scripts", /(?:^|\/)(?:install|setup|bootstrap)\.(?:sh|bash|ps1|cmd|py|[cm]?[jt]s)$/i],
  permissions: ["agent permission, tool allowlist, and hook configuration", /(?:^|\/)(?:\.claude\/settings(?:\.local)?\.json|\.codex\/config\.toml|\.githooks\/[^/]+)$/],
  instructions: ["agent instruction files", /(?:^|\/)skills\/|(?:^|\/)SKILL\.md$|^\.agents\/workflows\//],
};
const ids = Object.keys(categories);
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function git(args, options = {}) {
  const result = spawnSync("git", args, {
    timeout: 15000, maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1" },
    ...options,
  });
  check(!result.error && (result.status === 0 || (args[0] === "check-ignore" && result.status === 1)),
    `git ${args[0]} failed`);
  return decoder.decode(result.stdout);
}

function commit(sha) {
  check(typeof sha === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(sha) &&
    git(["rev-parse", "--verify", `${sha}^{commit}`]).trim() === sha, "expected a full commit ID");
  return sha;
}

function paths(from, to) {
  const fields = git(["diff", "--raw", "-z", "--no-abbrev", "--no-renames", "--no-relative",
    "--no-ext-diff", "--no-textconv", "--ignore-submodules=none", from, to, "--"]).split("\0");
  const files = new Map();
  for (let i = 0; i < fields.length - 1; i += 2) {
    const [, before, after, oldId, newId] = /^:(\d{6}) (\d{6}) ([0-9a-f]+) ([0-9a-f]+) [ADMT]$/.exec(fields[i]) ?? [];
    const name = fields[i + 1];
    check(before && name && !files.has(name), "invalid Git diff record");
    const versions = [];
    if (before !== "000000") versions.push({ path: name, mode: before, blob: oldId });
    if (after !== "000000") versions.push({ path: name, mode: after, blob: newId });
    files.set(name, versions);
  }
  return files;
}

function validPattern(pattern) {
  if (!pattern || !pattern.trim() || /^[!#]|[\0\r\n]|(?:^|\/)\.{1,2}(?:\/|$)|\/\/|^\/$/.test(pattern)) return false;
  // An unterminated escape or character class would silently match nothing.
  return !/\\|\[/.test(pattern.replace(/\\.|\[(?:[!^])?\]?(?:\\.|[^\]\\])+\]/g, ""));
}

function advance(column, whitespace) {
  for (const char of whitespace) column += char === "\t" ? 4 - column % 4 : 1;
  return column;
}

// Interpret indentation relative to the parent item's content, not the
// document margin. Keep blank lines in place for ignored-entry diagnostics.
function markdown(lines, file) {
  const columns = [0];
  let fence;
  const output = lines.map((line, index) => {
    const leading = /^[ \t]*/.exec(line)[0];
    let column = advance(0, leading);
    let body = line.slice(leading.length);
    if (!body) return "";
    if (fence) {
      const indent = column - columns.at(-1);
      check(indent >= 0, `${file}:${index + 1}: list ended before code fence closed`);
      if (indent < 4 && body.startsWith(fence) && /^(`+|~+)[ \t]*$/.test(body)) fence = undefined;
      return "";
    }
    while (column < columns.at(-1)) columns.pop();
    if (column - columns.at(-1) >= 4) return "";
    // A fence or a nested item can start on the marker line itself.
    let entry = line;
    while (true) {
      // A thematic break such as "- - -" opens no list at this depth.
      if (/^([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(body)) return "";
      const item = /^([-*+]|\d{1,9}[.)])([ \t]+|$)/.exec(body);
      if (!item) break;
      if (body.length < line.length - leading.length) entry = body;
      const start = column + item[1].length;
      column = advance(start, item[2] || " ");
      const code = column - start > 4;
      columns.push(code ? start + 1 : column);
      if (code) return "";
      body = body.slice(item[0].length);
    }
    const marker = /^(`{3,}|~{3,})(.*)$/.exec(body);
    if (marker && (marker[1][0] === "~" || !marker[2].includes("`"))) {
      fence = marker[1];
      return "";
    }
    return entry;
  });
  check(!fence, `${file}: unclosed code fence`);
  return output;
}

function agentEntries(lines, rules) {
  let active = false;
  for (const [index, text] of lines.entries()) {
    if (/^ {0,3}#{1,2}(?:\s|$)/.test(text)) active = /^ {0,3}##\s+Delivery sensitive paths\s*$/.test(text);
    if (!active || !/^\s*[-*+]\s/.test(text)) continue;
    const entry = /^\s*[-*+]\s+(add|exclude)\s+(?:`([^`]+)`|([^\s`]+))(?:\s+from\s+(.+?))?\s*$/.exec(text);
    const [, action, quoted, bare, label] = entry ?? [];
    const pattern = quoted ?? bare;
    const id = ids.find((key) => categories[key][0].toLowerCase() === label?.toLowerCase());
    if (validPattern(pattern) && (action === "add" ? !label : id)) {
      (id ? rules.exclude[id] : rules.add).push(pattern);
    } else {
      rules.ignoredEntries.push({ line: index + 1, text });
    }
  }
}

function policy(base) {
  const rules = { add: [], exclude: Object.fromEntries(ids.map((id) => [id, []])), sources: [], ignoredEntries: [] };
  for (const row of git(["ls-tree", "-rz", "--full-tree", base]).split("\0")) {
    const file = row.slice(row.indexOf("\t") + 1);
    if (file !== "AGENTS.md" && !/(?:^|\/)(?:SECURITY\.md|CODEOWNERS)$/.test(file)) continue;
    const [mode, type, oid] = row.slice(0, row.indexOf("\t")).split(" ");
    check(type === "blob" && mode.startsWith("100"), "policy must be a regular file");
    const raw = git(["cat-file", "blob", oid]).replace(/^\uFEFF/, "").split(/\r?\n/);
    const lines = file.endsWith("CODEOWNERS") ? raw : markdown(raw, file);
    if (file === "AGENTS.md") {
      agentEntries(lines, rules);
      continue;
    }
    let freeText = false;
    let sensitive = false;
    for (const line of lines.map((s) => s.trim())) {
      if (!line) continue;
      if (file.endsWith("CODEOWNERS")) {
        if (line.startsWith("#")) continue;
        const [pattern] = line.split(/\s+/);
        if (/^\/?(?:\*|\*\*|\*\*\/\*)$/.test(pattern)) continue;
        if (validPattern(pattern) && !pattern.includes("[")) rules.add.push(pattern);
        else freeText = true;
      } else if (/^#{1,2}(?:\s|$)/.test(line)) {
        sensitive = /^## Sensitive paths$/i.test(line);
        if (!sensitive) freeText = true;
      } else {
        const pattern = sensitive && /^[-*+]\s+`([^`]+)`$/.exec(line)?.[1];
        if (validPattern(pattern)) rules.add.push(pattern);
        else freeText = true;
      }
    }
    if (freeText) rules.sources.push(file);
  }
  return rules;
}

// Use Git's own gitignore grammar separately for each default. Only the
// supplied paths and patterns enter this empty repository, so the checkout's
// ignore files, attributes and index cannot change the answer.
function globs(rules, names) {
  const cwd = mkdtempSync(path.join(tmpdir(), "delivery-paths-"));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = path.join(cwd, "empty");
  try {
    git(["init", "--quiet", "--template="], { cwd, env });
    // Git also reads XDG_CONFIG_HOME/git/ignore without a global config.
    git(["config", "--local", "core.excludesFile", path.join(cwd, "empty")], { cwd, env });
    // git init can infer case folding from the local filesystem.
    git(["config", "--local", "core.ignoreCase", "false"], { cwd, env });
    const input = names.map((name) => "./" + name + "\0").join("");
    function matches(patterns) {
      if (!patterns.length || !names.length) return new Set();
      writeFileSync(path.join(cwd, ".gitignore"), patterns.join("\n") + "\n");
      const output = git(["check-ignore", "--no-index", "-z", "--stdin"], { cwd, env, input });
      return new Set(output.split("\0").filter(Boolean).map((name) => name.slice(2)));
    }
    return { added: matches(rules.add), excluded: Object.fromEntries(ids.map((id) => [id, matches(rules.exclude[id])])) };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

function readJson(file) {
  try {
    const text = decoder.decode(readFileSync(file));
    const value = JSON.parse(text);
    // JSON.parse silently discards earlier answers with the same member name.
    // Count keys in valid JSON before and after parsing, skipping string values.
    const keys = (json) => [...json.matchAll(/"(?:[^"\\]|\\.)*"\s*(:)?/g)].filter((token) => token[1]).length;
    check(keys(text) === keys(JSON.stringify(value)), "repeated member");
    return value;
  } catch {
    throw new Error("cannot read JSON input");
  }
}

function fields(value, keys) {
  check(value && typeof value === "object" && !Array.isArray(value) &&
    isDeepStrictEqual(Object.keys(value).sort(), keys.sort()), "invalid classification fields");
}

function classifications(input, scope) {
  const answers = new Map();
  const key = ({ path, mode, blob, source }) => JSON.stringify([path, mode, blob, source]);
  if (input !== undefined) {
    fields(input, ["scope", "answers"]);
    check(isDeepStrictEqual(scope, input.scope) && Array.isArray(input.answers), "wrong classification scope");
    for (const answer of input.answers) {
      const defaults = answer?.source === "defaults";
      fields(answer, ["path", "mode", "blob", "source", "reason", defaults ? "defaults" : "matched"]);
      check(typeof answer.reason === "string" && answer.reason.trim(), "classification needs a reason");
      if (defaults) {
        check(Array.isArray(answer.defaults) && answer.defaults.every((id) => ids.includes(id)) &&
          new Set(answer.defaults).size === answer.defaults.length, "invalid defaults");
      } else check(typeof answer.matched === "boolean", "invalid policy classification");
      check(!answers.has(key(answer)), "duplicate classification");
      answers.set(key(answer), answer);
    }
  }
  const requested = new Map();
  return {
    get(fact) {
      requested.set(key(fact), fact);
      return answers.get(key(fact));
    },
    missing() {
      for (const id of answers.keys()) check(requested.has(id), "stale or unexpected classification");
      return [...requested].filter(([id]) => !answers.has(id)).map(([, fact]) => fact);
    },
  };
}

function evaluate(files, { added, excluded }, sources, facts) {
  const matchedPaths = [];
  let pending = false;
  for (const [name, versions] of files) {
    const applies = (id) => !excluded[id].has(name);
    let matched = protectedName.test(name) || added.has(name) ||
      ids.some((id) => applies(id) && categories[id][1].test(name));
    if (!matched) {
      for (const version of versions) {
        if (ids.some(applies)) {
          const answer = facts.get({ ...version, source: "defaults" });
          if (!answer) pending = true;
          else if (answer.defaults.some(applies)) matched = true;
        }
        for (const source of sources) {
          const answer = facts.get({ ...version, source });
          if (!answer) pending = true;
          else if (answer.matched) matched = true;
        }
      }
    }
    if (matched) matchedPaths.push(name);
  }
  return { outcome: pending ? "unknown" : matchedPaths.length ? "matched" : "none", matchedPaths };
}

function update(entry, field, outcome) {
  check(entry[field] === "unknown" || entry[field] === outcome, `reconcile conflicting ${field} before proceeding`);
  entry[field] = outcome;
}

function main(args) {
  const [baseFlag, baseId, stateFlag, file, evidenceFlag, evidenceFile] = args;
  check(baseFlag === "--base" && stateFlag === "--state" &&
    (args.length === 4 || (args.length === 6 && evidenceFlag === "--classifications")),
    "usage: match-sensitive-paths.mjs --base <sha> --state <file> [--classifications <file>]");
  const state = readJson(file);
  const { head, rounds, next, current } = readState(state, { matching: true });
  check(head, "a committed head is required");
  const focused = (next ?? current)?.kind === "focused";
  const previous = focused ? commit(rounds.at(current ? -2 : -1).head) : null;
  const scope = { base: commit(baseId), head: commit(head), previous };
  const facts = classifications(evidenceFile === undefined ? undefined : readJson(evidenceFile), scope);
  const rules = policy(scope.base);
  const task = paths(scope.base, head);
  const delta = previous && paths(previous, head);
  const names = new Set([...task.keys(), ...(delta ? delta.keys() : [])]);
  const matching = globs(rules, [...names]);
  const result = { scope, ignoredEntries: rules.ignoredEntries, task: evaluate(task, matching, rules.sources, facts) };
  if (delta) result.delta = evaluate(delta, matching, rules.sources, facts);
  result.unknown = facts.missing();
  if (!result.unknown.length) {
    update(state.tiers.at(-1), "taskDiffSensitive", result.task.outcome);
    if (focused) update(state.next ?? state.current, "deltaSensitive", result.delta.outcome);
    resolve(state); // Reject inconsistent Low checks, round history and focused inputs before handing off.
    result.state = state;
  }
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  return result.state ? 0 : 3;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`match-sensitive-paths: ${error.message}\n`);
  process.exitCode = 2;
}
