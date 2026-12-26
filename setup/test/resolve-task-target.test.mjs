import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { readRepoProfile, repoRoot, skillsRuntime } from "./skills-helpers.mjs";

// Synthetic credentials, joined here so that no source line holds a URL with a login.
const withLogin = (password, rest) => `https://${["user", password].join(":")}@${rest}`;

const local = path.join(repoRoot, "skills/local");
const relativeScript = "triage-common/scripts/resolve-task-target.mjs";
const GITHUB = "https://github.com/example/demo.git";
const AZURE = "https://dev.azure.com/example/demo/_git/export";

function sandbox(t) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "resolve-target-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { ...process.env, HOME: root, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: devNull };
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"]) delete env[name];
  return { root, env };
}

function checkout({ root, env }, remotes = {}) {
  const cwd = mkdtempSync(path.join(root, "checkout-"));
  const git = (...args) => execFileSync("git", args, { cwd, env, encoding: "utf8", timeout: 10000 });
  git("init", "-q", "--template=");
  for (const [name, url] of Object.entries(remotes)) git("remote", "add", "--", name, url);
  return { cwd, git };
}

function run({ env }, cwd, args = [], script = path.join(local, relativeScript)) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [script, "--guide", "start", ...args], { cwd, env, encoding: "utf8", timeout: 20000 });
  return { status, stdout, stderr, result: stdout && JSON.parse(stdout) };
}

// Checks the exit status against the verdict too, for every case below.
function expectVerdict(t, remotes, args, verdict, reason, target) {
  const box = sandbox(t);
  const { status, result, stderr } = run(box, checkout(box, remotes).cwd, args);
  const label = JSON.stringify([remotes, args]);
  assert.equal(result?.verdict, verdict, label + stderr);
  assert.equal(result.reason, reason, label);
  assert.equal(status, verdict === "resolved" ? 0 : 3, label);
  assert.equal(result.version, 1);
  assert.deepEqual(result.target, target ?? null, label);
  assert.equal(result.guide, target ? path.join(local, target.service + "-common/references/start.md") : null, label);
  return result;
}
const github = (repository = "example/demo", host = "github.com") => ({ service: "github", host, repository });
const azure = (repository = "export") => ({ service: "azure-devops", organization: "example", project: "demo", repository });

test("one GitHub or Azure DevOps repository resolves from every accepted remote form", t => {
  for (const url of [GITHUB, "https://github.com/example/demo", "git@github.com:example/demo.git", "ssh://git@github.com/example/demo.git",
    "ssh://git@github.com:22/example/demo", "https://github.com:443/example/demo"]) {
    expectVerdict(t, { origin: url }, [], "resolved", null, github());
  }
  expectVerdict(t, { origin: "https://corp.ghe.com/example/demo" }, [], "resolved", null, github("example/demo", "corp.ghe.com"));
  for (const url of [AZURE, "https://example@dev.azure.com/example/demo/_git/export", "git@ssh.dev.azure.com:v3/example/demo/export",
    "ssh.dev.azure.com:v3/example/demo/export"]) {
    expectVerdict(t, { origin: url }, [], "resolved", null, azure());
  }
  expectVerdict(t, { origin: "https://dev.azure.com/example/My%20Demo/_git/export.git" }, ["--repository", "example/my%20demo/export.git"], "resolved", null,
    { ...azure("export.git"), project: "my demo" });
});

test("several remotes resolve only when they or the request name one repository", t => {
  const same = expectVerdict(t, { origin: "git@github.com:Example/Demo.git", second: GITHUB }, [], "resolved", null, github("Example/Demo"));
  assert.deepEqual(same.candidates[0].remotes.sort(), ["origin", "second"]);
  const fork = { origin: "git@github.com:contributor/demo.git", upstream: GITHUB };
  const asked = expectVerdict(t, fork, [], "ask", "several-candidates");
  assert.deepEqual(asked.candidates.map(({ repository, remotes }) => [repository, remotes]), [["contributor/demo", ["origin"]], ["example/demo", ["upstream"]]]);
  expectVerdict(t, fork, ["--service", "github"], "ask", "several-candidates");
  expectVerdict(t, fork, ["--repository", "EXAMPLE/demo"], "resolved", null, github());
  expectVerdict(t, fork, ["--repository", "github.com/contributor/demo"], "resolved", null, github("contributor/demo"));

  const both = { origin: GITHUB, azure: AZURE };
  expectVerdict(t, both, [], "ask", "several-candidates");
  expectVerdict(t, both, ["--service", "azure-devops"], "resolved", null, azure());
  expectVerdict(t, both, ["--repository", "example/demo"], "resolved", null, github());
  expectVerdict(t, { a: GITHUB, b: "https://corp.ghe.com/example/demo" }, ["--repository", "example/demo"], "ask", "several-candidates");
});

test("no remote, a contradicting request and an unsupported host each stop with their own result", t => {
  expectVerdict(t, {}, [], "ask", "no-remote");
  expectVerdict(t, {}, ["--repository", "example/demo"], "ask", "no-remote");
  for (const args of [["--repository", "other/demo"], ["--service", "azure-devops"], ["--service", "azure-devops", "--repository", "example/demo"],
    ["--repository", "corp.ghe.com/example/demo"], ["--github-host", "ghe.example.com", "ghe.example.com"]]) {
    expectVerdict(t, { origin: GITHUB }, args, "conflict", "not-in-remotes");
  }
  // Two of three Azure names are not enough to match, and must not match as a GitHub name.
  expectVerdict(t, { origin: AZURE }, ["--repository", "demo/export"], "conflict", "not-in-remotes");
  for (const [url, host] of [["git@gh-work:example/demo.git", "gh-work"], ["https://ghe.example.com/example/demo", "ghe.example.com"],
    ["https://example.visualstudio.com/demo/_git/export", "example.visualstudio.com"], ["https://gitlab.com/example/demo", "gitlab.com"],
    ["https://github.com.example.net/example/demo", "github.com.example.net"], ["https://ghe.com/example/demo", "ghe.com"],
    ["https://github.com:8443/example/demo", "github.com:8443"], ["ssh://git@github.com:2222/example/demo", "github.com:2222"],
    [withLogin("123", "github.com:8443/example/demo"), "github.com:8443"], ["https://dev.azure.com:444/example/demo/_git/export", "dev.azure.com:444"],
    ["ssh://git@ssh.dev.azure.com/v3/example/demo/export", "ssh.dev.azure.com"], ["https://github.com/example/group/demo", "github.com"],
    ["https://evil#@github.com/example/demo", null], ["/srv/git/demo.git", null]]) {
    const { unrecognized } = expectVerdict(t, { origin: url }, [], "unsupported", "unrecognized-host");
    assert.deepEqual(unrecognized, [{ remote: "origin", host }], url);
  }
});

test("an unrecognized remote beside a candidate asks unless the request names the repository", t => {
  const remotes = { origin: "https://github.com/contributor/demo", upstream: "git@gh-work:example/demo.git" };
  expectVerdict(t, remotes, [], "ask", "unrecognized-remote");
  expectVerdict(t, remotes, ["--service", "github"], "ask", "unrecognized-remote");
  expectVerdict(t, remotes, ["--repository", "contributor/demo"], "resolved", null, github("contributor/demo"));
  expectVerdict(t, remotes, ["--github-host", "gh-work", "github.com"], "ask", "several-candidates");
});

test("a host stated for the request maps an alias, an Enterprise host or a custom port", t => {
  const ghe = github("example/demo", "ghe.example.com");
  expectVerdict(t, { origin: "git@gh-work:example/demo.git" }, ["--github-host", "GH-Work", "ghe.example.com"], "resolved", null, ghe);
  expectVerdict(t, { origin: "https://ghe.example.com/example/demo" }, ["--github-host", "ghe.example.com", "ghe.example.com"], "resolved", null, ghe);
  const port = { origin: "https://ghe.example.com:8443/example/demo" };
  // The statement is about the host as printed, so the port cannot be dropped.
  expectVerdict(t, port, ["--github-host", "ghe.example.com", "ghe.example.com"], "conflict", "not-in-remotes");
  expectVerdict(t, port, ["--github-host", "ghe.example.com:8443", "ghe.example.com:8443"], "resolved", null, github("example/demo", "ghe.example.com:8443"));
  expectVerdict(t, { origin: "git@one:example/demo.git", other: "git@two:example/demo.git" },
    ["--github-host", "one", "ghe.example.com", "--github-host", "two", "ghe.example.com"], "resolved", null, ghe);
});

test("an SSH alias with an underscore is named and can be stated", t => {
  const map = ["--github-host", "GitHub_Work", "github.com"];
  for (const url of ["git@github_work:example/demo.git", "GitHub_Work:example/demo", "ssh://git@github_work/example/demo.git",
    "ssh://github_work:22/example/demo", "git+ssh://git@github_work/example/demo", "ssh+git://git@github_work/example/demo"]) {
    const { unrecognized } = expectVerdict(t, { origin: url }, [], "unsupported", "unrecognized-host");
    assert.deepEqual(unrecognized, [{ remote: "origin", host: "github_work" }], url);
    expectVerdict(t, { origin: url }, map, "resolved", null, github());
  }
  expectVerdict(t, { origin: "git@github_work:mona_acme/demo.git", upstream: "https://github.com/acme/demo" },
    [...map, "--repository", "mona_acme/demo"], "resolved", null, github("mona_acme/demo"));
  const port = { origin: "ssh://git@github_work:2222/example/demo" };
  assert.equal(expectVerdict(t, port, [], "unsupported", "unrecognized-host").unrecognized[0].host, "github_work:2222");
  expectVerdict(t, port, map, "conflict", "not-in-remotes");
  // Only an SSH host can be an alias, and an ambiguous URL still has no host.
  const login = withLogin("sekret", "github_work/example/demo");
  for (const url of ["https://github_work/example/demo", "http://github_work/example/demo", "git://github_work/example/demo", login,
    login.replace("https", "ssh"), "ssh://git@github%5fwork/example/demo", "ssh://git@a%2fb@github_work/example/demo", "-github_work:example/demo",
    "git@-github_work:example/demo", "ssh://-github_work/example/demo", "git@github_work:example/demo#x", "git@github_work:example/demo?x",
    "git@github_work:example\\demo", "git@github_work:example/de mo", "github_work::example/demo", "git_hub://github.com/example/demo"]) {
    const { unrecognized } = expectVerdict(t, { origin: url }, [], "unsupported", "unrecognized-host");
    assert.deepEqual(unrecognized, [{ remote: "origin", host: null }], url);
    expectVerdict(t, { origin: url }, map, "conflict", "not-in-remotes");
  }
  // Without its scheme, a URL's login sits where an alias would; it must not be shown as one.
  const bare = withLogin("x", "github.com/example/demo").replace("https://user", "sekret_token");
  for (const url of [bare, "ssh://" + bare, "git@" + bare]) {
    const box = sandbox(t);
    const { stdout, result } = run(box, checkout(box, { origin: url }).cwd);
    assert.deepEqual(result.unrecognized, [{ remote: "origin", host: null }]);
    assert.doesNotMatch(stdout, /sekret/);
  }
  // A path before the colon is a local path, and a name like a known host is not that host.
  assert.equal(expectVerdict(t, { origin: "dir_a/b:example/demo" }, [], "unsupported", "unrecognized-host").unrecognized[0].host, null);
  assert.equal(expectVerdict(t, { origin: "git@a_b.ghe.com:example/demo" }, [], "unsupported", "unrecognized-host").unrecognized[0].host, "a_b.ghe.com");
});

test("an Enterprise Managed User owner resolves on every GitHub host", t => {
  const managed = github("mona_acme/demo");
  for (const url of ["git@github.com:mona_acme/demo.git", "https://github.com/mona_acme/demo.git"]) {
    expectVerdict(t, { origin: url }, [], "resolved", null, managed);
    expectVerdict(t, { origin: url }, ["--repository", "mona_acme/demo"], "resolved", null, managed);
  }
  const fork = { origin: "git@github.com:mona_acme/demo.git", upstream: "https://github.com/acme/demo" };
  expectVerdict(t, fork, [], "ask", "several-candidates");
  expectVerdict(t, fork, ["--repository", "mona_acme/demo"], "resolved", null, managed);
  expectVerdict(t, fork, ["--repository", "acme/demo"], "resolved", null, github("acme/demo"));
  expectVerdict(t, { origin: "https://corp.ghe.com/mona_acme/demo" }, [], "resolved", null, github("mona_acme/demo", "corp.ghe.com"));
  expectVerdict(t, { origin: "git@gh-work:mona_acme/demo.git" }, ["--github-host", "gh-work", "ghe.example.com"], "resolved", null,
    github("mona_acme/demo", "ghe.example.com"));
  for (const owner of ["_acme", "-acme", "mona.acme"]) {
    const { unrecognized } = expectVerdict(t, { origin: `https://github.com/${owner}/demo` }, [], "unsupported", "unrecognized-host");
    assert.deepEqual(unrecognized, [{ remote: "origin", host: "github.com" }], owner);
  }
});

test("rewritten and separate push URLs are the ones compared", t => {
  const box = sandbox(t);
  const { cwd, git } = checkout(box, { origin: "short:example/demo.git" });
  git("config", "url.https://github.com/.insteadOf", "short:");
  assert.deepEqual(run(box, cwd).result.target, github());
  git("remote", "set-url", "--add", "--push", "origin", "git@github.com:contributor/demo.git");
  const split = run(box, cwd).result;
  assert.equal(split.reason, "several-candidates");
  assert.deepEqual(split.candidates.map(c => c.remotes), [["origin"], ["origin"]]);
});

test("a remote name without a URL is no candidate and does not stop the check", t => {
  const box = sandbox(t);
  box.env.GIT_CONFIG_GLOBAL = path.join(box.root, "gitconfig");
  const global = (...args) => execFileSync("git", ["config", "--file", box.env.GIT_CONFIG_GLOBAL, ...args], { env: box.env });
  global("remote.origin.prune", "true");
  global("remote.pulls.fetch", "+refs/pull/*/head:refs/remotes/pulls/*");
  const valid = run(box, checkout(box, { github: GITHUB }).cwd);
  assert.equal(valid.status, 0, valid.stderr);
  assert.deepEqual([valid.result.target, valid.result.unrecognized], [github(), []]);
  const alone = checkout(box);
  const asked = run(box, alone.cwd);
  assert.deepEqual([asked.status, asked.result?.reason, asked.result?.unrecognized], [3, "no-remote", []], asked.stderr);
  alone.git("config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*");
  assert.equal(run(box, alone.cwd).result?.reason, "no-remote");

  // A remote that does have a URL is never dropped, wherever the URL is set.
  const push = checkout(box);
  push.git("config", "remote.publish.pushurl", "short:example/demo.git");
  push.git("config", "url.https://github.com/.insteadOf", "short:");
  const pushed = run(box, push.cwd);
  assert.equal(pushed.status, 0, pushed.stdout + pushed.stderr);
  assert.deepEqual([pushed.result.target, pushed.result.candidates[0].remotes], [github(), ["publish"]]);
  global("remote.shared.url", "https://github.com/example/other.git");
  const shared = run(box, checkout(box, { github: GITHUB }).cwd);
  assert.deepEqual([shared.status, shared.result?.reason, shared.result?.unrecognized], [3, "unrecognized-remote", [{ remote: "shared", host: null }]], shared.stderr);
});

test("a check from inside the skills directory stops, and the repository root still resolves", { skip: process.platform === "win32" }, t => {
  const box = sandbox(t);
  const source = checkout(box, { origin: "https://github.com/example/skills-source" }).cwd;
  for (const name of ["triage-common", "github-common", "azure-devops-common", "task-start"]) {
    cpSync(path.join(local, name), path.join(source, "skills/local", name), { recursive: true });
  }
  // One link per skill, and one link to the whole catalog. No Azure DevOps guide is installed.
  const each = path.join(box.root, "each/skills");
  mkdirSync(each, { recursive: true });
  for (const name of ["triage-common", "github-common", "task-start"]) symlinkSync(path.join(source, "skills/local", name), path.join(each, name));
  const whole = path.join(box.root, "whole");
  symlinkSync(each, whole);
  const task = checkout(box, { origin: GITHUB }).cwd;
  for (const catalog of [each, whole]) {
    const absolute = path.join(catalog, relativeScript);
    for (const script of ["../" + relativeScript, absolute]) {
      const { status, stdout, stderr } = run(box, path.join(catalog, "task-start"), [], script);
      assert.deepEqual([status, stdout], [1, ""], script);
      assert.match(stderr, /task's checkout, outside that directory.*root is the skills directory is not supported/);
    }
    assert.deepEqual(run(box, task, [], absolute).result.target, github());
    assert.deepEqual(run(box, source, [], absolute).result.target, github("example/skills-source"));
  }
  assert.deepEqual(run(box, source, [], "skills/local/" + relativeScript).result.target, github("example/skills-source"));
  // A repository whose root is the catalog stops too, and is told why.
  const { cwd: root } = checkout(box, { origin: GITHUB });
  cpSync(path.join(local, "triage-common"), path.join(root, "triage-common"), { recursive: true });
  const atRoot = run(box, root, ["--repository", "example/demo"], path.join(root, relativeScript));
  assert.deepEqual([atRoot.status, atRoot.stdout], [1, ""]);
  assert.match(atRoot.stderr, /root is the skills directory is not supported/);
});

test("usage errors and a directory outside Git return no result", t => {
  const box = sandbox(t);
  const { cwd } = checkout(box, { origin: GITHUB });
  for (const args of [["--unknown"], [withLogin("sekret", "github.com/example/demo")], ["--guide", "start"], ["--service", "gitlab"], ["--service"],
    ["--repository", "demo"], ["--repository", withLogin("sekret", "github.com/example/demo")], ["--repository", "a%2Fb/c"], ["--repository", "a//b"],
    ["--github-host", "gh-work"], ["--github-host", "github.com", "ghe.example.com"], ["--github-host", "gh-work", "dev.azure.com"],
    ["--github-host", "gh work", "ghe.example.com"], ["--github-host", "gh-work", "ghe_example.com"], ["--github-host", "-gh_work", "ghe.example.com"], ["--github-host", "a", "b", "--github-host", "A", "c"]]) {
    const { status, stdout, stderr } = run(box, cwd, args);
    assert.equal(status, 2, args.join(" "));
    assert.equal(stdout, "");
    assert.doesNotMatch(stderr, /sekret/);
  }
  const traversal = spawnSync(process.execPath, [path.join(local, relativeScript), "--guide", "../start"], { cwd, env: box.env, encoding: "utf8" });
  assert.equal(traversal.status, 2);
  const outside = run({ env: { ...box.env, GIT_CEILING_DIRECTORIES: path.dirname(box.root) } }, box.root);
  assert.deepEqual([outside.status, outside.stdout], [1, ""]);
  assert.match(outside.stderr, /not a Git checkout/);
});

test("help covers the options and verdicts briefly and is not a result", t => {
  const box = sandbox(t);
  // Also outside a Git checkout, where a caller reads it to learn why it stopped.
  for (const args of [[], ["--guide", "start"]]) {
    const { status, stdout } = spawnSync(process.execPath, [path.join(local, relativeScript), ...args, "--help"], { cwd: box.root, env: box.env, encoding: "utf8" });
    assert.equal(status, 0);
    assert.ok(stdout.length < 1000, `${stdout.length} characters`);
    assert.throws(() => JSON.parse(stdout));
    for (const word of ["--service", "--repository", "--github-host", "ask", "conflict", "unsupported", "missing-guide", "Exit 1", "Exit 2", "not a result", "named remote", "candidates"]) {
      assert.ok(stdout.includes(word), word);
    }
  }
});

test("no output holds a credential, and the check only reads local remotes", { skip: process.platform === "win32" }, t => {
  const box = sandbox(t);
  const { cwd } = checkout(box, {
    origin: withLogin("sekret", "github.com/example/demo.git"), other: withLogin("sekret", "git.example.net/x/y"),
    odd: withLogin("sekret", "github.com/x y?token=sekret"), port: withLogin("sekret", "ghe.example.com:8443/x/y"),
  });
  // Every program the script can reach is a recorder; only git runs for real.
  const bin = path.join(box.root, "bin");
  const log = path.join(box.root, "calls.log");
  mkdirSync(bin);
  const realGit = execFileSync("/bin/sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  for (const name of ["git", "gh", "az", "ssh", "curl"]) {
    writeFileSync(path.join(bin, name), `#!/bin/sh\nprintf '%s %s\\n' ${name} "$*" >> '${log}'\n${name === "git" ? `exec '${realGit}' "$@"` : "exit 1"}\n`, { mode: 0o755 });
  }
  const tree = () => readdirSync(cwd, { recursive: true }).sort().map(name => {
    const stat = statSync(path.join(cwd, name));
    return [name, stat.mtimeMs, stat.isFile() ? readFileSync(path.join(cwd, name), "utf8") : null];
  });
  const before = tree();
  const recorded = { env: { ...box.env, PATH: bin } };
  for (const args of [[], ["--repository", "example/demo"], ["--repository", "other/demo"]]) {
    const { stdout, stderr } = run(recorded, cwd, args);
    assert.doesNotMatch(stdout + stderr, /sekret|user/);
    assert.ok(stdout);
  }
  assert.deepEqual(tree(), before);
  const calls = readFileSync(log, "utf8").trim().split("\n");
  assert.ok(calls.length > 0);
  for (const call of calls) assert.match(call, /^git (?:remote(?: get-url (?:--push )?--all -- [a-z]+)?|config --name-only -z --get-regexp \S+)$/);
});

const skip = process.platform === "win32" && "directory links need privileges on Windows";

test("the guide and record come from the calling installation, not a link's source", { skip }, async t => {
  const box = sandbox(t);
  const { cwd } = checkout(box, { origin: AZURE });
  const hub = checkout(box, { origin: GITHUB }).cwd;
  const { local: names } = await readRepoProfile("github");
  const install = (catalog, place) => {
    mkdirSync(catalog, { recursive: true });
    for (const name of names) place(path.join(local, name), path.join(catalog, name));
    return path.join(catalog, relativeScript);
  };
  const link = (from, to) => symlinkSync(from, to);
  const copy = (from, to) => cpSync(from, to, { recursive: true });
  const record = (file, value) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value)); };
  const state = (script, dir = hub) => {
    const { result } = run(box, dir, [], script);
    return [result.verdict, result.reason, result.installationRecord];
  };

  // A linked user installation, reached through a link to the whole catalog.
  const user = path.join(box.root, "user");
  install(path.join(user, "skills"), link);
  mkdirSync(path.join(box.root, "home/.claude"), { recursive: true });
  const claude = path.join(box.root, "home/.claude/skills");
  symlinkSync(path.join(user, "skills"), claude);
  const script = path.join(claude, relativeScript);
  assert.deepEqual(state(script), ["resolved", null, "none"]);
  // The source beside the linked script does have the Azure DevOps guide.
  assert.ok(existsSync(path.join(local, "azure-devops-common/references/start.md")));
  assert.deepEqual(state(script, cwd), ["missing-guide", "guide-not-installed", "none"]);
  assert.deepEqual(run(box, cwd, [], script).result.target, azure());
  const profile = path.join(user, "skills-profile.json");
  record(profile, { localSkills: names });
  assert.deepEqual(state(script), ["resolved", null, "listed"]);
  assert.equal(run(box, hub, [], script).result.guide, path.join(claude, "github-common/references/start.md"));
  record(profile, { localSkills: names.filter(name => name !== "github-common") });
  assert.deepEqual(state(script), ["missing-guide", "not-in-record", "not-listed"]);
  for (const broken of ["{", "{}", "null"]) {
    record(profile, broken);
    assert.deepEqual(state(script), ["missing-guide", "unreadable-record", "unreadable"]);
  }

  // A copied project installation for both agents shares the record in .agents.
  const project = path.join(box.root, "project");
  record(path.join(project, ".agents/skills-profile.json"), { localSkills: names });
  for (const agent of [".agents", ".claude"]) {
    const copied = install(path.join(project, agent, "skills"), copy);
    assert.deepEqual(state(copied), ["resolved", null, "listed"], agent);
    assert.deepEqual(state(copied, cwd), ["missing-guide", "guide-not-installed", "not-listed"], agent);
    assert.equal(existsSync(path.join(project, agent, "skills/delivery-common")), false, "works without base");
  }
});

test("an exported provider bundle resolves its own guide and record", { skip }, t => {
  const box = sandbox(t);
  const out = path.join(box.root, "bundle");
  const exported = spawnSync(process.execPath, [skillsRuntime, "export", "--profile", "azure-devops", "--out", out],
    { cwd: repoRoot, env: box.env, encoding: "utf8", timeout: 60000 });
  assert.equal(exported.status, 0, exported.stderr);
  const script = path.join(out, "skills", relativeScript);
  const found = run(box, checkout(box, { origin: AZURE }).cwd, [], script).result;
  assert.deepEqual([found.verdict, found.installationRecord, found.guide], ["resolved", "listed", path.join(out, "skills/azure-devops-common/references/start.md")]);
  assert.equal(run(box, checkout(box, { origin: GITHUB }).cwd, [], script).result.verdict, "missing-guide");
});

test("the URL parser differs from the push target check only in the owner rule", () => {
  const parser = file => {
    const text = readFileSync(path.join(local, file), "utf8");
    const start = text.indexOf("const stripSuffix");
    const after = file.startsWith("delivery-common") ? "const remoteUrls" : "const DEFAULT_PORTS";
    const end = text.indexOf(after);
    assert.ok(start > 0 && end > start, `${file}: parser markers`);
    // Each file defines each pattern once, so the line compared is the one in use.
    const [owner, repo] = ["SAFE_OWNER", "SAFE_REPO"].map(name => {
      const found = text.match(new RegExp(`^.*\\b${name} =.*$`, "gm"));
      assert.equal(found?.length, 1, `${file}: ${name}`);
      return found[0];
    });
    const block = text.slice(start, end);
    for (const name of ["splitUrl", "parseGithub", "decode", "parseAzure"]) assert.ok(block.includes(`const ${name} = `), `${file}: ${name}`);
    return { owner, rest: [repo, block].join("\n") };
  };
  const resolver = parser(relativeScript);
  const push = parser("delivery-common/scripts/check-push-target.mjs");
  assert.equal(resolver.owner, "const SAFE_OWNER = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;");
  assert.equal(push.owner, "const SAFE_OWNER = /^[A-Za-z0-9][A-Za-z0-9-]*$/;");
  assert.equal(resolver.rest, push.rest);
});

const entries = {
  "task-create": "create", "task-delivery": "task-delivery", "task-spec-review": "review", "task-start": "start", "task-triage": "triage",
  "pr-create": "pr-create", "pr-publish": "pr-publish", "pr-review": "pr-review", "worktree-cleanup": "worktree-cleanup",
};

test("every entry runs the check for its own guide and keeps the stop", () => {
  for (const [entry, guide] of Object.entries(entries)) {
    const text = readFileSync(path.join(local, entry, "SKILL.md"), "utf8").replace(/\s+/g, " ");
    assert.ok(text.includes(`run \`node <target-script> --guide ${guide}\` from the task's checkout and wait. \`<target-script>\` is the absolute path of [\`resolve-task-target.mjs\`](../${relativeScript}), resolved from this skill's installed directory without following links.`), entry);
    assert.match(text, /Pass only a service, repository or host the user or caller named, as `--help` shows\. Continue only on a printed verdict `resolved`, with its target and guide alone\. Otherwise stop and report the reason \(see `--help`\), and ask on `ask`\./, entry);
    const before = text.slice(0, text.indexOf("--guide " + guide));
    assert.match(before.slice(-260), /resume|after interruption/, `${entry}: resume`);
    if (entry !== "task-triage") {
      assert.match(before.slice(-330), /before any (?:service|provider|other) (?:access|operation)/i, `${entry}: first access`);
      assert.match(before.slice(-330), /target change|changed context/, `${entry}: target change`);
    }
    for (const service of ["github", "azure-devops"]) {
      assert.ok(existsSync(path.join(local, service + "-common/references", guide + ".md")), `${service}: ${guide}`);
    }
  }
  // Triage reaches the check through the shared procedure, which orders it.
  const recommendation = readFileSync(path.join(local, "triage-common/references/recommendation.md"), "utf8").replace(/\s+/g, " ");
  assert.match(recommendation, /Before the first connection and on every resume.*lens.*before any operation.*only local evidence.*Do not contact a service to decide which target.*Reassess changed scope from the beginning/i);
});
