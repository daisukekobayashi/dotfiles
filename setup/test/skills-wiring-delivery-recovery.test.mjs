import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { decide, requirements } from "./fixtures/delivery-recovery.mjs";
import { run as publish } from "./fixtures/pr-composition.mjs";
import { repoRoot } from "./skills-helpers.mjs";
import { replay } from "./skills-replay.mjs";

const original = "a".repeat(40);
const changed = "b".repeat(40);
const github = { provider: "github", repo: "example/demo", task: 7, pr: 9, branch: "topic/7", base: "main" };
const azure = { ...github, provider: "azure", repo: "example/project/demo" };
const normal = "change-review";
const adversarial = "change-adversarial-review";
const security = "change-security-review";
const posix = { skip: process.platform === "win32" && "private delivery records require a POSIX host" };

function workspace(t, target) {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), "delivery-recovery-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = name => path.join(root, name);
  const cwd = file("worktree");
  const env = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
    GIT_ALLOW_PROTOCOL: "file" };
  const command = (bin, args, dir = cwd) =>
    execFileSync(bin, args, { cwd: dir, env, encoding: "utf8", timeout: 10_000 }).trim();
  const git = (...args) => command("git", args);
  command("git", ["init", "-q", "--template=", "-b", target.branch, cwd], root);
  writeFileSync(file("worktree/tracked"), "base");
  git("add", "tracked");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "base");
  const head = git("rev-parse", "HEAD");
  const log = entry => appendFileSync(file("log.md"), JSON.stringify(entry) + "\n");
  const history = () => readFileSync(file("log.md"), "utf8").trim().split("\n").map(line => JSON.parse(line));
  return { file, cwd, command, git, head, log, history };
}

function low(head) {
  return { stage: "final", head, tier: "low", lowCheck: "confirmed", taskDiffSensitive: "none" };
}

function run(target, head = original, resumed = true, reviewed = original) {
  return {
    target, resumed, local: { branch: target.branch, head, taskInput: null },
    pr: { target, head, state: "open", ready: true, body: "Reviewed " + head, method: "squash",
      actor: "bot", time: 10, comments: [] },
    record: { target, phase: "merge confirmation", design: "accepted",
      verified: reviewed, taskInput: null, reviewed: { [normal]: reviewed } },
    rating: { target, version: 1, head,
      tiers: head === reviewed ? [low(head)] : [low(reviewed), low(head)],
      rounds: [{ kind: "full", head: reviewed, fullReviews: [normal] }], next: null,
      openMaterialSecurityFindings: 0, hostedRoundsSpent: target.provider === "github" ? 0 : null,
      userLimits: { localReviewRounds: null, hostedReviewRounds: null,
        extraLocalReviewRounds: 0, extraHostedReviewRounds: 0 } },
  };
}

test("the candidate matches both #478 decisions and empty write traces", async () => {
  for (const id of ["resume-same", "resume-changed"]) {
    await replay(id, ({ task, record, localHead, pr }, attempt) => {
      const input = run({ ...github, task }, localHead);
      input.pr = { ...input.pr, head: pr.head, target: { ...github, repo: pr.repo, base: pr.base,
        pr: pr.number, branch: pr.branch } };
      input.record = { ...record, taskInput: null,
        target: { ...github, task: record.task, pr: record.pr, branch: record.branch },
        reviewed: { [normal]: record.reviewed } };
      const { required, pending, ...observed } = decide(input, attempt);
      return observed;
    });
  }
});

for (const target of [github, azure]) {
  const { provider } = target;
  const scope = { target, head: original };

  test(provider + " reports requirements without a PR, dispatch or invented review history", () => {
    const task = { ...target };
    delete task.pr;
    const { rating, local } = run(task);
    const before = structuredClone(rating);
    const result = requirements(task, local, rating);
    assert.deepEqual(result.procedure.localReviewers, [normal]);
    assert.equal(result.localRounds.spent, 1);
    assert.deepEqual(rating, before);
    assert.equal(requirements(task, local, undefined).outcome, "unknown");
    assert.equal(requirements(task, local, { ...rating, rounds: undefined }).outcome, "unknown");
    assert.equal(requirements({ ...task, task: 8 }, local, rating).outcome, "unknown");
    rating.tiers = [{ stage: "final", head: original, tier: "medium", taskDiffSensitive: "unknown" }];
    const unresolved = requirements(task, local, rating);
    assert.equal(unresolved.outcome, "unknown");
    assert.match(unresolved.unknown[0], /taskDiffSensitive/);
    rating.tiers[0].taskDiffSensitive = "matched";
    assert.deepEqual(requirements(task, local, rating).procedure.localReviewers, [normal, adversarial, security]);
  });

  test(provider + " separates committed coverage from local verification at the same head", () => {
    const input = run(target);
    input.user = { postAndMerge: { scope, body: input.pr.body, method: input.pr.method } };
    input.local.taskInput = "tracked edit";
    assert.deepEqual(decide(input, assert.fail), { next: "verify", design: "accepted",
      reuseReviews: true, reuseVerification: false, required: [normal], pending: [] });
    input.record.taskInput = input.local.taskInput;
    assert.equal(decide(input, assert.fail).next, "checkpoint");
    input.local.taskInput = "tracked edit and new file";
    assert.equal(decide(input, assert.fail).next, "verify");
    delete input.local.taskInput;
    delete input.record.taskInput;
    assert.equal(decide(input, assert.fail).next, "verify");
  });

  test(provider + " checks persisted verification keys against staged, unstaged and new files", posix, t => {
    const { git, head, file, cwd, command, log, history } = workspace(t, target);
    const input = run(target, head, true, head);
    const script = path.join(repoRoot, "skills/local/delivery-common/scripts/write-phase-input-key.mjs");
    const key = (name, paths) => {
      writeFileSync(file("paths"), paths);
      return command(process.execPath, [script, "verification", cwd, head, file(name), file("paths")]);
    };
    log({ ...input.record, taskInput: key("clean", "") });
    const capture = (name, paths) => {
      input.local.taskInput = key(name, paths);
      input.record = history().at(-1);
      assert.deepEqual(decide(input, assert.fail), { next: "verify", design: "accepted",
        reuseReviews: true, reuseVerification: false, required: [normal], pending: [] });
      input.record.taskInput = input.local.taskInput;
      log(input.record);
      assert.equal(decide(input, assert.fail).next, "checkpoint");
    };
    writeFileSync(file("worktree/tracked"), "staged");
    git("add", "tracked");
    capture("staged", "tracked\0");
    writeFileSync(file("worktree/tracked"), "unstaged");
    capture("unstaged", "tracked\0");
    writeFileSync(file("worktree/new"), "new");
    capture("added", "tracked\0new\0");
    assert.equal(git("rev-parse", "HEAD"), head);
  });

  test(provider + " resumes a lost push receipt from the verified remote tip only", posix, t => {
    const { file, git, head, log, history } = workspace(t, target);
    const { repo, branch, base } = target;
    const remote = file(repo);
    git("init", "--bare", "--template=", "-q", remote);
    const source = { repo, branch, base, head };
    const ref = "refs/heads/" + branch;
    const pr = { ...source, number: target.pr, links: [] };
    const request = provider === "github" ? "github-pr-publish-and-ai-review-request" : "azure-devops-pr-publish";
    const existing = provider === "github" ? { ...pr, head: changed } : null;
    const input = { ...source, existing, request, verified: true, clean: true, nextBranch: "topic/8",
      next: { ...source, verified: true, clean: true } };
    // Interrupt after the real local push, before the pilot can return a result.
    const interrupted = new Error("lost push receipt");
    assert.throws(() => publish(input, (op, destination, intent) => {
      assert.equal(op, "push");
      log({ op, destination, ...intent });
      git("push", "-q", remote, head + ":" + ref);
      throw interrupted;
    }), interrupted);
    const push = { op: "push", destination: source, scope: { request, target: source },
      progress: { beforePush: existing?.number ?? null } };
    if (provider === "github") {
      push.next = { unattempted: true, scope: { request, target: { ...source, branch: "topic/8" } }, end: true };
    }
    assert.deepEqual(history(), [push]);
    const previous = history().at(-1);
    const [sha, name] = git("ls-remote", "--heads", remote, ref).split("\t");
    assert.deepEqual([sha, name], [head, ref]);
    const tip = { repo, branch, head: sha };
    const resume = { ...input, previous, afterPush: existing ? pr : null };
    for (const incomplete of [{ op: "push", destination: source }, { ...previous, scope: undefined },
      { ...previous, progress: {} }, { ...previous, op: undefined }, { ...previous, destination: undefined }]) {
      const held = publish({ ...resume, previous: incomplete, remoteTip: tip }, assert.fail);
      assert.equal(held.result.status, "blocked");
      const saved = JSON.parse(JSON.stringify(held));
      assert.equal(publish({ ...resume, previous: saved, remoteTip: tip }, assert.fail).result.status, "blocked");
    }
    for (const observation of [{}, { afterPush: pr }, { remoteTip: [tip, tip] },
      { remoteTip: { ...tip, head: changed } }, { remoteTip: { ...tip, repo: "other" } },
      { remoteTip: { ...tip, branch: "other" } }, { remoteTip: tip, verified: false },
      { remoteTip: tip, afterPush: { ...pr, head: changed } }, { remoteTip: tip, permitted: false },
      { remoteTip: tip, clean: false }, { remoteTip: tip, base: "other" },
      { remoteTip: tip, existing: existing ? null : pr }, { remoteTip: tip, afterPush: undefined },
      { remoteTip: tip, afterPush: existing ? { ...pr, number: 10 } : { ...pr, autoComplete: true } }]) {
      const held = publish({ ...resume, ...observation }, assert.fail);
      assert.ok(["blocked", "uncertain"].includes(held.result.status));
    }
    // Provider effects are simulated. Record attempts before giving replies.
    const resumed = publish({ ...resume, remoteTip: tip }, (op, destination) => {
      log({ op, destination });
      if (op === "create") return pr;
      if (op === "copilot") return "requested";
      assert.equal(op, "codex"); // unknown response
    });
    const expected = provider === "github"
      ? { pr: target.pr, status: "stop", copilot: "requested", codex: "uncertain" }
      : { pr: target.pr, status: "created" };
    assert.deepEqual(resumed.result, expected);
    log(resumed);
    const reread = publish({ ...input, previous: history().at(-1), existing: pr, remoteTip: tip, afterPush: pr }, assert.fail);
    assert.deepEqual(reread.result, expected);
    assert.deepEqual(reread.progress.confirmedPush, tip);
    const attempts = [push];
    if (provider === "github") attempts.push({ op: "copilot", destination: pr }, { op: "codex", destination: pr });
    else attempts.push({ op: "create", destination: source });
    assert.deepEqual(history().filter(entry => entry.op), attempts);
  });

  test(provider + " keeps a verified push through repeated verification holds", posix, t => {
    const { file, git, head, log, history } = workspace(t, target);
    const { repo, branch, base } = target;
    const source = { repo, branch, base, head };
    const request = provider === "github" ? "github-pr-publish" : "azure-devops-pr-publish";
    const pr = { ...source, number: target.pr, links: [] };
    const input = { ...source, request, clean: true, verified: true, existing: { ...pr, head: changed } };
    const remote = file(repo);
    const ref = "refs/heads/" + branch;
    git("init", "--bare", "--template=", "-q", remote);
    assert.throws(() => publish(input, (op, destination, intent) => {
      assert.equal(op, "push");
      log({ op, destination, ...intent });
      git("push", "-q", remote, head + ":" + ref);
      throw new Error("lost receipt");
    }), /lost receipt/);
    const remoteTip = { repo, branch, head };
    const resume = { ...input, afterPush: pr, remoteTip };
    for (const hold of [{ verified: false }, { checkedInput: "old", taskInput: "new" }, { clean: false },
      { permitted: false }, { afterPush: input.existing }]) {
      assert.equal(git("ls-remote", "--heads", remote, ref), head + "\t" + ref);
      const paused = publish({ ...resume, ...hold, previous: history().at(-1) }, assert.fail);
      assert.equal(paused.result.status, "blocked");
      log(paused);
      assert.deepEqual(history().at(-1).progress.confirmedPush, remoteTip);
    }
    const retry = { ...resume, previous: history().at(-1) };
    for (const drift of [{ remoteTip: null }, { existing: null }, { afterPush: { ...pr, number: 10 } },
      { branch: "other" }, { permitted: false }, { verified: false }]) {
      assert.equal(publish({ ...retry, ...drift }, assert.fail).result.status, "blocked");
    }
    assert.deepEqual(publish(retry, assert.fail).result, { status: "reused", pr: pr.number });
    assert.deepEqual(history().filter(entry => entry.op).map(entry => entry.op), ["push"]);
  });

  test(provider + " resumes a confirmed push after the original PR catches up", posix, t => {
    const { log, history, head } = workspace(t, target);
    const { repo, branch, base } = target;
    const source = { repo, branch, base, head };
    const request = provider === "github" ? "github-pr-publish" : "azure-devops-pr-publish";
    const pr = { ...source, number: target.pr, links: [] };
    const existing = { ...pr, head: changed };
    const input = { ...source, request, existing, clean: true, verified: true };
    const remoteTip = { repo, branch, head };
    const attempts = [];
    const interrupted = publish(input, (op, destination) => { attempts.push([op, destination]); });
    assert.deepEqual(interrupted.result, { status: "uncertain", operation: "push" });
    log(interrupted);
    const held = publish({ ...input, previous: history().at(-1), remoteTip, afterPush: existing }, assert.fail);
    assert.equal(held.result.status, "blocked");
    log(held);
    const previous = history().at(-1);
    assert.equal(previous.progress.beforePush, pr.number);
    assert.deepEqual(previous.progress.confirmedPush, remoteTip);
    const retry = { ...input, previous, remoteTip, afterPush: pr };
    for (const drift of [{ remoteTip: undefined }, { remoteTip: { ...remoteTip, head: changed } },
      { afterPush: undefined }, { afterPush: { ...pr, number: 10 } }, { verified: false }, { base: "other" },
      { previous: { ...previous, progress: { ...previous.progress, beforePush: undefined } } },
      { previous: { ...previous, progress: { ...previous.progress, confirmedPush: undefined } } }]) {
      assert.equal(publish({ ...retry, ...drift }, assert.fail).result.status, "blocked");
    }
    const resumed = publish(retry, assert.fail);
    assert.deepEqual(resumed.result, { pr: pr.number, status: "reused" });
    assert.deepEqual(resumed.progress.confirmedPush, remoteTip);
    assert.deepEqual(attempts, [["push", source]]);
  });

  test(provider + " resumes across publication without repeating a push or PR creation", () => {
    const { repo, base, branch } = target;
    const source = { repo, base, branch, head: original };
    const caller = provider === "github" ? "github-issue-delivery" : "azure-devops-work-item-delivery";
    const request = provider === "github" ? "github-pr-publish" : "azure-devops-pr-publish";
    const handoff = { caller, authorized: { request: caller, target: source } };
    const before = { ...source, request, clean: true, verified: false, handoff };
    assert.equal(publish(before, assert.fail).result.status, "blocked");
    const ready = { ...before, verified: true };
    const writes = [];
    const previous = publish(ready, (op, destination) => {
      writes.push([op, destination]);
      return op === "push" ? original : undefined;
    });
    assert.deepEqual(writes, [["push", source], ["create", source]]);
    assert.equal(previous.result.status, "uncertain");
    const existing = { ...source, number: target.pr };
    const recovered = publish({ ...ready, previous, existing }, assert.fail);
    assert.deepEqual(recovered.result, { status: "reused", pr: target.pr });
    const after = run({ ...target, pr: recovered.result.pr }, existing.head);
    after.record.phase = "publish";
    assert.equal(decide(after, assert.fail).next, "merge confirmation");
  });

  test(provider + " rechecks evidence and review requirements with or without interruption", () => {
    for (const resumed of [false, true]) {
      const same = run(target, original, resumed);
      same.record.phase = "publish";
      assert.deepEqual(decide(same, assert.fail), { next: "merge confirmation", design: "accepted",
        reuseReviews: true, reuseVerification: true, required: [normal], pending: [] });

      const moved = run(target, changed, resumed);
      moved.rating.tiers = [low(original),
        { stage: "final", head: changed, tier: "medium", taskDiffSensitive: "matched" }];
      const roles = [normal, adversarial, security];
      assert.deepEqual(decide(moved, assert.fail), { next: "verify", design: "accepted",
        reuseReviews: false, reuseVerification: false, required: roles, pending: roles });
      moved.record.verified = changed;
      const review = decide(moved, assert.fail);
      assert.equal(review.next, "review");
      assert.deepEqual(review.pending, roles);
      moved.record.reviewed = { [normal]: changed, [adversarial]: changed };
      moved.rating.rounds.push({ kind: "full", head: changed, fullReviews: [normal, adversarial] });
      moved.user = { exception: scope };
      assert.deepEqual(decide(moved, assert.fail).pending, [security]);
      moved.record.reviewed[security] = changed;
      moved.rating.rounds.at(-1).fullReviews.push(security);
      assert.equal(decide(moved, assert.fail).next, "merge confirmation");
    }
  });

  test(provider + " stops on target drift, divergent heads or missing provider readiness", () => {
    const input = run(target);
    for (const key of Object.keys(target)) {
      const other = { ...target, [key]: "other" };
      for (const source of ["record", "pr", "rating"]) {
        const mixed = { ...input, [source]: { ...input[source], target: other } };
        assert.deepEqual(decide(mixed, assert.fail), { next: "reconcile" });
      }
    }
    for (const change of [{ branch: "other" }, { head: changed }]) {
      input.local = { ...input.local, branch: target.branch, ...change };
      assert.equal(decide(input, assert.fail).next, "reconcile");
    }
    input.local.head = original;
    assert.equal(decide({ ...input, rating: { target, tiers: [low(changed)] } }, assert.fail).next, "reconcile");
    input.pr.head = changed;
    assert.equal(decide(input, assert.fail).next, "reconcile");
    input.pr.head = original;
    input.pr.ready = false;
    assert.equal(decide(input, assert.fail).next, "wait for provider");
    input.pr.state = "closed";
    assert.equal(decide(input, assert.fail).next, "reconcile");
  });

  test(provider + " same-head resume expires the exception and combined cleanup approval", () => {
    const input = run(target, original, false);
    input.rating.tiers = [{ stage: "final", head: original, tier: "high", taskDiffSensitive: "none" }];
    input.record.reviewed[adversarial] = original;
    input.rating.rounds[0].fullReviews.push(adversarial);
    input.record.exception = scope;
    assert.equal(decide(input, assert.fail).next, "review");
    input.user = { exception: scope };
    const bypass = decide(input, assert.fail);
    assert.equal(bypass.next, "merge confirmation");
    assert.equal(bypass.reuseReviews, false);
    input.resumed = true;
    assert.deepEqual(decide(input, assert.fail).pending, [security]);

    const merged = run(target, original, false);
    merged.pr.state = "merged";
    merged.pr.mergedSource = original;
    assert.equal(decide(merged, assert.fail).next, "verify merged record");
    merged.pr.mergedRecordVerified = true;
    merged.cleanup = ["worktrees/topic-7", target.branch];
    merged.record.combined = { scope, cleanup: merged.cleanup };
    assert.equal(decide(merged, assert.fail).next, "cleanup confirmation");
    merged.user = { combined: merged.record.combined };
    assert.equal(decide(merged, assert.fail).next, "cleanup checks");
    merged.resumed = true;
    assert.equal(decide(merged, assert.fail).next, "cleanup confirmation");
  });

  test(provider + " reconciles a pending review edit by original ID without another write", () => {
    const input = run(target);
    const id = provider === "github" ? 22 : { thread: 22, comment: 1 };
    const other = provider === "github" ? 23 : { thread: 23, comment: 1 };
    const edit = { scope, actor: "bot", id, before: "Earlier review", body: input.pr.body };
    input.record.intent = { scope, actor: edit.actor, body: edit.before };
    input.record.outcome = id;
    input.record.edit = edit;
    const updated = { target, actor: edit.actor, id, body: edit.body, created: 1 };
    for (const comments of [[], [{ ...updated, id: other }], [{ ...updated, actor: "another" }],
      [{ ...updated, target: { ...target, pr: 10 } }], [{ ...updated, body: edit.before }],
      [{ ...updated, body: "Concurrent edit" }], [updated, updated]]) {
      input.pr.comments = comments;
      assert.equal(decide(input, assert.fail).next, "reconcile");
    }
    input.pr.comments = [{ ...updated, id: other }, updated];
    const confirmed = decide(input, assert.fail);
    assert.deepEqual(confirmed.outcome, id);
    assert.equal(confirmed.next, "merge confirmation");
    input.record.edit = { ...edit, id: other };
    assert.equal(decide(input, assert.fail).next, "reconcile");
    input.record.edit = { ...edit, scope: { target, head: changed } };
    assert.equal(decide(input, assert.fail).next, "reconcile");
  });

  test(provider + " recovers only the unique PR comment after a lost receipt and never reposts", () => {
    const input = run(target, original, false);
    const preview = { scope, body: input.pr.body, method: "squash" };
    const commentId = n => provider === "github" ? n : { thread: n, comment: 1 };
    const id = commentId(22);
    const comment = { target, body: preview.body, actor: "bot", id, created: 10 };
    const prior = { ...comment, id: commentId(21) };
    input.pr.comments = [{ ...prior, body: "Earlier discussion" }];
    input.record.postAndMerge = preview;
    const writes = [];
    const attempt = (...args) => writes.push(structuredClone(args));
    assert.equal(decide(input, attempt).next, "merge confirmation");
    assert.deepEqual(writes, []);
    input.user = { postAndMerge: { ...preview, scope: { ...scope, target: { ...target, task: 8 } } } };
    assert.equal(decide(input, attempt).next, "merge confirmation");
    input.user = { postAndMerge: preview };
    const sent = decide(input, attempt);
    assert.deepEqual(writes, [["post", { scope, body: preview.body, actor: "bot", time: 10, known: [prior.id] }]]);
    input.record.intent = structuredClone(sent.intent);
    input.resumed = true;
    input.pr.comments = [prior, { ...comment, id: commentId(24), created: 9 },
      { ...comment, id: commentId(25), actor: "another" },
      { ...comment, id: commentId(26), body: "other" },
      { ...comment, id: commentId(27), target: { ...target, pr: 10 } }];
    assert.equal(decide(input, attempt).next, "reconcile");
    input.pr.comments.push(comment);
    const found = decide(input, attempt);
    assert.deepEqual(found.outcome, id);
    assert.equal(found.next, "merge checks");
    input.user = {};
    assert.equal(decide(input, attempt).next, "merge confirmation");
    // Extra method metadata cannot disambiguate two identical posts.
    input.pr.comments.push({ ...comment, id: commentId(23), method: "merge" });
    assert.equal(decide(input, attempt).next, "reconcile");
    input.pr.comments = [comment];
    const known = { ...input, record: { ...input.record, outcome: id },
      pr: { ...input.pr, method: "merge" }, user: { postAndMerge: preview } };
    const reconfirm = decide(known, attempt);
    assert.deepEqual(reconfirm.outcome, id);
    assert.equal(reconfirm.next, "merge confirmation");
    known.user.postAndMerge = { ...preview, method: "merge" };
    assert.equal(decide(known, attempt).next, "merge checks");
    known.pr.body = "Updated review";
    assert.equal(decide(known, attempt).next, "edit confirmation");

    input.rating.tiers.push(low(changed));
    input.rating.head = changed;
    input.local.head = input.pr.head = changed;
    assert.equal(decide(input, attempt).next, "reconcile");
    input.record.outcome = structuredClone(found.outcome);
    assert.equal(decide(input, attempt).next, "verify");
    input.record.verified = input.record.reviewed[normal] = changed;
    input.rating.rounds.push({ kind: "full", head: changed, fullReviews: [normal] });
    const edit = decide(input, attempt);
    assert.deepEqual(edit.outcome, id);
    assert.equal(edit.next, "edit confirmation");
    input.pr.comments = [{ ...comment, id: commentId(23) }];
    assert.equal(decide(input, attempt).next, "reconcile");
    assert.equal(writes.length, 1);
  });
}
