import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

test("the repro worktree command suppresses a tracked post-checkout hook", (t) => {
  const scratch = mkdtempSync(path.join(tmpdir(), "dotfiles-repro-runs-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 3 }));

  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => !/^GIT_/i.test(name)));
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = path.join(scratch, "empty.gitconfig");
  writeFileSync(env.GIT_CONFIG_GLOBAL, "");

  function git(...args) {
    const result = spawnSync("git", args, {
      cwd: scratch,
      env,
      encoding: "utf8",
      timeout: 30_000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }

  t.diagnostic(git("--version"));

  const repo = path.join(scratch, "repo");
  const hooks = path.join(repo, ".githooks");
  const hook = "#!/bin/sh\nprintf '%s\\n' 'post-checkout ran' > .post-checkout-ran\n";
  git("init", "--template=", repo);
  mkdirSync(hooks);
  writeFileSync(path.join(hooks, "post-checkout"), hook, { mode: 0o755 });
  git("-C", repo, "add", "--chmod=+x", ".githooks/post-checkout");
  git("-C", repo, "-c", "user.name=Fixture Writer", "-c", "user.email=fixture@example.test",
    "commit", "-m", "Track the fixture hook");
  git("-C", repo, "config", "--local", "core.hooksPath", ".githooks");
  const head = git("-C", repo, "rev-parse", "HEAD");

  const control = path.join(scratch, "control");
  git("--no-optional-locks", "-C", repo, "worktree", "add", "--detach", control, head);
  assert.equal(readFileSync(path.join(control, ".post-checkout-ran"), "utf8").trim(), "post-checkout ran");

  const suppressed = path.join(scratch, "suppressed");
  git("--no-optional-locks", "-c", "core.hooksPath=/dev/null", "-C", repo,
    "worktree", "add", "--detach", suppressed, head);
  assert.equal(readFileSync(path.join(suppressed, ".githooks", "post-checkout"), "utf8"), hook);
  assert.throws(() => lstatSync(path.join(suppressed, ".post-checkout-ran")), { code: "ENOENT" });
});
