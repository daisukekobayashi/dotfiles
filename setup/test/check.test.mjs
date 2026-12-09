import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const script = path.join(repoRoot, "scripts", "check.sh");
const posix = process.platform !== "win32";

function which(command) {
  const result = spawnSync("sh", ["-c", `command -v ${command}`], { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : "";
}

// A stub logs its name and each argument in brackets, then exits with FAKE_EXIT_<name>.
function stub(name) {
  const variable = `FAKE_EXIT_${name.replace(/\W/g, "_")}`;
  return `#!/bin/sh\n{ printf '%s' "${name}"; for arg; do printf ' [%s]' "$arg"; done; printf '\\n'; } >> "$CHECK_LOG"\nexit "\${${variable}:-0}"\n`;
}

// A temporary repository holding scripts/check.sh with stub gate scripts, and a
// PATH with stub npm, shellcheck, and bats unless a case leaves one out.
function fixture(t, { missing = [] } = {}) {
  const scratch = mkdtempSync(path.join(tmpdir(), "dotfiles-check-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const repo = path.join(scratch, "repo");
  const bin = path.join(scratch, "bin");
  mkdirSync(path.join(repo, "scripts"), { recursive: true });
  mkdirSync(bin);
  for (const tool of ["bash", "sh", "git", "env", "uname"]) symlinkSync(which(tool), path.join(bin, tool));
  for (const tool of ["npm", "shellcheck", "bats"]) {
    if (!missing.includes(tool)) writeFileSync(path.join(bin, tool), stub(tool), { mode: 0o755 });
  }
  copyFileSync(script, path.join(repo, "scripts", "check.sh"));
  for (const name of ["check-skills-build.sh", "check-shell.sh"]) {
    writeFileSync(path.join(repo, "scripts", name), stub(name), { mode: 0o755 });
  }
  const log = path.join(scratch, "log");
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
  Object.assign(env, { PATH: bin, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", CHECK_LOG: log });
  assert.equal(spawnSync("git", ["init", "-q"], { cwd: repo, env }).status, 0);
  const run = (args = [], extraEnv = {}) =>
    spawnSync(path.join(repo, "scripts", "check.sh"), args, { cwd: repo, env: { ...env, ...extraEnv }, encoding: "utf8" });
  const calls = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : []);
  return { run, calls };
}

const allCalls = [
  "check-skills-build.sh",
  "check-shell.sh",
  "npm [--prefix] [setup] [test]",
  "bats [tests]",
];

test("check runs every gate in order and passes when all pass", { skip: !posix }, (t) => {
  const { run, calls } = fixture(t);

  const result = run();

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(calls(), allCalls);
  assert.match(result.stdout, /check: skills-build: ok\ncheck: shell: ok\ncheck: node: ok\ncheck: bats: ok\n$/);
});

test("check fails when one gate fails and still runs the later gates", { skip: !posix }, (t) => {
  const { run, calls } = fixture(t);

  const result = run([], { "FAKE_EXIT_check_shell_sh": "1" });

  assert.equal(result.status, 1);
  assert.deepEqual(calls(), allCalls);
  assert.match(result.stdout, /check: shell: FAILED \(exit 1\)\ncheck: node: ok\ncheck: bats: ok\n$/);
});

test("check names a missing tool and fails its gate without skipping the rest", { skip: !posix }, (t) => {
  for (const [tool, gate] of [["shellcheck", "shell"], ["bats", "bats"], ["npm", "node"]]) {
    const { run, calls } = fixture(t, { missing: [tool] });

    const result = run();

    assert.equal(result.status, 1, tool);
    assert.match(result.stderr, new RegExp(`check: ${gate}: ${tool} is not installed`), tool);
    assert.match(result.stdout, new RegExp(`check: ${gate}: FAILED \\(exit 127\\)`), tool);
    assert.equal(calls().length, tool === "npm" ? 2 : 3, tool);
  }
});

test("check runs selected gates and returns a single gate's own status", { skip: !posix }, (t) => {
  const { run, calls } = fixture(t);

  assert.equal(run(["node"], { FAKE_EXIT_npm: "3" }).status, 3);
  assert.equal(run(["shell", "node"], { FAKE_EXIT_npm: "3" }).status, 1);
  assert.deepEqual(calls(), ["npm [--prefix] [setup] [test]", "check-shell.sh", "npm [--prefix] [setup] [test]"]);
});

test("check passes arguments after -- to the bats gate alone", { skip: !posix }, (t) => {
  const { run, calls } = fixture(t);

  const result = run(["bats", "--", "--timing", "--output", "dir with space"]);

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(calls(), ["bats [--timing] [--output] [dir with space] [tests]"]);
  for (const args of [
    ["node", "--", "-x"], ["bats", "node", "--", "-x"], ["--", "-x"], ["unknown"], ["--list", "bats"],
    ["node", "--"], ["shell", "bats", "--"], ["--"], ["shell node"], ["node bats"],
  ]) {
    const result = run(args);
    assert.equal(result.status, 2, args.join(" "));
    assert.doesNotMatch(result.stdout, /==> check:/, args.join(" "));
  }
  assert.equal(calls().length, 1);
});

test("CI runs each check gate as its own step and the guides name scripts/check.sh", { skip: !posix }, () => {
  const gates = spawnSync(script, ["--list"], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
  assert.ok(gates.length > 0);

  const workflow = readFileSync(path.join(repoRoot, ".github/workflows/test.yml"), "utf8");
  const unix = workflow.slice(workflow.indexOf("\n  unix:"), workflow.indexOf("\n  windows:"));
  for (const gate of gates) {
    assert.match(unix, new RegExp(`^\\s+(run: )?scripts/check\\.sh ${gate}( |$)`, "m"), gate);
  }
  assert.match(unix, /- name: ShellCheck\n\s+if: runner\.os == 'Linux'\n\s+run: scripts\/check\.sh shell\n/);
  assert.match(unix, /scripts\/check\.sh bats -- --timing .*--report-formatter junit --output "\$\{RUNNER_TEMP\}\/bats-report"/);

  // A hand-copied gate command in CI or a guide would drift from scripts/check.sh.
  const direct = /^\s*(run: )?(scripts\/check-shell\.sh|scripts\/check-skills-build\.sh|npm --prefix setup test|bats( .*)? tests$|shellcheck )/m;
  assert.doesNotMatch(unix, direct);
  for (const file of ["AGENTS.md", "docs/testing.md"]) {
    const text = readFileSync(path.join(repoRoot, file), "utf8");
    assert.match(text, /^scripts\/check\.sh( |$)/m, file);
    assert.doesNotMatch(text, direct, file);
  }
});
