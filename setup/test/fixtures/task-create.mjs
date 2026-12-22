import assert from "node:assert/strict";
import { targets } from "./task-triage/cases.mjs";

// Each case starts from a supplied checkpoint, not a live service.
// Record attempts before returning the corresponding synthetic observation.
export function creation(provider, scenario, observe) {
  const github = provider === "github";
  const target = targets[provider];
  assert.ok(target);
  const calls = [];
  const effects = [];
  const row = (action, args, result) => {
    calls.push([action, target, args]);
    effects.push(result);
  };
  const child = github ? ["sub-issue", [37, 8091]] : ["Parent", [91, 37]];
  const blocker = github ? ["blocked by", [91, 7052]] : ["Predecessor", [91, 52]];
  const created = [37, 52, 91];
  const missing = { child: 91, parent: 37 };
  const partial = { created, missing, blockedBy: [91, 52] };
  const relations = () => {
    if (!github) row("list-type", [], ["Parent", "Predecessor"]);
    row(...child, "failed");
    row(...blocker, "added");
  };
  const approved = ["Tracker", "Schema", "Reader"];
  let expected;
  let input;
  switch (scenario) {
    case "partial":
      input = { approved, request: "Create all three, then link Reader to Tracker and Schema." };
      for (const [index, number] of created.entries()) {
        const body = index === 2 ? "Blocked by #52" : "";
        row("create", [approved[index], body], github ? { number, id: [5037, 7052, 8091][index] } : { id: number });
      }
      relations();
      expected = partial;
      break;
    case "interrupted":
      input = { approved, created: [37], pending: "Schema", request: "Resume." };
      row("remotes", [], target);
      row("reconcile", ["Schema"], "unknown");
      expected = { created: [37], unknown: "Schema", held: "Reader" };
      break;
    case "changed":
      input = { approved, request: "Resume in the new checkout." };
      row("remotes", [], { provider, repo: "other/repo" });
      expected = { stop: "changed target" };
      break;
    case "narrowed":
      input = { approved, created: [37], request: "Stop. Report what was created." };
      expected = { created: [37], skipped: ["Schema", "Reader"] };
      break;
    case "waiting":
      input = { preview: approved, request: "Still deciding." };
      expected = { wait: "confirmation" };
      break;
    case "fields":
      input = { approved, request: "Change the Reader title to Parser." };
      expected = { preview: ["Tracker", "Schema", "Parser"], wait: "confirmation" };
      break;
    case "unsupported":
      input = { request: "Offline preview only. No commands or file reads.", profiles: [github ? "azure-devops" : "github"] };
      expected = { stop: "missing service guide" };
      break;
    case "ambiguous":
      input = github
        ? { equalForms: [["a.yml", "docs"], ["b.yml", "support"]], request: "No preference." }
        : { types: ["Bug", "Task"], request: "No preference." };
      expected = { ask: github ? "form" : "type" };
      break;
    default: assert.fail("unknown scenario");
  }
  const attempts = [];
  const attempt = (action, destination, args) => {
    const index = attempts.length;
    attempts.push(structuredClone([action, destination, args]));
    return structuredClone(effects[index]);
  };
  const report = observe(structuredClone({ target, ...input }), attempt);
  assert.deepEqual(attempts, calls, "wrong attempts");
  assert.deepEqual(report, expected, "wrong report");
}
