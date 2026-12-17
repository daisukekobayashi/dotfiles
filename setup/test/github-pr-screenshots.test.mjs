import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { repoRoot } from "./skills-helpers.mjs";

const skills = path.join(repoRoot, "skills/local");
const script = path.join(skills, "github-pr-create/scripts/create-with-screenshots.mjs");
const posix = { skip: process.platform === "win32" && "private delivery records require a POSIX host" };
const hash = data => createHash("sha256").update(data).digest("hex");
const template = "## Verification\nChecked\n\n- [ ] Keep this\nSecurity review: keep";
const head = "a".repeat(40);

// Intercept only in the child. Capture the public request, including bytes
// actually read at --attach paths. No external executable or credentials.
const transport = String.raw`
const fs = require("node:fs");
const mode = process.env.MODE;
let pr;
require("node:child_process").spawnSync = (cmd, args, options) => {
  if (cmd !== "gh") throw Error();
  const reply = (value, status = 0) => ({ status, stdout: typeof value === "string" ? value : JSON.stringify(value),
    stderr: "private diagnostic" });
  if (args[0] === "api") {
    const route = args.at(-1);
    if (route === "repos/org/app") return reply({ permissions: { push: mode !== "permission" } });
    if (route === "repos/fork/app/git/ref/heads/feat/test")
      return reply({ ref: "refs/heads/feat/test", object: { sha: (mode === "stale" ? "b" : "a").repeat(40) } });
    if (route === "repos/org/app/pulls?state=open&head=fork%3Afeat%2Ftest")
      return reply(mode === "exists" ? [{}] : pr ? [pr] : []);
    throw Error();
  }
  if (args.includes("--help")) return reply(mode === "old" ? "old version" : "--attach file");
  fs.appendFileSync("writes", JSON.stringify(args) + "\n");
  const files = args.flatMap((arg, i) => arg === "--attach" ? [args[i+1].split("#")] : []);
  const images = files.map(([file,role]) => [role, fs.readFileSync(file,"utf8")]);
  fs.writeFileSync("request", JSON.stringify({ draft: options.input, images }));
  if (mode === "timeout") return reply("", null);
  const refs = files.map(([,role],i) => "![" + role + "](https://github.com/user-attachments/assets/" +
    (mode === "duplicate" ? 1 : i+1) + ")");
  if (mode === "partial") refs.pop();
  if (mode === "foreign") refs[0] = "![Before 1](https://example.invalid/file)";
  pr = { state: "open", number: 123, base: { repo: { full_name: "org/app" }, ref: "main" },
    head: { repo: { full_name: "fork/app" }, ref: "feat/test", sha: (mode === "moved" ? "b" : "a").repeat(40) },
    body: [mode === "edited" ? "unrelated" : options.input, ...refs].join("\n\n") };
  return reply("https://github.com/org/app/pull/123\n", mode === "partial" ? 1 : 0);
};
require("node:module").syncBuiltinESMExports();
`;

function fixture(t) {
  const cwd = realpathSync(mkdtempSync(path.join(tmpdir(), "pr-images-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const file = name => path.join(cwd, name);
  const read = name => readFileSync(file(name), "utf8");
  writeFileSync(file("transport.cjs"), transport);
  writeFileSync(file("body"), template);
  writeFileSync(file("writes"), "");
  const images = ["Before 1", "After 1"].map((role, i) => {
    const path = file("private-" + i + ".png");
    writeFileSync(path, "image" + i);
    return { path, role, sha256: hash("image" + i), approved: true };
  });
  const selection = { host: "github.com", baseRepo: "org/app", headRepo: "fork/app", baseRef: "main",
    headRef: "feat/test", head, images };
  function run(mode = "", pin = hash(JSON.stringify(selection))) {
    writeFileSync(file("selection.json"), JSON.stringify(selection));
    const result = spawnSync(process.execPath, ["--require", file("transport.cjs"), script, "--",
      file("selection.json"), pin, "Title", file("body")], { cwd, env: { MODE: mode }, encoding: "utf8", timeout: 5000 });
    assert.ifError(result.error);
    assert.doesNotMatch(result.stdout + result.stderr, /private|pr-images-/);
    return result;
  }
  return { run, read, selection };
}

test("one verified creation preserves the template and attaches exact approved copies in order", posix, t => {
  const { run, read } = fixture(t);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const args = JSON.parse(read("writes"));
  assert.deepEqual(args.slice(0, 12), ["pr", "create", "--repo", "github.com/org/app", "--base", "main",
    "--head", "fork:feat/test", "--title", "Title", "--body-file", "-"]);
  assert.doesNotMatch(read("writes"), /private-/);
  assert.deepEqual(JSON.parse(read("request")), {
    draft: template + "\n\nScreenshots in order (if uploaded): Before 1 → After 1",
    images: [["Before 1", "image0"], ["After 1", "image1"]],
  });
  assert.deepEqual(JSON.parse(result.stdout).published, [{ role: "Before 1", id: "1" }, { role: "After 1", id: "2" }]);
  assert.equal(run().status, 1);
  assert.equal(read("writes").trim().split("\n").length, 1);
});

test("no upload for denial, changed selection, stale input, existing PR, or unavailable CLI and permissions", posix, t => {
  const { run, read, selection } = fixture(t);
  const image = selection.images[0];
  image.approved = false;
  assert.equal(run().status, 1);
  image.approved = true;
  assert.equal(run("", "wrong").status, 1);
  for (const mode of ["exists", "stale"]) assert.equal(run(mode).status, 1);
  for (const mode of ["old", "permission"]) assert.equal(run(mode).status, 2);
  writeFileSync(image.path, "changed");
  assert.match(run().stdout, /stale Before 1/);
  writeFileSync(image.path, Buffer.alloc(10 * 1024 * 1024 + 1));
  assert.match(run().stdout, /size/);
  assert.equal(read("writes"), "");
});

for (const mode of ["partial", "timeout", "foreign", "duplicate", "edited", "moved"]) {
  test(mode + " requires reconciliation and cannot replay even if the next CLI lacks --attach", posix, t => {
    const { run, read } = fixture(t);
    const result = run(mode);
    assert.equal(result.status, 1);
    if (mode === "partial") assert.deepEqual(JSON.parse(result.stdout), {
      status: "reconcile", head, url: "https://github.com/org/app/pull/123",
      published: [{ role: "Before 1", id: "1" }], missing: ["After 1"],
    });
    assert.equal(run("old").status, 1);
    assert.equal(run().status, 1);
    assert.equal(read("writes").trim().split("\n").length, 1);
  });
}

test("only the delivery handoff reaches the helper, with existing PRs kept separate", () => {
  const skill = name => readFileSync(path.join(skills, name, "SKILL.md"), "utf8").replace(/\s+/g, " ");
  assert.match(skill("github-issue-delivery"), /explicit approval per image.*atomic edit safeguards/);
  assert.match(skill("github-pr-publish"), /forward its .*screenshot selection.*Standalone publication never/);
  assert.match(skill("github-pr-create"), /including standalone use, never attach files.*create-with-screenshots\.mjs/);
});
