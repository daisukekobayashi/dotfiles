import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { repoRoot } from "./skills-helpers.mjs";

const skills = path.join(repoRoot, "skills/local");
const script = path.join(skills, "github-common/scripts/create-with-screenshots.mjs");
const posix = { skip: process.platform === "win32" && "private delivery records require a POSIX host" };
const hash = data => createHash("sha256").update(data).digest("hex");
const template = "## Verification\nChecked\n\n- [ ] Keep this\nSecurity review: keep";
const head = "a".repeat(40);

// Intercept only in the child. Capture the public request, including bytes
// actually read at --attach paths. No external executable or credentials.
const transport = String.raw`
const fs = require("node:fs");
const mode = process.env.MODE;
const { baseRepo, headRepo } = JSON.parse(fs.readFileSync("selection.json", "utf8"));
const [owner, repo] = baseRepo.split("/");
let pr;
require("node:child_process").spawnSync = (cmd, args, options) => {
  if (cmd !== "gh") throw Error();
  const reply = (value, status = 0) => ({ status, stdout: typeof value === "string" ? value : JSON.stringify(value),
    stderr: "private diagnostic" });
  if (args[0] === "api") {
    if (args.includes("graphql")) {
      const query = args.find(arg => arg.startsWith("query="));
      if (!["body", "viewerDidAuthor", "lastEditedAt", "headRefOid"].every(field => query.includes(field))
        || !args.includes("owner=" + owner) || !args.includes("repo=" + repo)
        || !args.includes(mode === "wrong-url" ? "number=124" : "number=123")) throw Error();
      return reply({ data: { repository: { pullRequest: pr } },
        errors: mode === "graphql-error" ? [{ message: "private diagnostic" }] : undefined });
    }
    const route = args.at(-1);
    if (route === "repos/" + baseRepo) return reply({ permissions: { push: mode !== "permission" } });
    if (route === "repos/" + headRepo + "/git/ref/heads/feat/test")
      return reply({ ref: "refs/heads/feat/test", object: { sha: (mode === "stale" ? "b" : "a").repeat(40) } });
    if (route === "repos/" + baseRepo + "/pulls?state=open&head=" + headRepo.split("/")[0] + "%3Afeat%2Ftest")
      return reply(mode === "exists" ? [{}] : []);
    throw Error();
  }
  if (args.includes("--help")) return reply(mode === "old" ? "old version" : "--attach file");
  fs.appendFileSync("writes", JSON.stringify(args) + "\n");
  const files = args.flatMap((arg, i) => arg === "--attach" ? [args[i+1].split("#")] : []);
  const images = files.map(([file,role]) => [role, fs.readFileSync(file,"utf8")]);
  fs.writeFileSync("request", JSON.stringify({ draft: options.input, images }));
  if (mode === "timeout") return reply("", null);
  const base = "https://" + args[3].split("/")[0];
  const swapped = mode.startsWith("swapped");
  const refs = files.map(([, role], i) => "![" + role + "](" + base + "/user-attachments/assets/" +
    (mode === "duplicate" ? 1 : swapped ? 2 - i : i + 1) + ")");
  const partial = mode.endsWith("partial");
  if (partial) refs.pop();
  if (mode === "foreign") refs[0] = "![Before 1](https://example.invalid/file)";
  pr = { state: "OPEN", number: 123, url: base + "/" + baseRepo + "/pull/123", viewerDidAuthor: mode !== "other-author",
    baseRepository: { nameWithOwner: baseRepo }, baseRefName: "main",
    headRepository: { nameWithOwner: headRepo }, headRefName: "feat/test",
    headRefOid: (mode === "moved" ? "b" : "a").repeat(40),
    lastEditedAt: swapped ? "2026-01-01T00:00:00Z" : null,
    body: [mode === "edited" ? "unrelated" : options.input, ...refs].join("\n\n") };
  if (mode === "missing-edit") delete pr.lastEditedAt;
  return reply(mode === "wrong-url" ? base + "/" + baseRepo + "/pull/124" : pr.url + "\n", partial ? 1 : 0);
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
  return { run, read, selection, file };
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

test("enterprise server is unavailable before any attempt, tenant cloud is supported", posix, t => {
  const { run, read, selection, file } = fixture(t);
  selection.host = "github.example.invalid";
  assert.equal(run().status, 2);
  assert.equal(existsSync(file("selection.json.attempt")), false);
  assert.equal(read("writes"), "");
  selection.host = "tenant.ghe.com";
  assert.equal(run().status, 0);
  assert.equal(JSON.parse(read("writes"))[3], "tenant.ghe.com/org/app");
});

test("base and head owners can hold an underscore only after the first character", posix, t => {
  const { run, read, selection } = fixture(t);
  for (const key of ["baseRepo", "headRepo"]) {
    const valid = selection[key];
    for (const owner of ["_octo", "-octo", "octo.x"]) {
      selection[key] = owner + "/app";
      const result = run();
      assert.equal(result.status, 1);
      assert.match(result.stderr, /invalid destination/, key + " " + owner);
    }
    selection[key] = valid;
  }
  assert.equal(read("writes"), "");
  Object.assign(selection, { baseRepo: "octo_example/app", headRepo: "mona_acme/app" });
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const args = JSON.parse(read("writes"));
  assert.equal(args[3], "github.com/octo_example/app");
  assert.equal(args[7], "mona_acme:feat/test");
});

for (const mode of ["partial", "timeout", "foreign", "duplicate", "edited", "moved",
  "swapped", "swapped-partial", "missing-edit", "graphql-error", "other-author", "wrong-url"]) {
  test(mode + " requires reconciliation and cannot replay even if the next CLI lacks --attach", posix, t => {
    const { run, read } = fixture(t);
    const result = run(mode);
    assert.equal(result.status, 1);
    if (["swapped", "swapped-partial", "missing-edit", "graphql-error", "other-author", "wrong-url"].includes(mode))
      assert.match(result.stderr, /cannot confirm original PR body/);
    if (mode !== "partial") assert.equal(result.stdout, "", "no unverified role mappings");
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
  const delivery = readFileSync(path.join(skills, "github-common/references/task-delivery.md"), "utf8").replace(/\s+/g, " ");
  assert.match(delivery, /explicit approval per image.*atomic edit safeguards/);
  assert.match(delivery, /recovery.*lastEditedAt.*null.*Never repeat a create/);
  assert.match(readFileSync(path.join(skills, "github-common/references/pr-publish.md"), "utf8").replace(/\s+/g, " "), /forward its .*screenshot selection.*Standalone publication never/);
  assert.match(readFileSync(path.join(skills, "github-common/references/pr-create.md"), "utf8").replace(/\s+/g, " "), /including standalone use, never attach files.*create-with-screenshots\.mjs/);
});
