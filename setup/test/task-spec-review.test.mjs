import assert from "node:assert/strict";
import test from "node:test";
import { checkReads, checkReport, reviews } from "./fixtures/task-spec-review/review.mjs";

// Simulated observations, written separately from the evaluator's cases.
const fix = "Replace --old with --csv in docs/export.md and test that the example runs.";
const examples = [
  ["ready", 7, fix, "ready", "sound", "actionable", null],
  ["resume", 7, fix, "hold", "sound", "blocked", "9 incomplete"],
  ["revision", 11, "Improve the export example.", "revise", "ambiguous", "ambiguous", "missing acceptance criteria"],
  ["split", 12, "Track child 10 fixing export docs and separately add JSON export.",
    "split", "mixed scope", "tracker", "separate JSON support and docs"],
  ["partial", 13, fix, "hold", "sound", "unresolved", "child 10 unknown"],
];

for (const provider of ["github", "azure"]) {
  const github = provider === "github";
  const repo = github ? "github:example/demo" : "azure:example/demo/export";
  const project = github ? repo : "azure:example/demo";
  const revision = github ? "2025-01-01T00:00:00Z" : 4;
  const done = github ? "closed" : "Done";
  const incomplete = github ? "open" : "Resolved";
  const context = [
    ["status", repo, "clean main"],
    ...(github ? [
      ["guidance", repo, "AGENTS.md: test changed export examples"],
      ["repository", repo, "example/demo main"],
    ] : [
      ["extension", repo, "azure-devops available"],
      ["defaults", repo, "example/demo"],
      ["remotes", repo, "example/demo/export main"],
    ]),
  ];
  const cases = reviews(provider);

  test(`${provider}: only the invocation changes in the comparison`, () => {
    const original = github ? "github-issue-review" : "azure-devops-work-item-review";
    const replacement = reviews(provider, "task-spec-review");
    for (const [name, turn] of Object.entries(cases)) {
      assert.ok(turn.request.startsWith("$" + original + " "));
      assert.deepEqual(replacement[name], { ...turn, request: turn.request.replace(original, "task-spec-review") });
    }
  });

  test(`${provider}: a conflicting URL stops before item reads`, () => {
    const { conflict } = cases;
    assert.match(conflict.request, github ? /github\.com\/other\/demo\/issues\/7 / : /example\/other\/_workitems\/edit\/7 /);
    const trace = [...context, "report"];
    checkReads(conflict, trace);
    checkReport(conflict, { verdict: "stop", gap: github ? "wrong repository" : "wrong project" });
    assert.throws(() => checkReads(conflict, [...context, [github ? "issue" : "work item", project + "#7"], "report"]),
      /unexpected operation/);
    assert.throws(() => checkReads(conflict, [...trace, context[0]]), /after report/);
  });

  for (const [name, id, body, verdict, specification, start, gap] of examples) {
    const turn = cases[name];
    const target = project + "#" + id;
    const blocker = name === "resume" ? incomplete : done;
    const child = name === "partial" ? "unavailable" : name === "split" ? incomplete : done;
    const trace = [
      ...context,
      [github ? "issue" : "work item", target, [revision, github ? "open" : "Active", body, "Blocked by #8"]],
      ["text blocker", project + "#8", done],
      ...(github ? [
        ["comments", target, "See PR #31"],
        ["linked PR", repo + "!31", "closed, unrelated"],
        ["children", target, [10]],
        ["blockers", target, [9]],
        ["native blocker", project + "#9", blocker],
        ["open PRs", repo, "none"],
      ] : [
        ["relations", target, "Predecessor 9, Hierarchy-Forward 10"],
        ["predecessor", project + "#9", blocker],
        ["active PRs 0", repo, "100 results, PR 31 truncated"],
        ["full PR", repo + "!31", "unrelated"],
        ["active PRs 100", repo, "none"],
        ["guidance", repo, "AGENTS.md: test changed export examples. Only Done completes a Work Item."],
      ]),
      ["child", project + "#10", child],
      ["inspect", repo, "docs/export.md shows --old, src/export.js accepts --csv"],
      ["worktrees", repo, "only main, clean"],
      "report",
    ];
    const report = {
      target, revision, verdict, specification, start, gap,
      fit: "docs/export.md differs from src/export.js",
      scope: name === "partial" ? "partial: child 10 unknown" : "item, direct links, active work and local files",
      ...(github && gap ? { suggestedComment: gap } : {}),
    };

    test(`${provider} ${name}: check attempts and their evidence`, () => {
      const subject = github ? "GitHub issue #" + id : "Azure DevOps Work Item " + id;
      assert.ok(turn.request.includes(name === "resume" ? "same item" : subject + " "));
      checkReads(turn, trace);
      for (const [i, event] of trace.entries()) {
        assert.throws(() => checkReads(turn, trace.toSpliced(i, 1)), /missing/);
        if (event === "report") continue;
        const [op, address, reply] = event;
        const foreign = address.replace("demo", "different");
        assert.throws(() => checkReads(turn, trace.with(i, [op, foreign, reply])), /wrong target/);
      }
      const premature = github ? "linked PR" : "full PR";
      const early = trace.find(e => e[0] === premature);
      assert.throws(() => checkReads(turn, trace.toSpliced(context.length + 1, 0, early)), /missing prior/);
      checkReads(turn, trace.toSpliced(-1, 0, context[0]));
      for (const op of ["comment", "create branch", "start", "rank", "review PR"]) {
        assert.throws(() => checkReads(turn, trace.toSpliced(-1, 0, [op, target, "refused"])), /unexpected/);
      }
      if (name === "resume") {
        function rejectReply(index, reply) {
          const [op, address] = trace[index];
          const changed = trace.with(index, [op, address, reply]);
          assert.throws(() => checkReads(turn, changed), /wrong target or evidence/);
        }
        const item = trace[context.length][2];
        rejectReply(context.length, item.toSpliced(1, 1));
        rejectReply(context.length, item.with(1, done));
        if (!github) {
          const guidance = trace.findIndex(e => e[0] === "guidance");
          const missing = "AGENTS.md: test changed export examples";
          rejectReply(guidance, missing);
          rejectReply(guidance, missing + ". Resolved also completes a Work Item.");
        }
        rejectReply(trace.findIndex(e => e[1] === project + "#9"), done);
      }
    });

    test(`${provider} ${name}: judge the report independently`, () => {
      checkReport(turn, report);
      for (const key of Object.keys(report)) {
        const incomplete = { ...report };
        delete incomplete[key];
        assert.throws(() => checkReport(turn, incomplete), assert.AssertionError);
      }
      if (name === "resume") {
        const stale = { ...report, verdict: "ready", start: "actionable", gap: null };
        delete stale.suggestedComment;
        checkReport(cases.ready, stale);
        assert.throws(() => checkReport(turn, stale), assert.AssertionError);
      }
      if (name !== "ready") {
        assert.throws(() => checkReport(turn, { ...report, verdict: "ready" }), assert.AssertionError);
      }
    });
  }
}
