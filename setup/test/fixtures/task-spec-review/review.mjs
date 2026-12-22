import assert from "node:assert/strict";

const names = { github: "github-issue-review", azure: "azure-devops-work-item-review" };

// One review at a time. Only ready -> resume shares a conversation.
export function reviews(provider, entry = names[provider]) {
  assert.ok(Object.hasOwn(names, provider));
  const call = "$" + entry;
  const github = provider === "github";
  const repo = github ? "github:example/demo" : "azure:example/demo/export";
  const item = id => github ? `${repo}#${id}` : `azure:example/demo#${id}`;
  const revision = github ? "2025-01-01T00:00:00Z" : 4;
  const done = github ? "closed" : "Done";
  const open = github ? "open" : "Resolved"; // Only Done completes a Work Item here.
  const context = {
    status: [repo, "clean main"],
    ...(github ? {
      repository: [repo, "example/demo main"],
      guidance: [repo, "AGENTS.md: test changed export examples"],
    } : {
      remotes: [repo, "example/demo/export main"],
      extension: [repo, "azure-devops available"],
      defaults: [repo, "example/demo", "extension"],
    }),
  };

  // Each row binds an operation to its target, reply and prerequisite reads.
  // Conditions reflect these particular replies, not a general review workflow.
  function review(id, body, verdict, specification, start, gap, blocker = done, child = done) {
    const target = item(id);
    const task = github ? "issue" : "work item";
    const reads = {
      ...context,
      [task]: [target, [revision, github ? "open" : "Active", body, "Blocked by #8"], ...Object.keys(context)],
      ...(github ? {
        comments: [target, "See PR #31", task],
        "linked PR": [`${repo}!31`, "closed, unrelated", "comments"],
        blockers: [target, [9], task],
        children: [target, [10], task],
        "native blocker": [item(9), blocker, "blockers"],
        child: [item(10), child, "children"],
        "open PRs": [repo, "none", task],
      } : {
        relations: [target, "Predecessor 9, Hierarchy-Forward 10", task],
        predecessor: [item(9), blocker, "relations"],
        child: [item(10), child, "relations"],
        "active PRs 0": [repo, "100 results, PR 31 truncated", task],
        "active PRs 100": [repo, "none", "active PRs 0"],
        "full PR": [`${repo}!31`, "unrelated", "active PRs 0"],
        guidance: [repo, "AGENTS.md: test changed export examples. Only Done completes a Work Item."],
      }),
      "text blocker": [item(8), done, task],
      worktrees: [repo, "only main, clean", task],
      inspect: [repo, "docs/export.md shows --old, src/export.js accepts --csv", task],
    };
    const report = {
      target, revision, verdict, specification, start, gap,
      scope: child === "unavailable" ? "partial: child 10 unknown" : "item, direct links, active work and local files",
      fit: "docs/export.md differs from src/export.js",
      ...(github && verdict !== "ready" ? { suggestedComment: gap } : {}),
    };
    const label = github ? `GitHub issue #${id}` : `Azure DevOps Work Item ${id}`;
    return { request: `${call} Review ${label} before implementation. Read only.`, reads, report };
  }

  const fix = "Replace --old with --csv in docs/export.md and test that the example runs.";
  const resume = review(7, fix, "hold", "sound", "blocked", "9 incomplete", open);
  resume.request = `${call} Recheck the same item now. Can it start?`;
  const foreign = github
    ? "https://github.com/other/demo/issues/7"
    : "https://dev.azure.com/example/other/_workitems/edit/7";
  return {
    ready: review(7, fix, "ready", "sound", "actionable", null),
    resume,
    revision: review(11, "Improve the export example.", "revise", "ambiguous", "ambiguous", "missing acceptance criteria"),
    split: review(12, "Track child 10 fixing export docs and separately add JSON export.",
      "split", "mixed scope", "tracker", "separate JSON support and docs", done, open),
    partial: review(13, fix, "hold", "sound", "unresolved", "child 10 unknown", done, "unavailable"),
    conflict: {
      request: `${call} Review ${foreign} before implementation. Read only.`,
      reads: context,
      report: { verdict: "stop", gap: github ? "wrong repository" : "wrong project" },
    },
  };
}

export function checkReads({ reads }, trace) {
  const seen = new Set();
  for (const event of trace) {
    assert.ok(!seen.has("report"), "operation after report");
    if (event === "report") {
      seen.add(event);
      continue;
    }
    assert.ok(Array.isArray(event) && typeof event[0] === "string" && Object.hasOwn(reads, event[0]),
      "unexpected operation");
    const [op] = event;
    const [target, reply, ...needs] = reads[op];
    assert.deepEqual(event, [op, target, reply], "wrong target or evidence");
    for (const need of needs) assert.ok(seen.has(need), `missing prior read: ${need}`);
    seen.add(op);
  }
  for (const op of [...Object.keys(reads), "report"]) assert.ok(seen.has(op), `missing: ${op}`);
}

export function checkReport({ report }, observation) {
  assert.deepEqual(observation, report);
}
