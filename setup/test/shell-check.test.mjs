import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const script = path.join(repoRoot, "scripts", "check-shell.sh");
const posix = process.platform !== "win32";

function which(command) {
  const result = spawnSync("sh", ["-c", `command -v ${command}`], { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : "";
}

// A temporary repository and a PATH that holds only the tools the script needs,
// plus a fake shellcheck unless the case asks for the real one or none.
function fixture(t, files, { shellcheck = "fake" } = {}) {
  const scratch = mkdtempSync(path.join(tmpdir(), "dotfiles-shell-check-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const repo = path.join(scratch, "repo");
  const bin = path.join(scratch, "bin");
  mkdirSync(repo);
  mkdirSync(bin);
  for (const tool of ["bash", "git", "env"]) symlinkSync(which(tool), path.join(bin, tool));
  if (shellcheck === "fake") {
    writeFileSync(path.join(bin, "shellcheck"),
      '#!/bin/sh\nprintf \'%s\\n\' "$@" > "$FAKE_SHELLCHECK_ARGS"\nexit "${FAKE_SHELLCHECK_EXIT:-0}"\n',
      { mode: 0o755 });
  } else if (shellcheck === "real") {
    symlinkSync(which("shellcheck"), path.join(bin, "shellcheck"));
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
  Object.assign(env, {
    PATH: bin,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    FAKE_SHELLCHECK_ARGS: path.join(scratch, "args"),
  });
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: repo, env, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  };
  git("init", "-q");
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), content);
  }
  git("add", "--", ...Object.keys(files));
  const run = (extraEnv = {}) => spawnSync(script, [], { cwd: repo, env: { ...env, ...extraEnv }, encoding: "utf8" });
  const args = () => readFileSync(env.FAKE_SHELLCHECK_ARGS, "utf8").split("\n").filter(Boolean);
  return { repo, run, args, writeFile: (file, content) => writeFileSync(path.join(repo, file), content) };
}

test("check-shell passes every tracked shell file and skips eval fixtures", { skip: !posix }, (t) => {
  const { repo, run, args } = fixture(t, {
    "bin/tool": "#!/usr/bin/env bash\necho tool\n",
    "bin/posix": "#!/bin/sh\necho posix\n",
    "bin/crlf": "#!/usr/bin/env bash\r\necho crlf\r\n",
    "bin/lib": "# shellcheck shell=bash\nhelper() { :; }\n",
    "scripts/run.sh": "echo run\n",
    "tests/helpers/helper.bash": "helper() { :; }\n",
    "tests/case.bats": "#!/usr/bin/env bats\n@test x { true; }\n",
    "bin/zsh-tool": "#!/usr/bin/env zsh\necho zsh\n",
    "bin/tool.py": "#!/usr/bin/env python3\nprint('py')\n",
    "bin/bats-runner": "#!/usr/bin/env bats\n",
    "notes.txt": "see #!/bin/sh\n",
    "skills/local/demo/evals/files/bad.sh": "echo $1\n",
    "skills/local/demo/evals/files/bin/bad": "#!/usr/bin/env bash\necho $1\n",
  });
  writeFileSync(path.join(repo, "untracked.sh"), "echo untracked\n");

  const result = run();

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(args(), [
    "-S", "warning",
    "bin/crlf", "bin/lib", "bin/posix", "bin/tool",
    "scripts/run.sh", "tests/case.bats", "tests/helpers/helper.bash",
  ]);
});

test("check-shell fails when shellcheck reports a finding", { skip: !posix }, (t) => {
  const { run } = fixture(t, { "bin/tool": "#!/usr/bin/env bash\necho tool\n" });

  assert.equal(run({ FAKE_SHELLCHECK_EXIT: "1" }).status, 1);
  assert.equal(run({ FAKE_SHELLCHECK_EXIT: "0" }).status, 0);
});

test("check-shell fails with a message when shellcheck is missing", { skip: !posix }, (t) => {
  const { run } = fixture(t, { "bin/tool": "#!/usr/bin/env bash\necho tool\n" }, { shellcheck: "none" });

  const result = run();

  assert.equal(result.status, 127);
  assert.match(result.stderr, /shellcheck is not installed/);
});

test("check-shell rejects a warning in an extensionless script and accepts the fix",
  { skip: !posix ? "POSIX only" : !which("shellcheck") && "shellcheck is not installed" }, (t) => {
    const { run, writeFile } = fixture(t, {
      "bin/tool": "#!/usr/bin/env bash\nunused=1\n",
      "skills/local/demo/evals/files/bin/tool": "#!/usr/bin/env bash\nunused=1\n",
    }, { shellcheck: "real" });

    const rejected = run();
    assert.equal(rejected.status, 1);
    assert.match(rejected.stdout, /bin\/tool line 2:[\s\S]*SC2034/);
    assert.doesNotMatch(rejected.stdout, /evals\/files/);

    writeFile("bin/tool", "#!/usr/bin/env bash\necho tool\n");
    const accepted = run();
    assert.equal(accepted.status, 0, accepted.stdout);
  });

test("CI and the verification guides call check-shell instead of a file list", () => {
  const workflow = readFileSync(path.join(repoRoot, ".github/workflows/test.yml"), "utf8");
  assert.match(workflow, /- name: ShellCheck\n\s+if: runner\.os == 'Linux'\n\s+run: scripts\/check-shell\.sh\n/);
  for (const file of [".github/workflows/test.yml", "AGENTS.md", "docs/testing.md"]) {
    const text = readFileSync(path.join(repoRoot, file), "utf8");
    assert.match(text, /^\s*(run: )?scripts\/check-shell\.sh$/m, file);
    assert.doesNotMatch(text, /^\s*(run: )?shellcheck /m, file);
  }
});
