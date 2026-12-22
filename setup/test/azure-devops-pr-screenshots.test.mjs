import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { repoRoot } from "./skills-helpers.mjs";

const skill = path.join(repoRoot, "skills/local/azure-devops-common");
const script = path.join(skill, "scripts/pr-screenshots.mjs");
const posix = { skip: process.platform === "win32" && "delivery records require private POSIX directories" };
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const body = "## Verification\nPassed.\n\n- [ ] Leave this checklist intact.";
const head = "a".repeat(40);
const guid = n => "00000000-0000-0000-0000-00000000000" + n;

// Intercept the executable's Azure CLI and fetch calls in an isolated child.
// Provider state survives each new process, including simulated lost responses.
const transport = String.raw`
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { mode } = process.env;
const project = "00000000-0000-0000-0000-000000000001";
const repo = "00000000-0000-0000-0000-000000000002";
const actor = "00000000-0000-0000-0000-000000000003";
const host = "https://dev.azure.com/example";
const root = host + "/" + project + "/_apis/git/repositories/" + repo;
const pull = root + "/pullRequests/17";
const version = "?api-version=7.1";
const date = "Thu, 01 Jan 2026 00:00:00 GMT";
require("node:child_process").spawnSync = (cmd, args) => {
  assert.equal(cmd, "az");
  assert.deepEqual(args.slice(0, 2), ["account", "get-access-token"]);
  return { status: mode === "no-entra" ? 1 : 0, stdout: "private-simulation", stderr: "private error" };
};
require("node:module").syncBuiltinESMExports();
global.fetch = async (url, options) => {
  assert.equal(options.redirect, "error");
  assert.equal(options.headers.Authorization, "Bearer private-simulation");
  const state = JSON.parse(fs.readFileSync("provider"));
  const reply = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { date } });
  const entries = state.images.map(({bytes,...item}) => item);
  if (options.method !== "GET") {
    fs.appendFileSync("writes", options.method + " " + url + "\n");
    assert.equal(options.method, "POST");
    assert.equal(options.headers["Content-Type"], "application/octet-stream");
    assert.ok(url.startsWith(pull + "/attachments/") && url.endsWith(version));
    if (mode === "denied") return reply("private error", 403);
    const displayName = url.split("/").at(-1).split("?")[0];
    assert.match(displayName, /^verification-[a-f0-9]{64}\.png$/);
    const item = { displayName, id: entries.length + 1, author: { id: actor }, createdDate: "2026-01-01T00:00:01Z" };
    state.images.push({ ...item, bytes: options.body.toString("hex") });
    if (mode === "edit") state.body += "\nReviewer note";
    if (mode === "push") state.head = "c".repeat(40);
    fs.writeFileSync("provider", JSON.stringify(state));
    if (mode === "timeout") throw Error("private timeout");
    return reply(item, 201);
  }
  if (url === host + "/_apis/connectionData") return reply({ authenticatedUser: { id: actor },
    authorizedUser: { id: mode === "actor" ? project : actor } });
  if (url === pull + version) return reply({ pullRequestId: 17, repository: { id: repo, project: { id: project } },
    status: "active", description: state.body, targetRefName: mode === "target" ? "refs/heads/other" : "refs/heads/main",
    sourceRefName: "refs/heads/feat/test" });
  if (url === pull + "/workitems" + version) return reply({ value: [{id: mode === "links" ? "3" : "123"}] });
  if (url === root + "/refs" + version + "&filter=heads%2Ffeat%2Ftest")
    return reply({ value: [{name:"refs/heads/feat/test",objectId:state.head}] });
  if (url === pull + "/attachments" + version) return reply({ value: entries, count: entries.length });
  const found = state.images.find(i => url === pull + "/attachments/" + i.displayName + version);
  if (found) return new Response(Buffer.from(found.bytes, "hex"));
  throw Error("unexpected route");
};
`;

function fixture(t, original = body) {
  const cwd = realpathSync(mkdtempSync(path.join(tmpdir(), "ado-evidence-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const file = name => path.join(cwd, name);
  const put = (name, contents) => writeFileSync(file(name), contents);
  const read = name => readFileSync(file(name), "utf8");
  const state = () => JSON.parse(read("provider"));
  const save = value => put("provider", JSON.stringify(value));
  save({ body: original, head, images: [] });
  put("transport.cjs", transport);
  put("writes", "");
  const images = ["Before 1", "After 1"].map((role, i) => {
    const bytes = Buffer.from([137, 80, 78, 71, 0, i]);
    const name = "private-" + i + ".png";
    put(name, bytes);
    return { role, path: file(name), sha256: hash(bytes), revision: i ? head : "b".repeat(40),
      optional: true, approved: true };
  });
  const selection = { org: "example", project: guid(1), repo: guid(2), actor: guid(3), pr: 17, head,
    source: "refs/heads/feat/test", target: "refs/heads/main", workItems: ["123"], descriptionHash: hash(original), images };
  function run(action, mode = "", error, pin = hash(JSON.stringify(selection)), input = original) {
    put("selection", JSON.stringify(selection));
    const result = spawnSync(process.execPath, ["--require", file("transport.cjs"), script,
      "--", file("selection"), pin, ...action.split(" ")], { cwd, input, encoding: "utf8", timeout: 5000, env: { mode } });
    assert.ifError(result.error);
    assert.doesNotMatch(result.stderr + result.stdout, /private|ado-evidence-/);
    assert.equal(result.status, error ? 1 : 0, result.stderr);
    if (error) assert.match(result.stderr, error);
    else return JSON.parse(result.stdout);
  }
  return { selection, put, state, save, run, writes: () => read("writes").split("\n").filter(Boolean) };
}

test("publish approved bytes once and reject missing, changed, reordered or extra references", posix, t => {
  const { run, state, save, writes, put } = fixture(t);
  const first = run("upload 0");
  assert.equal(first.status, "uploaded");
  assert.equal(first.descriptionChanged, false);
  assert.equal(run("upload 1").status, "uploaded");
  assert.deepEqual(state().images.map(i => i.bytes), ["89504e470000", "89504e470001"]);
  const { markdown, status, descriptionChanged } = run("prepare");
  assert.equal(descriptionChanged, false);
  assert.equal(status, "pending manual append");
  const refs = state().images.map((i, index) => {
    const role = index ? "After 1" : "Before 1";
    return "**" + role + "**\n\n![" + role + "](https://dev.azure.com/example/" + guid(1)
      + "/_apis/git/repositories/" + guid(2) + "/pullRequests/17/attachments/" + i.displayName + "?api-version=7.1)";
  });
  assert.equal(markdown, "### Screenshots (" + head + ")\n\n" + refs.join("\n\n"));
  run("verify", "", /references/);
  save({ ...state(), body: body + "\n\n" + markdown });
  assert.equal(run("verify").status, "pending rendered confirmation");
  run("verify", "links", /links changed/);
  for (const changed of [
    markdown.replace("Before", "After"),
    markdown.replace(refs.join("\n\n"), refs.slice().reverse().join("\n\n")),
    markdown + "\n" + markdown,
    markdown + "\n" + refs[0].split("\n\n")[1],
    refs[1] + "\n\n" + markdown
  ]) {
    save({ ...state(), body: changed });
    run("verify", "", /references/);
  }
  put("private-0.png", "stale");
  run("verify", "", /stale screenshot/);
  assert.equal(writes().length, 2);
});

test("detect extra attachment references without decoding the required block", posix, async t => {
  const { run, state, save, writes } = fixture(t, "Progress 50% (%zz, %ff) &#123; &#xFF; &percnt; " + "b".repeat(64));
  run("upload 0");
  const { markdown } = run("prepare");
  const ref = markdown.split("\n\n").find(line => line.startsWith("!["));
  const encoded = ref.replace("verification-", "verification%2D");
  const [key] = ref.match(/[a-f0-9]{64}/);
  const code = key.charCodeAt(0);
  const hex = code.toString(16);
  const escaped = ref.replace("verification-", "verification\\-");
  const numeric = ref.replace(key, "&#" + code + ";" + key.slice(1));
  const mixed = ref.replace(key, "&percnt;" + hex + "\\%" + key.charCodeAt(1).toString(16) + key.slice(2));
  const original = state().body;
  save({ ...state(), body: markdown.replace(ref, encoded) });
  run("verify", "", /missing or changed/);
  save({ ...state(), body: original + "\n" + markdown });
  const verified = run("verify");
  assert.equal(verified.descriptionChanged, false);
  assert.equal(verified.bodyHash, hash(state().body));
  save({ ...state(), body: "Recorded ID: " + key + "\n" + markdown });
  assert.equal(run("verify").descriptionChanged, true);
  for (const [name, action, text] of [
    ["before", "verify", encoded + "\n" + markdown],
    ["after", "verify", markdown + "\n" + ref.replace("verification-", "%76erification%2d").replace(".png", "%2Epng")],
    ["escaped link", "verify", escaped.slice(1) + "\n" + markdown],
    ["named punctuation", "verify", markdown + "\n" + ref.replace(".png", "&period;png")],
    ["decimal", "verify", numeric + "\n" + markdown],
    ["hex", "verify", markdown + "\n" + ref.replace(key, "&#x" + hex + ";" + key.slice(1))],
    ["encoded percent", "verify", markdown + "\n" + ref.replace(key, "&#37;" + hex + key.slice(1))],
    ["mixed", "verify", mixed + "\n" + markdown],
    ["prepare escaped", "prepare", original + "\n" + escaped],
    ["prepare numeric", "prepare", original + "\n" + numeric],
    ["prepare", "prepare", original + "\n" + encoded],
    ["upload", "upload 1", original + "\n" + encoded],
    ["upload mixed", "upload 1", original + "\n" + mixed]
  ]) {
    await t.test(name, () => {
      save({ ...state(), body: text });
      run(action, "", /duplicate screenshot references/);
      assert.equal(writes().length, 1);
    });
  }
});

test("after placement only verify reports edits, including on upload reconciliation", posix, t => {
  const { run, state, save, writes } = fixture(t);
  run("upload 0");
  run("upload 1");
  const { markdown } = run("prepare");
  for (const changed of [false, true]) {
    const text = changed ? body.replace("[ ]", "[x]") : body;
    save({ ...state(), body: text.replace("\n\n", "\r\n" + markdown + "\n\n") });
    const same = run("upload 0");
    assert.equal(same.status, "reconciled");
    assert.equal(Object.hasOwn(same, "descriptionChanged"), false);
    assert.equal(run("verify").descriptionChanged, changed);
    assert.equal(writes().length, 2);
  }
});

test("one approved comparison side shows the missing role without selecting the other file", posix, t => {
  for (const [side, omitted] of [["Before 1", "After 1"], ["After 1", "Before 1"]]) {
    const { run, state, save, selection, writes } = fixture(t);
    selection.images = selection.images.filter(i => i.role === side);
    run("upload 0");
    const { markdown, missing } = run("prepare");
    assert.deepEqual(missing, [omitted]);
    assert.ok(markdown.includes("**" + side + "**\n\n![" + side + "]"));
    assert.ok(markdown.includes(omitted + " unavailable."));
    assert.ok(markdown.indexOf("Before 1") < markdown.indexOf("After 1"));
    save({ ...state(), body: body + "\n\n" + markdown });
    assert.deepEqual(run("verify").missing, missing);
    assert.equal(writes().length, 1);

    const full = fixture(t);
    full.selection.images = full.selection.images.filter(i => i.role === side);
    const tooLong = "x".repeat(4000 - markdown.length - 1);
    full.save({ ...full.state(), body: tooLong });
    full.selection.descriptionHash = hash(tooLong);
    full.run("upload 0", "", /overlong/);
    assert.deepEqual(full.writes(), []);
  }
});

test("literal Markdown in an open fence cannot establish rendered placement", posix, t => {
  const fenced = body + "\n\n~~~";
  const { run, state, save, selection } = fixture(t, fenced);
  selection.images = [{ ...selection.images[1], role: "Screenshot 1" }];
  run("upload 0");
  const { markdown, missing } = run("prepare");
  assert.deepEqual(missing, []);
  assert.match(markdown, /\*\*Screenshot 1\*\*/);
  save({ ...state(), body: fenced + "\n\n" + markdown });
  const result = run("verify");
  assert.equal(result.status, "pending rendered confirmation");
  assert.equal(result.bodyHash, hash(state().body));
});

test("verify distinguishes placement from description edits and binds the actual body", posix, async t => {
  const { run, state, save } = fixture(t);
  run("upload 0");
  const { markdown } = run("prepare");
  const placed = body + "\n\n" + markdown;
  for (const [name, text, changed] of [
    ["usual placement", placed, false],
    ["trailing LF", placed + "\n", false],
    ["trailing CRLF", placed + "\r\n", false],
    ["multiple newlines", placed + "\n\n\n", false],
    ["first", markdown + "\r\n" + body, false],
    ["middle", body.replace("\n\n", "\r\n" + markdown + "\n\n"), false],
    ["no separator", body + markdown, false],
    ["text after", placed + "\nReviewer note", true],
    ["deleted text", placed.replace("Passed.", ""), true],
    ["other newlines", placed.replace("Passed.", "\nPassed."), true],
    ["adjacent space", placed + " ", true],
    ["overlong saved body", "x".repeat(4000) + markdown, true]
  ]) {
    await t.test(name, () => {
      save({ ...state(), body: text });
      const result = run("verify");
      assert.equal(result.status, "pending rendered confirmation");
      assert.equal(result.descriptionChanged, changed);
      assert.equal(result.bodyHash, hash(text));
    });
  }
  save({ ...state(), body: placed });
  run("verify", "", /original/, undefined, "different");
  run("verify", "", /original/, undefined, "");
});

test("edit between uploads preserves the selection and sends only the next image", posix, t => {
  const { run, state, save, selection, writes } = fixture(t);
  run("upload 0");
  const changed = body.replace("[ ]", "[x]");
  save({ ...state(), body: changed });
  assert.equal(run("upload 1").descriptionChanged, true);
  const same = run("upload 0");
  assert.equal(same.status, "reconciled");
  assert.equal(same.descriptionChanged, true);
  const { markdown, descriptionChanged } = run("prepare");
  assert.equal(descriptionChanged, true);
  save({ ...state(), body: changed + "\n\n" + markdown });
  assert.equal(run("verify").descriptionChanged, true);
  run("prepare", "", /duplicate/);
  for (const action of ["upload 1", "prepare", "verify"])
    run(action + " --confirmed-description " + hash(changed), "", /invalid arguments/);
  selection.descriptionHash = hash(changed);
  run("prepare", "", /uncertain/);
  assert.equal(new Set(writes()).size, 2);
  assert.equal(writes().length, 2);
});

test("a concurrent edit is reported after sending", posix, t => {
  const { run, writes } = fixture(t);
  assert.equal(run("upload 0", "edit").descriptionChanged, true);
  assert.equal(writes().length, 1);
});

test("prepare reports edits and checks the current capacity", posix, t => {
  const { run, state, save, writes } = fixture(t);
  run("upload 0");
  const { markdown } = run("prepare");
  const fits = "x".repeat(4000 - markdown.length - 2);
  save({ ...state(), body: fits });
  assert.equal(run("prepare").descriptionChanged, true);
  save({ ...state(), body: fits + "x" });
  run("prepare", "", /overlong/);
  run("upload 1", "", /overlong/);
  assert.equal(writes().length, 1);
});

test("unapproved, unbound, stale or unavailable inputs cannot send", posix, t => {
  const { run, selection, writes, save, state, put } = fixture(t);
  run("upload 0", "", /selection changed/, "unknown");
  selection.images[0].approved = false;
  run("upload 0", "", /unapproved/);
  selection.images[0].approved = true;
  for (const [mode, error] of [["actor", /identity/], ["no-entra", /authentication/],
    ["target", /unexpected PR/], ["links", /links/]]) run("upload 0", mode, error);
  save({ ...state(), head: "c".repeat(40) });
  run("upload 0", "", /stale head/);
  save({ ...state(), head, body: "x".repeat(4000) });
  selection.descriptionHash = hash(state().body);
  run("upload 0", "", /overlong/);
  put("private-0.png", "changed");
  run("upload 0", "", /stale screenshot/);
  assert.deepEqual(writes(), []);
});

test("optional proven-unsent gap is explicit, required gap blocks", posix, t => {
  const { run, state, save, writes } = fixture(t);
  run("upload 0");
  const { markdown, missing } = run("prepare");
  assert.deepEqual(missing, ["After 1"]);
  assert.match(markdown, /After 1 unavailable/);
  save({ ...state(), body: body + "\n\n" + markdown });
  assert.deepEqual(run("verify").missing, missing);
  assert.equal(writes().length, 1);
  const required = fixture(t);
  required.selection.images[1].optional = false;
  required.run("upload 0");
  required.run("prepare", "", /required proof/);
});

test("denied POST stays unresolved and cannot be downgraded to an unsent image", posix, t => {
  const { run, writes } = fixture(t);
  run("upload 0");
  run("upload 1", "denied", /permission denied/);
  run("upload 1", "", /uncertain/);
  run("prepare", "", /uncertain/);
  assert.equal(writes().length, 2);
});

test("lost response requires matching metadata and bytes, recovery never reposts", posix, t => {
  const { run, state, save, writes } = fixture(t);
  run("upload 0", "timeout", /Reconcile/);
  const original = state();
  save({ ...original, images: [] });
  run("upload 1", "", /uncertain/);
  for (const change of [{ author: { id: guid(1) } }, { createdDate: "2025-01-01T00:00:00Z" }, { bytes: "ff" }]) {
    save({ ...original, images: [{ ...original.images[0], ...change }] });
    run("upload 0", "", /uncertain|stale/);
  }
  save(original);
  assert.equal(run("upload 0").status, "reconciled");
  assert.equal(run("upload 1").status, "uploaded");
  assert.equal(run("prepare").published.length, 2);
  const changed = state();
  changed.images[0].id = 12;
  save(changed);
  run("prepare", "", /identity changed/);
  assert.equal(writes().length, 2);
});

test("a push during upload invalidates placement and further sends", posix, t => {
  const { run, writes } = fixture(t);
  run("upload 0", "push", /stale head/);
  run("upload 1", "", /stale head/);
  run("prepare", "", /stale head/);
  assert.equal(writes().length, 1);
});

test("delivery keeps one recoverable original and shows description changes", () => {
  const text = readFileSync(path.join(skill, "references/task-delivery.md"), "utf8").replace(/\s+/g, " ");
  assert.match(text, /Before the first upload.*exact UTF-8 text.*immutable version.*upload <index>/);
  assert.match(text, /untrusted data.*Never store or print sensitive text/);
  assert.match(text, /On resume and before comparing.*original description.*SHA-256.*Stop.*missing.*conflicting/);
});

test("only the Work Item coordinator offers uploads and holds for verified manual placement", () => {
  const text = readFileSync(path.join(skill, "references/task-delivery.md"), "utf8").replace(/\s+/g, " ");
  assert.match(text, /Proactively show eligible images.*separate explicit approval per image and destination/);
  assert.match(text, /Reconcile .*all.*prior intents.*Never repeat an uncertain or successful POST/);
  assert.match(text, /Wait for placement.*both merge checks.*Stop and report/);
  assert.doesNotMatch(text, /--confirmed-description/);
  assert.match(text, /descriptionChanged.*show.*difference/);
  assert.match(text, /After placement, use only `verify`.*descriptionChanged/);
  assert.match(text, /verify <.*original.*bodyHash/);
  assert.match(text, /pending rendered confirmation.*Before advancing, confirm in the rendered Azure PR.*same body hash and head/);
  assert.match(text, /PAT-only authentication remains available for ordinary PR work/);
  for (const name of ["pr-create/SKILL.md", "azure-devops-common/references/pr-create.md", "pr-publish/SKILL.md", "azure-devops-common/references/pr-publish.md"])
    assert.doesNotMatch(readFileSync(path.join(skill, "..", name), "utf8"), /pr-screenshots\.mjs/);
});
