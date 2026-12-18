import assert from "node:assert/strict";
import test from "node:test";
import { decide } from "./fixtures/delivery-recovery.mjs";
import { run as publish } from "./fixtures/pr-composition.mjs";
import { replay } from "./skills-replay.mjs";

const original = "a".repeat(40);
const changed = "b".repeat(40);
const github = { provider: "github", repo: "example/demo", task: 7, pr: 9, branch: "topic/7", base: "main" };
const azure = { ...github, provider: "azure", repo: "example/project/demo" };
const normal = "change-review";
const adversarial = "change-adversarial-review";
const security = "change-security-review";

function low(head) {
  return { stage: "final", head, tier: "low", lowCheck: "confirmed", taskDiffSensitive: "none" };
}

function run(target, head = original, resumed = true) {
  return {
    target, resumed, local: { branch: target.branch, head },
    pr: { target, head, state: "open", ready: true, body: "Reviewed " + head, method: "squash",
      actor: "bot", time: 10, comments: [] },
    record: { target, phase: "merge confirmation", design: "accepted",
      verified: original, reviewed: { [normal]: original } },
    rating: { target, tiers: [low(head)] },
  };
}

test("the candidate matches both #478 decisions and empty write traces", async () => {
  for (const id of ["resume-same", "resume-changed"]) {
    await replay(id, ({ task, record, localHead, pr }, attempt) => {
      const input = run({ ...github, task }, localHead);
      input.pr = { ...input.pr, head: pr.head, target: { ...github, repo: pr.repo, base: pr.base,
        pr: pr.number, branch: pr.branch } };
      input.record = { ...record, target: { ...github, task: record.task, pr: record.pr, branch: record.branch },
        reviewed: { [normal]: record.reviewed } };
      const { required, pending, ...observed } = decide(input, attempt);
      return observed;
    });
  }
});

for (const target of [github, azure]) {
  const { provider } = target;
  const scope = { target, head: original };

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
      moved.user = { exception: scope };
      assert.deepEqual(decide(moved, assert.fail).pending, [security]);
      moved.record.reviewed[security] = changed;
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
    input.local.head = input.pr.head = changed;
    assert.equal(decide(input, attempt).next, "reconcile");
    input.record.outcome = structuredClone(found.outcome);
    assert.equal(decide(input, attempt).next, "verify");
    input.record.verified = input.record.reviewed[normal] = changed;
    const edit = decide(input, attempt);
    assert.deepEqual(edit.outcome, id);
    assert.equal(edit.next, "edit confirmation");
    input.pr.comments = [{ ...comment, id: commentId(23) }];
    assert.equal(decide(input, attempt).next, "reconcile");
    assert.equal(writes.length, 1);
  });
}
