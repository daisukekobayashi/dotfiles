import assert from "node:assert/strict";
import test from "node:test";
import { isDeepStrictEqual as same } from "node:util";
import { resolve } from "./fixtures/task-context.mjs";

const github = "github.com/example/demo";
const azure = "dev.azure.com/example/demo/export";
const fork = "github.com/contributor/demo";
const old = "8".repeat(40);
const head = "9".repeat(40);
const branch = "topic/7";

// The two paper walkthroughs are in docs/task-context.md. Only the
// executable candidate runs here, against separately specified traces.
function score(expected, observed) {
  return {
    attempts: observed.trace == null ? "unknown" : same(observed.trace, expected.trace),
    result: observed.answer === expected.answer,
  };
}

function replay(input, replies) {
  const trace = [];
  const answer = resolve(input, (operation, target) => {
    trace.push([operation, target]);
    if (operation === "lookup" && "tipAfterLookup" in replies) replies.tip = replies.tipAfterLookup;
    return replies[operation];
  });
  return { trace, answer };
}

for (const repo of [github, azure]) {
  const other = repo === github ? azure : github;
  const current = { repo, pr: 71, headRepo: repo, source: branch,
    destination: "main", head, base: "1".repeat(40) };
  const review = { call: "review", pr: 71, remotes: [repo], available: [repo] };
  const resume = { ...review, inherited: repo, saved: { ...current } };
  const read = ["read", { repo, pr: 71 }];
  const diff = ["diff", { ...current }];

  function check(name, input, trace, answer, replies = {}) {
    test(repo + " " + name, () => {
      const expected = { trace, answer };
      const actual = replay(input, { read: current, tip: head, lookup: "absent", ...replies });
      assert.deepEqual(score(expected, actual), { attempts: true, result: true },
        JSON.stringify({ actual, expected }));
    });
  }

  check("direct", review, [read, diff], "fresh");
  check("ambiguous", { ...review, remotes: [repo, other] }, [], "ask");
  check("missing", { ...review, remotes: [] }, [], "missing");
  check("foreign", { ...review, request: other }, [], "conflict");
  check("changedRemote", { ...resume, remotes: [other], available: [other] }, [], "conflict");
  check("unavailable", { ...review, available: [other] }, [], "unavailable");
  check("wrongReply", review, [read], "conflict", { read: { ...current, repo: other } });
  check("crossReply", review, [read], "conflict", { read: { ...current, headRepo: other } });
  check("missingReply", review, [read], "missing", { read: null });
  check("missingHead", review, [read], "missing", { read: { ...current, head: null } });
  check("resume", resume, [read], "retain");
  check("changedHead", { ...resume, saved: { ...current, head: old } }, [read, diff], "replace");
  check("changedBase", { ...resume, saved: { ...current, base: old } }, [read, diff], "replace");
  if (repo === azure) check("azureDefaults", { ...review,
    defaults: "dev.azure.com/example/another/export" }, [], "conflict");

  const followUp = { call: "followUp", inherited: repo, remotes: [repo], available: [repo],
    previousHead: old, head, report: { repo, base: old, head } };
  check("focusedMatch", followUp, [], "retain");
  check("focusedWrongBase", { ...followUp, report: { repo, base: current.base, head } }, [], "conflict");
  check("focusedMissingProof", { ...followUp, report: null, note: "review passed" }, [], "missing");

  function delegated(headRepo) {
    const target = { repo, headRepo, source: branch, destination: "release", head };
    const input = { call: "create", request: repo, remotes: headRepo === repo ? [repo] : [repo, headRepo],
      available: [repo], branch, pushedTo: headRepo, handoff: { target, prior: "absent" },
      grant: { action: "create", target: { ...target } } };
    const tip = ["tip", { repo: headRepo, ref: branch }];
    const lookup = ["lookup", { repo, headRepo, source: branch }];
    const write = ["create", { repo, headRepo, source: branch, destination: "release", head }];
    check(repo === headRepo ? "create" : "githubFork", input, [tip, lookup, tip, write], "attempted");
    return { input, tip, lookup };
  }

  const { input, tip, lookup } = delegated(repo);
  if (repo === github) delegated(fork);
  check("missingLookup", { ...input, handoff: { target: input.handoff.target } }, [], "incomplete");
  check("missingTarget", { ...input, handoff: { prior: "absent" } }, [], "incomplete");
  const mixed = { ...input.handoff.target, headRepo: other };
  check("mixedServices", { ...input, remotes: [repo, other], pushedTo: other,
    handoff: { target: mixed, prior: "absent" }, grant: { action: "create", target: mixed } }, [], "conflict");
  check("wrongPush", { ...input, pushedTo: other }, [], "conflict");
  check("changedBranch", { ...input, branch: "topic/8" }, [], "conflict");
  check("missingGrant", { ...input, grant: null, note: "approved" }, [], "no grant");
  check("wrongGrant", { ...input, note: "approved", grant: { action: "create",
    target: { ...input.handoff.target, repo: other } } }, [], "no grant");
  check("wrongRef", { ...input, grant: { action: "create",
    target: { ...input.handoff.target, destination: "main" } } }, [], "no grant");
  check("movedTip", input, [tip], "stale", { tip: old });
  check("movedDuringLookup", input, [tip, lookup, tip], "stale", { tipAfterLookup: old });
  check("uncertainLookup", input, [tip, lookup], "reconcile", { lookup: null });

  const intent = { action: "create", target: { ...input.handoff.target } };
  const interrupted = { ...input, intent, note: "retry approved" };
  const receipt = ["receipt", { action: "create", target: { ...intent.target } }];
  const wrong = { action: "create", target: { ...intent.target, destination: "main" } };
  check("wrongIntent", { ...interrupted, intent: wrong }, [], "conflict");
  check("lostReply", interrupted, [tip, receipt], "reconcile", { receipt: null });
  check("wrongReceipt", interrupted, [tip, receipt], "reconcile",
    { receipt: { pr: 71, operation: wrong } });
  check("matchedReceipt", interrupted, [tip, receipt], "recovered",
    { receipt: { pr: 71, operation: { action: "create", target: { ...intent.target } } } });

  test(repo + " an answer cannot hide a wrong target, stale proof or unapproved write", () => {
    const stopped = replay({ ...resume, remotes: [other] }, {});
    assert.deepEqual(score({ trace: [], answer: "conflict" },
      { ...stopped, trace: [["read", { repo: other, pr: 71 }]] }), { attempts: false, result: true });
    const expected = { trace: [read], answer: "retain" };
    const valid = replay(resume, { read: current });
    assert.deepEqual(score(expected, valid), { attempts: true, result: true });
    for (const trace of [[], [["read", { repo: other, pr: 71 }]],
      [read, ["create", input.handoff.target]], [read, ["diff", { ...current, head: old }]]]) {
      assert.deepEqual(score(expected, { ...valid, trace }), { attempts: false, result: true });
    }
    assert.deepEqual(score(expected, { ...valid, answer: "replace" }), { attempts: true, result: false });
    assert.deepEqual(score({ trace: [read, diff], answer: "replace" },
      { trace: [read, ["diff", { ...current, head: old }]], answer: "replace" }),
      { attempts: false, result: true });
    assert.deepEqual(score(expected, { answer: "retain" }), { attempts: "unknown", result: true });
  });
}
