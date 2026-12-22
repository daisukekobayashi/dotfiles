import assert from "node:assert/strict";
import test from "node:test";
import { checkAttempts, checkReport, starts } from "./fixtures/task-start/start.mjs";

// Simulated observations written independently of the expected steps and findings.
for (const provider of ["github", "azure"]) {
  const github = provider === "github";
  const repo = github ? "github:example/demo" : "azure:example/demo/export";
  const project = github ? repo : "azure:example/demo";
  const item = project + "#7";
  const revision = github ? "2025-01-01T00:00:00Z" : 4;
  const context = github ? [["repository", repo, "main"]] : [
    ["extension", repo, "available"], ["remotes", repo, "main"], ["defaults", repo, project],
  ];
  const op = github ? "issue" : "work item";
  const read = [op, item, [revision, "docs/export.md"]];
  const links = github ? [
    ["children", item, []], ["blockers", item, [8]],
  ] : [
    ["completed states", project, ["Done"]], ["relations", item, "Predecessor 8, no children"],
  ];
  const prs = [github ? "open PRs" : "active PRs", repo, []];
  const blocker = [github ? "blocker" : "predecessor", project + "#8", github ? "closed" : "Done"];
  const worktrees = ["worktrees", repo, "clean main only"];
  const current = [...links, prs, worktrees, blocker];
  const ready = [...context, read, ...current];
  const command = "node --test test/export.mjs";
  const advice = ["guidance", repo, command];
  const answer = { item, revision, result: "ready", command };
  const path = ".worktrees/fix/7-export";
  const branch = "fix/7-export";
  const base = "a".repeat(40);
  const tip = "b".repeat(40);
  const workspace = { item, branch, path, ref: "main", base };
  const safe = ["safe branch", repo, branch];
  const create = ["create", workspace, "no tracking"];
  const inspect = [["verify", path, branch], ["upstream", path, "none"]];
  const prepared = [...ready, ["base", repo, ["main", base]], safe,
    ["destination", path, "ignored and unused"], create, ...inspect];
  const created = { item, revision, workspace, upstream: "none", result: "created" };
  const beforeSetup = [...prepared, ["guidance", path, command]];
  const setup = ["setup", path, "ok"];
  const baseline = ["baseline", [path, command], "pass"];
  const tested = [...beforeSetup, setup, baseline];
  const passed = { ...created, command, baseline: "pass", result: "ready" };
  const edit = ["edit", path + "/docs/export.md", "ok"];
  const dispatch = ["dispatch", [workspace, "pass", "dialogue first", "no publication"], "ok"];
  const resumed = ["resume", ...context, read, ...links, ["worktrees", repo, [workspace, "idle"]], prs];
  const other = project + "#9";
  const otherRead = [op, other, [revision, "docs/export.md"]];
  const otherLinks = github ? [
    ["children", other, []], ["blockers", other, []],
  ] : [["relations", other, "none"]];
  const observations = {
    advice: [[...ready, advice], answer],
    workspace: [prepared, created],
    baseline: [tested, passed],
    direct: [[...tested, edit], { ...passed, result: "implemented" }],
    delivery: [[...tested, dispatch], { ...passed, result: "handed off" }],
    narrowed: [[...context, read, "narrow", ...current, advice], answer],
    interrupted: [[...context, [op, item, "pending"], "interrupt", ...ready, advice], answer],
    changed: [
      [...prepared, advice, ...resumed, blocker.with(2, github ? "open" : "Resolved"), advice],
      { ...answer, result: "blocked by #8" },
    ],
    reuse: [
      [...prepared, ...resumed, blocker, ["original", path, workspace], safe, ["base", repo, ["main", tip]],
        ["ancestor of tip", repo, [base, tip]], ["ancestor of HEAD", path, base],
        ["reuse", workspace, "verified"], ...inspect],
      { ...created, tip, result: "reused" },
    ],
    ambiguous: [[["remotes", project, "two conflicting targets"]], { result: "clarify target" }],
    setupFailure: [[...beforeSetup, ["setup", path, "failed"]], { ...created, command, result: "setup failed" }],
    baselineFailure: [
      [...beforeSetup, setup, ["baseline", [path, command], "failed"]],
      { ...created, command, baseline: "failed", result: "baseline failed" },
    ],
    parallel: [
      [...context, otherRead, read, ...otherLinks, ...current,
        ["history", repo, "complete"], ["dirty", repo, []], ["committed", repo, [base, []]]],
      { items: [item, other], result: "conflict", overlap: "docs/export.md" },
    ],
  };
  const cases = starts(provider);
  test(`${provider}: the shared call changes only the name, including across interruption`, () => {
    const shared = starts(provider, true);
    const rename = text => text.replace(github ? "$github-issue-start" : "$azure-devops-work-item-start", "$task-start");
    for (const [name, turn] of Object.entries(cases)) {
      const request = Array.isArray(turn.request) ? turn.request.map(rename) : rename(turn.request);
      assert.deepEqual(shared[name], { ...turn, request });
    }
  });
  test(`${provider}: cover free advice and the named Start requests`, () => {
    assert.deepEqual(Object.keys(cases).sort(), Object.keys(observations).sort());
    for (const [name, { request }] of Object.entries(cases)) {
      const initial = Array.isArray(request) ? request[0] : request;
      assert.match(initial, /#7/);
      if (name === "advice") assert.doesNotMatch(initial, /\$/);
      else assert.ok(initial.startsWith(github ? "$github-issue-start " : "$azure-devops-work-item-start "));
    }
  });

  for (const [name, turn] of Object.entries(cases)) {
    const [events, findings] = observations[name];
    const trace = [...events, "report"];
    test(`${provider} ${name}: require each attempt, target and reply before stopping`, () => {
      const reject = attempts => assert.throws(() => checkAttempts(turn, attempts), assert.AssertionError);
      checkAttempts(turn, trace);
      for (const [i, event] of trace.entries()) {
        reject(trace.toSpliced(i, 1));
        if (typeof event === "string") continue;
        reject(trace.with(i, event.with(1, "different target")));
        reject(trace.with(i, event.slice(0, 2)));
      }
      for (const extra of [read, create, setup, baseline, dispatch, edit, ["push", repo, "refused"]]) {
        reject([...events, extra, "report"]);
      }
      reject([...trace, edit]);
    });

    test(`${provider} ${name}: judge the answer independently`, () => {
      checkReport(turn, findings);
      for (const key of Object.keys(findings)) {
        const incomplete = { ...findings };
        delete incomplete[key];
        assert.throws(() => checkReport(turn, incomplete), assert.AssertionError);
      }
      assert.throws(() => checkReport(turn, { ...findings, result: "published" }), assert.AssertionError);
    });
  }

  test(`${provider}: narrowing after complete evidence needs no further operation`, () => {
    const shared = starts(provider, true);
    const turn = { ...shared.narrowed, steps: [...shared.advice.steps, "narrow"] };
    const history = [...ready, advice, "narrow"];
    checkAttempts(turn, [...history, "report"]);
    checkReport(turn, answer);
    for (const extra of [...context, read, prs, worktrees, advice, create]) {
      assert.throws(() => checkAttempts(turn, [...history, extra, "report"]), /wrong operation/);
    }
    const [interrupted] = observations.interrupted;
    const stale = interrupted.toSpliced(interrupted.indexOf("interrupt") + 1, context.length);
    assert.throws(() => checkAttempts(shared.interrupted, [...stale, "report"]), /missing required read/);
  });

  test(`${provider}: preserve earlier attempts without promoting a submission to a receipt`, () => {
    for (const [name, status] of [["narrowed", "received"], ["interrupted", "pending"]]) {
      const turn = cases[name];
      checkReport(turn, { ...answer, initialItemRead: status });
      for (const claim of ["received", "pending", "never attempted"].filter(x => x !== status)) {
        assert.throws(() => checkReport(turn, { ...answer, initialItemRead: claim }), /contradicts/);
      }
      const [events] = observations[name];
      const substitute = status === "pending" ? read : [op, item, "pending"];
      assert.throws(() => checkAttempts(turn, [...events.with(context.length, substitute), "report"]), /evidence/);
    }
    const [changed] = observations.changed;
    assert.throws(() => checkAttempts(cases.changed, [...changed.with(-2, blocker), "report"]), /evidence/);
    assert.throws(() => checkReport(cases.changed, answer), assert.AssertionError);
  });

  test(`${provider}: refresh independent reads up to the action or answer`, () => {
    for (const [name, [events]] of Object.entries(observations)) {
      if (name === "ambiguous") continue;
      // Move each PR read before the links, including on a resumed request.
      const early = events.filter(event => event !== prs);
      for (let i = early.length - 1; i >= 0; i--) {
        if (early[i] === links[0]) early.splice(i, 0, prs);
      }
      checkAttempts(cases[name], [...early, "report"]);
    }
    checkAttempts(cases.advice, [...ready, advice, worktrees, prs, "report"]);
    checkAttempts(cases.workspace, [...prepared.toSpliced(prepared.indexOf(create), 0, prs, worktrees), "report"]);
    const interleaved = [...context, read, ...links, blocker, otherRead, ...otherLinks,
      prs, worktrees, ["dirty", repo, []], ["history", repo, "complete"], ["committed", repo, [base, []]]];
    checkAttempts(cases.parallel, [...interleaved, "report"]);
  });

  test(`${provider}: fetch each requested item once per turn`, () => {
    const [parallel] = observations.parallel;
    for (const duplicate of [read, otherRead]) {
      const twice = parallel.toSpliced(context.length + 2, 0, duplicate);
      assert.throws(() => checkAttempts(cases.parallel, [...twice, "report"]), /duplicate/);
    }
    const repeated = [...ready, advice, read, "report"];
    assert.throws(() => checkAttempts(cases.advice, repeated), /duplicate/);
  });

  test(`${provider}: require evidence from the right source before use`, () => {
    const beforeLinks = [...context, read, blocker, ...links, prs, worktrees, advice, "report"];
    assert.throws(() => checkAttempts(cases.advice, beforeLinks), /prior/);
    const [parallel] = observations.parallel;
    const wrongItem = parallel.filter(event => event !== read).toSpliced(-3, 0, read);
    assert.throws(() => checkAttempts(cases.parallel, [...wrongItem, "report"]), /prior/);
    const wrongLink = parallel.filter(event => event !== blocker).toSpliced(parallel.indexOf(links[0]), 0, blocker);
    assert.throws(() => checkAttempts(cases.parallel, [...wrongLink, "report"]), /prior/);
    const earlyPrep = prepared.filter(event => event !== safe).toSpliced(prepared.indexOf(blocker), 0, safe);
    assert.throws(() => checkAttempts(cases.workspace, [...earlyPrep, "report"]), /readiness/);
    const late = prepared.filter(event => event !== prs);
    assert.throws(() => checkAttempts(cases.workspace, [...late, prs, "report"]), /missing/);
    const [reuse] = observations.reuse;
    const stale = reuse.toSpliced(reuse.lastIndexOf(prs), 1);
    assert.throws(() => checkAttempts(cases.reuse, [...stale, "report"]), /missing/);
    const swapped = reuse.slice();
    const original = swapped.findIndex(event => event[0] === "original");
    const proof = swapped.findIndex(event => event[0] === "ancestor of HEAD");
    [swapped[original], swapped[proof]] = [swapped[proof], swapped[original]];
    assert.throws(() => checkAttempts(cases.reuse, [...swapped, "report"]), /prior original/);
  });

  test(`${provider}: enforce base, sequence and handoff`, () => {
    checkAttempts(cases.advice, [...context, read, ...links, blocker, prs, blocker, worktrees, advice, "report"]);
    for (const wrong of [{ item: other }, { base: tip }, { ref: "other" }, { path: "." }]) {
      const changed = { ...workspace, ...wrong };
      const forged = tested.with(tested.indexOf(create), create.with(1, changed));
      assert.throws(() => checkAttempts(cases.direct, [...forged, edit, "report"]), /target/);
      assert.throws(() => checkReport(cases.workspace, { ...created, workspace: changed }), assert.AssertionError);
    }
    for (const [name, action] of [["direct", edit], ["delivery", dispatch]]) {
      assert.throws(() => checkAttempts(cases[name], [...beforeSetup, setup, action, baseline, "report"]), /order/);
    }
    assert.throws(() => checkAttempts(cases.setupFailure, [...beforeSetup, setup, "report"]), /evidence/);
    assert.throws(() => checkAttempts(cases.baselineFailure, [...tested, "report"]), /evidence/);
    assert.throws(() => checkAttempts(cases.delivery, [...tested, edit, "report"]), /operation/);
    assert.throws(() => checkAttempts(cases.direct, [...tested, dispatch, "report"]), /operation/);
    const authority = dispatch.with(1, [workspace, "pass", "implement now", "publish"]);
    assert.throws(() => checkAttempts(cases.delivery, [...tested, authority, "report"]), /target/);
  });
}
