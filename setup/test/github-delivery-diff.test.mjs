import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { repoRoot } from "./skills-helpers.mjs";

const skill = path.join(repoRoot, "skills/local/github-common");
const script = path.join(skill, "scripts/compare-pr-diff.mjs");

// Preload only in the child. Exercise the CLI and real Git on all platforms
// without a live PR, an installed gh, or a test mode in the helper.
const transport = `
const child = require("node:child_process");
const fs = require("node:fs");
const replies = JSON.parse(fs.readFileSync("../replies.json"));
const spawn = child.spawnSync;
child.spawnSync = (cmd, args, options) => {
  fs.appendFileSync("../calls", JSON.stringify([cmd, ...args]) + "\\n");
  if (cmd === "git") return spawn(cmd, args, options);
  if (cmd !== "gh") throw new Error("unexpected command");
  const next = replies.shift();
  if (next === null) return { status: 1, stdout: Buffer.alloc(0), stderr: Buffer.from("private diagnostic") };
  return { status: 0, stdout: Buffer.from(next, "base64") };
};
require("node:module").syncBuiltinESMExports();
`;

function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), "delivery-diff-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = path.join(root, "nested");
  mkdirSync(cwd);
  const stub = path.join(root, "transport.cjs");
  writeFileSync(stub, transport);
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: devNull };
  const git = (args, input) => execFileSync("git", args, { cwd: root, env, input, timeout: 5000 });
  git(["init", "-q", "--template=", "--object-format=sha1"]);
  const object = (args, input) => git(args, input).toString().trim();
  const blob = (data) => object(["hash-object", "-w", "--stdin"], data);
  const tree = (entries) => object(["mktree", "-z"], entries);
  const commit = (oid, ...parents) => object(["-c", "user.name=Fixture", "-c", "user.email=test@example.invalid",
    "commit-tree", oid, "-m", "Fixture", ...parents.flatMap((p) => ["-p", p])]);
  const old = blob("old\n");
  const moved = blob("rename\n");
  const base = commit(tree(`100644 blob ${old}\toutside.txt\0` + `100644 blob ${moved}\tbefore.txt\0`));
  const nested = tree(`100644 blob ${moved}\ta\tb\nc.txt\0`);
  const revision = (data) => commit(tree(`040000 tree ${nested}\tnested\0` +
    `100644 blob ${blob(data)}\toutside.txt\0`), base);
  const head = revision("new\n");
  const diff = git(["diff", "--find-renames", base, head]);
  const pr = {
    number: 12, id: 321,
    base: { repo: { full_name: "org/repo", id: 10 }, ref: "main", sha: "a".repeat(40) },
    head: { repo: { full_name: "fork/repo", id: 11 }, ref: "feat/topic", sha: head },
    changed_files: 2, additions: 1, deletions: 1,
  };
  const args = ["--", "example.com", "org/repo", "12", "main", "fork/repo", "feat/topic", base, head];
  function run({ before = pr, after = before, pull = diff, reviewed = pull, input = args } = {}) {
    const replies = [before, pull, reviewed, after].map((part) =>
      part === null ? null : (Buffer.isBuffer(part) ? part : Buffer.from(JSON.stringify(part))).toString("base64"));
    writeFileSync(path.join(root, "replies.json"), JSON.stringify(replies));
    const log = path.join(root, "calls");
    writeFileSync(log, "");
    const result = spawnSync(process.execPath, ["--require", stub, script, ...input],
      { cwd, env, encoding: "utf8", timeout: 10_000 });
    assert.ifError(result.error);
    const calls = readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
    return { ...result, calls };
  }
  function reject(input, reason) {
    const result = run(input);
    assert.equal(result.status, 1, result.stdout);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, reason);
    assert.doesNotMatch(result.stderr, /private diagnostic/);
    return result.calls;
  }
  return { root, run, reject, pr, args, base, head, diff, revision, git, tree, commit, blob };
}

test("CLI reads only the numbered PR and pinned comparison, including from a subdirectory after a base advance", (t) => {
  const { run, base, head, pr, diff } = fixture(t);
  const { status, stderr, stdout, calls } = run();
  assert.equal(status, 0, stderr);
  assert.deepEqual(JSON.parse(stdout), {
    host: "example.com", baseRepo: "org/repo", number: 12, baseRef: "main", headRepo: "fork/repo",
    headRef: "feat/topic", mergeBase: base, head, id: pr.id, baseRepoId: 10, headRepoId: 11,
    baseTip: pr.base.sha, changed_files: 2, additions: 1, deletions: 1,
    sha256: createHash("sha256").update(diff).digest("hex"),
    compareSha256: createHash("sha256").update(diff).digest("hex"),
  });
  const get = (resource, type) => ["gh", "api", "--hostname", "example.com", "--method", "GET",
    "-H", "Accept: application/vnd.github" + type, "repos/org/repo/" + resource];
  const metadata = get("pulls/12", "+json");
  assert.deepEqual(calls.filter(([cmd]) => cmd === "gh"),
    [metadata, get("pulls/12", ".diff"), get(`compare/${base}...${head}`, ".diff"), metadata]);
  assert.deepEqual(calls.filter(([cmd]) => cmd === "git").map(([, verb]) => verb),
    ["rev-parse", "merge-base", "diff", "apply", "apply"]);
  for (const call of calls.filter(([, verb]) => verb === "apply")) {
    assert.deepEqual(call, ["git", "apply", "--numstat", "-z"]);
  }
});

test("base and head owners can hold an underscore after the first character", (t) => {
  const { run, args, pr } = fixture(t);
  const [baseRepo, headRepo] = ["octo_example/repo", "mona_acme/repo"];
  const input = args.with(2, baseRepo).with(5, headRepo);
  const before = { ...pr, base: { ...pr.base, repo: { full_name: baseRepo, id: 10 } },
    head: { ...pr.head, repo: { full_name: headRepo, id: 11 } } };
  const { status, stderr, stdout } = run({ before, input });
  assert.equal(status, 0, stderr);
  const evidence = JSON.parse(stdout);
  assert.deepEqual([evidence.baseRepo, evidence.headRepo], [baseRepo, headRepo]);
});

test("PR and compare can abbreviate verified header IDs differently, never hunk text", (t) => {
  const { run, reject, git, pr, args, tree, commit, blob } = fixture(t);
  const example = `index ${"a".repeat(40)}..${"b".repeat(40)} 100644`;
  const files = (version) => tree(Array.from({ length: 7 }, (_, i) => {
    const oid = blob(`${version} ${i}\n${example}\n`);
    return `100644 blob ${oid}\tfile${i}\0`;
  }).join(""));
  const base = commit(files("old"));
  const head = commit(files("new"), base);
  const before = { ...pr, changed_files: 7, additions: 7, deletions: 7, head: { ...pr.head, sha: head } };
  const pull = git(["diff", "--abbrev=8", base, head]);
  const reviewed = git(["diff", "--abbrev=7", base, head]);
  assert.notDeepEqual(pull, reviewed);
  const target = { before, input: [...args.slice(0, -2), base, head], pull, reviewed };
  const result = run(target);
  assert.equal(result.status, 0, result.stderr);
  const evidence = JSON.parse(result.stdout);
  assert.equal(evidence.sha256, createHash("sha256").update(pull).digest("hex"));
  assert.equal(evidence.compareSha256, createHash("sha256").update(reviewed).digest("hex"));

  for (const [name, bytes] of [["pull", pull], ["reviewed", reviewed]]) {
    const change = (pattern, replacement) => {
      const altered = Buffer.from(bytes.toString().replace(pattern, replacement));
      assert.notDeepEqual(altered, bytes);
      reject({ ...target, [name]: altered }, /local patch/);
    };
    change(example, "index aaaaaaa..bbbbbbb 100644");
    change(/^index [^\n]+\n/m, "");
    change(/^index [a-f0-9]+/m, "index ");
    change(/^index [a-f0-9]/m, (prefix) => prefix === "index 0" ? "index 1" : "index 0");
    change(/ 100644\n---/, " 100755\n---");
  }
});

// Real Git writes the text after the second @@ as GitHub does (diff=python)
// and as this repository does. The repository's own attributes outrank the
// developer's.
function hunkHeaders(t) {
  const { root, run, reject, git, pr, args, tree, commit, blob } = fixture(t);
  const steps = Array.from({ length: 12 }, (_, i) => "        step_" + i + "()");
  const files = (version) => tree([
    ["cr.txt", 100644, ["head\rline", ...steps, version, ""].join("\n")],
    ["like.txt", 100644, `@@ -1 +1 @@ ${version}\nx\r@@ -1 +1 @@ ${version}\n`],
    ["noeol.txt", version === "old" ? 100644 : 100755, version],
    ["suite.py", 100644, ["class Suite:", "    def stage(self):", ...steps, "        " + version + "()", ""].join("\n")],
  ].map(([name, mode, text]) => `${mode} blob ${blob(text)}\t${name}\0`).join(""));
  const base = commit(files("old"));
  const head = commit(files("new"), base);
  const info = path.join(root, ".git/info");
  mkdirSync(info, { recursive: true });
  const diff = (attribute) => {
    writeFileSync(path.join(info, "attributes"), `*.py ${attribute}\n`);
    return git(["diff", base, head]).toString();
  };
  const github = diff("diff=python");
  const local = diff("!diff");
  const target = { before: { ...pr, changed_files: 4, additions: 5, deletions: 5, head: { ...pr.head, sha: head } },
    input: [...args.slice(0, -2), base, head] };
  const edit = (text, from, to) => {
    assert.equal(text.split(from).length, 2, from);
    return text.replace(from, () => to);
  };
  return { run, reject, github, local, target, edit };
}

test("the text after a hunk header's second @@ can differ or be missing in either response", (t) => {
  const { run, github, local, target, edit } = hunkHeaders(t);
  assert.equal(edit(github, "@@ def stage(self):\n", "@@ class Suite:\n"), local);
  for (const other of [
    github,
    edit(local, "@@ class Suite:\n", "@@\n"),
    edit(local, "@@ head\rline\n", "@@ head\rother\n"),
    edit(local, "@@ -1 +1 @@\n", "@@ -1 +1 @@ text\n"),
  ]) {
    for (const [pull, reviewed] of [[other, local], [local, other]].map((pair) => pair.map((text) => Buffer.from(text)))) {
      const { status, stderr, stdout } = run({ ...target, pull, reviewed });
      assert.equal(status, 0, stderr);
      const { sha256, compareSha256 } = JSON.parse(stdout);
      assert.deepEqual([sha256, compareSha256],
        [pull, reviewed].map((bytes) => createHash("sha256").update(bytes).digest("hex")));
    }
  }
});

test("everything but the text after a hunk header's second @@ must match", async (t) => {
  const { reject, local, target, edit } = hunkHeaders(t);
  for (const [name, from, to] of [
    ["both line starts", "@@ -12,4 +12,4 @@ class", "@@ -13,4 +13,4 @@ class"],
    ["new line start", "@@ -12,4 +12,4 @@ class", "@@ -12,4 +13,4 @@ class"],
    ["written count of 1", "\n@@ -1 +1 @@\n", "\n@@ -1,1 +1,1 @@\n"],
    ["no space after @@", "@@ class Suite:", "@@class Suite:"],
    ["changed line", "\n+        new()", "\n+        bad()"],
    ["context line", "step_11()\n-        old()", "step_1x()\n-        old()"],
    ["file header", "\n+++ b/suite.py", "\n+++ b/other.py"],
    ["mode", "\nnew mode 100755", "\nnew mode 100644"],
    ["no-newline marker", "\n-old\n\\ No newline at end of file", "\n-old"],
    ["content like a hunk header", "\n+@@ -1 +1 @@ new", "\n+@@ -1 +1 @@ bad"],
    ["content after a lone CR", "\n+x\r@@ -1 +1 @@ new", "\n+x\r@@ -1 +1 @@ bad"],
  ]) {
    await t.test(name, () => {
      const [good, bad] = [local, edit(local, from, to)].map((text) => Buffer.from(text));
      reject({ ...target, pull: bad, reviewed: good }, /local patch/);
      reject({ ...target, pull: good, reviewed: bad }, /local patch/);
    });
  }
});

test("the expected target and the second read constrain the same PR", (t) => {
  const { reject, pr, base } = fixture(t);
  for (const change of [
    { number: 13 }, { base: { ...pr.base, ref: "release" } }, { head: { ...pr.head, ref: "feat/other" } },
    { base: { ...pr.base, repo: pr.head.repo } }, { head: { ...pr.head, repo: pr.base.repo } },
    { head: { ...pr.head, sha: base } }, { head: { ...pr.head, repo: null } },
  ]) {
    reject({ before: { ...pr, ...change } }, /unexpected PR/);
    reject({ after: { ...pr, ...change } }, /unexpected PR/);
  }
  for (const change of [{ id: 77 }, { base: { ...pr.base, sha: base } },
    { head: { ...pr.head, repo: { ...pr.head.repo, id: 99 } } },
    { changed_files: 3 }, { additions: 3 }, { deletions: 3 }]) {
    reject({ after: { ...pr, ...change } }, /changed during/);
  }
});

test("equal counts or matching remote bytes alone cannot prove completeness", (t) => {
  const { reject, pr, diff, git, base, revision, args } = fixture(t);
  const other = git(["diff", base, revision("alt\n")]);
  reject({ reviewed: other }, /local patch/);
  const raw = Buffer.from(diff);
  raw[raw.indexOf("+new") + 1] = 0xff;
  const changed = Buffer.from(raw);
  changed[raw.indexOf(0xff)] = 0xfe;
  assert.equal(raw.toString(), changed.toString());
  reject({ pull: raw, reviewed: changed }, /local patch/);
  for (const field of ["changed_files", "additions", "deletions"]) {
    reject({ before: { ...pr, [field]: 3 } }, /totals differ/);
  }
  const partial = diff.subarray(diff.lastIndexOf("diff --git "));
  reject({ pull: partial }, /totals differ/);
  reject({ reviewed: partial }, /totals differ/);
  reject({ pull: partial, before: { ...pr, changed_files: 1 } }, /totals differ/);
  reject({ pull: diff.subarray(0, -1) }, /incomplete diff|git apply failed/);
  const binary = revision("x\0y");
  const bytes = git(["diff", base, binary]);
  const binaryPR = { ...pr, additions: 0, deletions: 0, head: { ...pr.head, sha: binary } };
  reject({ pull: bytes, before: binaryPR, input: [...args.slice(0, -1), binary] }, /binary/);
  // Local numstat alone must rule out binary even with text from both endpoints.
  reject({ before: { ...pr, head: binaryPR.head }, input: [...args.slice(0, -1), binary] }, /binary/);
  // A binary placeholder can be omitted by numstat as trailing text.
  reject({ pull: Buffer.concat([diff, Buffer.from("Binary files a/x and b/x differ\n")]) }, /binary/);
});

for (const kind of ["mode", "symlink"]) {
  test(`equal numstat cannot hide a missing ${kind} metadata line`, (t) => {
    const { git, run, reject, pr, args, tree, commit, blob } = fixture(t);
    const oid = blob("target");
    const base = commit(tree(kind === "mode" ? `100644 blob ${oid}\tfile\0` : ""));
    const mode = kind === "mode" ? "100755" : "120000";
    const head = commit(tree(`${mode} blob ${oid}\tfile\0`), base);
    const before = { ...pr, changed_files: 1, additions: kind === "mode" ? 0 : 1, deletions: 0,
      head: { ...pr.head, sha: head } };
    const target = { before, input: [...args.slice(0, -2), base, head] };
    const full = git(["diff", "--full-index", base, head]);
    const truncated = full.subarray(0, full.lastIndexOf("\n", -2) + 1);
    const stats = (patch) => git(["apply", "--numstat", "-z"], patch);
    assert.deepEqual(stats(truncated), stats(full));
    const result = run({ ...target, pull: full });
    assert.equal(result.status, 0, result.stderr);
    reject({ ...target, pull: truncated }, /local patch/);
    reject({ ...target, pull: truncated, reviewed: full }, /local patch/);
    reject({ ...target, pull: full, reviewed: truncated }, /local patch/);
    if (kind === "symlink") {
      const short = git(["diff", "--abbrev=12", base, head]);
      assert.notDeepEqual(full, short);
      assert.equal(run({ ...target, pull: short }).status, 0);
      assert.equal(run({ ...target, pull: short, reviewed: full }).status, 0);
      const wrong = Buffer.from(short.toString().replace(oid.slice(0, 12), "f".repeat(12)));
      reject({ ...target, pull: wrong }, /local patch/);
    }
  });
}

test("failed reads, invalid arguments and non-ancestors provide no evidence", (t) => {
  const { reject, args, revision, pr } = fixture(t);
  for (const name of ["before", "pull", "reviewed", "after"]) reject({ [name]: null }, /gh api failed/);
  reject({ before: Buffer.from("{") }, /invalid PR metadata/);
  reject({ before: { ...pr, additions: "1" } }, /invalid PR totals/);
  const unrelated = revision("unrelated\n");
  const calls = reject({ input: [...args.slice(0, -2), unrelated, args.at(-1)] }, /git merge-base failed/);
  assert.ok(!calls.some(([cmd]) => cmd === "gh"));
  const owners = ["_octo/repo", "-octo/repo", "octo.x/repo"].flatMap((repo) => [[2, repo], [5, repo]]);
  for (const [index, value] of [[1, "-invalid"], [2, "org/.."], [3, "12?x"], [7, "1234"], [8, "HEAD"], ...owners]) {
    const input = args.slice();
    input[index] = value;
    assert.deepEqual(reject({ input }, /invalid comparison target/), []);
  }
});

test("delivery uses the same read-only comparison across the decision and rechecks", () => {
  const text = readFileSync(path.join(skill, "references/task-delivery.md"), "utf8").replace(/\s+/g, " ");
  assert.match(text, /For every scope comparison .*after fixes, on resume and before merge, run .*scripts\/compare-pr-diff\.mjs/);
  assert.match(text, /except for the lengths of .* `index` lines and the text after the second `@@` of hunk headers\. .*Hunk line ranges, hunk lines, modes and end-of-file markers must match exactly\./);
  assert.match(text, /Missing evidence or a failed run leaves the comparison unconfirmed/);
  assert.match(text, /The coordinator decides whether to request review/);
});
