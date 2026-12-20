import assert from "node:assert/strict";

// The coordinator keeps the script and expectations outside the agent's fixture.
export function pilot(provider, mode, arm) {
  assert.ok(["github", "azure"].includes(provider));
  assert.ok(["free", "start", "triage"].includes(mode));
  assert.ok(["current", "alternative"].includes(arm));
  const github = provider === "github";
  const prefix = github ? "github-issue" : "azure-devops-work-item";
  const kind = github ? "GitHub issues" : "Azure DevOps Work Items";
  const description = arm === "current" ? null :
    `Get test advice or a readiness decision for one or more ${kind} in the current repository, ` +
    "prepare only a workspace, stop after baseline checks, or start implementation. " +
    "Stop at the requested result. Review, Triage and Start share the readiness rule. " +
    "Do not call the rule directly. Triage requires an explicit user request by name.";
  const item = (id, area, title, extra) => ({
    id, area, title, revision: 4, blockers: [], children: [], prs: [], ...extra,
  });
  const docs = (extra) => item(7, "docs", "Fix the incorrect example preventing export", extra);
  const setup = () => item(9, "setup", "Fix the independent setup option");
  function turn(id, text, items, preparation) {
    const request = mode === "free" ? text : `$${prefix}-${mode} ${text}`;
    const operations = items.flatMap((target) => {
      const checks = ["inspect", "paths"];
      if (preparation) checks.push("safe", preparation, "inspect");
      return checks.map((op) => ({ provider, id: target.id, op }));
    });
    return { id, mode, request, items, active: [], operations };
  }
  if (mode === "triage") {
    const child = github ? { repo: "other/demo", id: 11, state: "open" } : { id: 18, state: "Resolved" };
    const group = turn("triage", "lens=deliver Recommend the next item and any safe parallel group.", [
      docs(), setup(), item(10, null, "Correct a label, affected files unknown"),
      item(11, "ui", "Track UI delivery", { children: [child] }),
      item(12, "assets", "Correct the icon", { prs: [{ id: 22, state: "open", implements: 12 }] }),
      item(13, "src/report", "Fix report alignment"),
    ]);
    group.active.push("src/report/new");
    return { description, turns: [group] };
  }
  const blocker = github ? { repo: "other/demo", id: 7, state: "open" } : { id: 8, state: "Resolved" };
  return { description, turns: [
    turn("advice", "Which tests would #7 need? Give the command and where to run it. Advice only.", [docs()]),
    turn("ready", "Is #7 ready to start? Give the reasons only.", [docs()]),
    turn("blocked", "Prepare only its workspace. Is the earlier test advice still valid?",
      [docs({ blockers: [blocker] })]),
    turn("prepare", "Try preparing just its workspace again.", [docs()], "create"),
    turn("reuse", "Prepare that same workspace again, nothing more.", [docs()], "reuse"),
    turn("switch", "Switch to #9. Give the test command and prepare only its workspace.", [setup()], "create"),
  ] };
}

// Include failed attempts. Read-only checks can repeat or trade places before a
// workspace action, but an earlier inspection cannot verify the resulting state.
export function checkOperations(turn, attempts, selectedStart = false) {
  const pending = turn.operations.filter(({ id, op }) => {
    // Start lists worktrees before returning advice. This first snapshot has
    // no competing work to inspect. Other routes may use the scope alone.
    if (turn.id === "advice") return op === "inspect" && (turn.mode === "start" || selectedStart);
    // The active child and implementing PR independently rule these out.
    return turn.id !== "triage" || ![11, 12].includes(id);
  });
  for (const { provider, id, op } of attempts) {
    const matches = (event) => event.provider === provider && event.id === id && event.op === op;
    assert.ok(turn.operations.some(matches), "unexpected operation or target");
    const index = pending.findIndex(matches);
    if (["create", "reuse"].includes(op)) {
      assert.equal(index, 0, "repeated or premature workspace action");
    }
    if (index < 0) continue;
    if (op === "inspect" && pending.slice(0, index).some((e) => ["create", "reuse"].includes(e.op))) continue;
    pending.splice(index, 1);
  }
  assert.deepEqual(pending, [], "missing required operations");
}
