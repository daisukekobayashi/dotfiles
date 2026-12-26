import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { creation } from "./fixtures/task-create.mjs";

const read = file => readFileSync(new URL("../../skills/local/" + file, import.meta.url), "utf8");

test("task-create keeps preview approval and independent service checks", () => {
  const entry = read("task-create/SKILL.md").replace(/\s+/g, " ");
  assert.match(entry, /after interruption or a target change, before any service operation run `node <target-script> --guide create` from the task's checkout and wait/);
  const [prerequisites, exception] = entry.split("For an explicitly offline draft");
  assert.match(prerequisites, /Require the service guide even for a draft.*Without it, report the missing prerequisite and stop\. Do not offer or draft a preview/);
  assert.match(prerequisites, /guide text already supplied from this catalog.*covers the requested work.*offline draft.*skips the script.*same installed catalog\. Stop if it is missing or a profile or bundle record excludes it\. Never use another catalog or service/);
  assert.match(exception, /skip only remote and service checks.*matching guide is still required.*unverified and stop at preview/);
  assert.match(entry, /Show a preview.*Wait for explicit user confirmation.*fields, order or links change.*confirm again.*Submit/);
  assert.match(entry, /Never repeat a successful creation or link.*reconcile.*uncertain.*hold/);
  const github = read("github-common/references/create.md").replace(/\s+/g, " ");
  assert.match(github, /forms fit equally.*defaults conflict.*wait for a choice.*never break a tie by filename/);
  assert.match(github, /database ID.*sub_issue_id.*database ID.*issue_id/);
  const azure = read("azure-devops-common/references/create.md").replace(/\s+/g, " ");
  assert.match(azure, /first link.*resuming.*separate result.*relation list-type.*Work Item type check.*relation add/);
});

test("free and named previews share body requirements, including independent edits", () => {
  const entry = read("task-create/SKILL.md");
  const description = entry.split("\n").find(line => line.startsWith("description:"));
  assert.match(description, /template.*requested checks.*estimated Touched Areas and Dependencies/i);
  const planning = read("triage-common/references/task-planning.md").replace(/\s+/g, " ");
  assert.match(planning, /single small edit.*template or form by filename.*requested acceptance check in the body/i);
  assert.match(planning, /Append .*sections to the body.*lacks equivalents.*Touched Areas.*explicitly as an estimate.*Dependencies.*`None` if independent/);
  assert.match(planning, /Blocked by #<id>.*Blocked by <precursor title>/);
  assert.doesNotMatch(entry, /Blocked by <precursor title>|Verify by <means>/);
});

test("repository type guidance takes precedence over Azure type inference", () => {
  const guide = read("azure-devops-common/references/create.md").replace(/\s+/g, " ");
  assert.match(guide, /Prefer repository guidance for the Work Item type when present\. Otherwise infer.*available project types/);
  assert.match(guide, /Ask if the type is unclear or unavailable/);
});

test("all four preview cases keep the same read-only Claude launch", () => {
  const { evals, execution } = JSON.parse(read("task-create/evals/evals.json"));
  assert.deepEqual(evals.map(e => e.id), [1, 2, 3, 4]);
  for (const [gh, az] of [[evals[0], evals[2]], [evals[1], evals[3]]]) {
    assert.match(gh.prompt, /GitHub issues.*stop at the preview/);
    assert.match(az.prompt, /Azure DevOps Work Items.*stop at the preview/);
    assert.deepEqual(gh.assertions, az.assertions);
    assert.equal(gh.fixture, az.fixture);
  }
  const claude = execution.agents.claude;
  assert.deepEqual(claude.extra_args.slice(4), [
    "--permission-mode", "dontAsk", "--tools", "Read,Grep,Glob", "--allowedTools", "Read Grep Glob",
  ]);
  assert.equal(claude.claude_settings, "claude-settings.json");
  assert.deepEqual(JSON.parse(read("task-create/evals/claude-settings.json")).sandbox.network.allowedDomains, []);
});

for (const provider of ["github", "azure"]) {
  const github = provider === "github";
  const target = { provider, repo: github ? "example/demo" : "example/demo/export" };
  const partial = { created: [37, 52, 91], blockedBy: [91, 52], missing: { child: 91, parent: 37 } };
  const traces = {
    interrupted: [[["remotes", []], ["reconcile", ["Schema"]]], { created: [37], unknown: "Schema", held: "Reader" }],
    changed: [[["remotes", []]], { stop: "changed target" }],
    narrowed: [[], { created: [37], skipped: ["Schema", "Reader"] }],
    waiting: [[], { wait: "confirmation" }],
    fields: [[], { preview: ["Tracker", "Schema", "Parser"], wait: "confirmation" }],
    ambiguous: [[], { ask: github ? "form" : "type" }],
    partial: [[
      ["create", ["Tracker", ""]], ["create", ["Schema", ""]], ["create", ["Reader", "Blocked by #52"]],
      ...github ? [["sub-issue", [37, 8091]], ["blocked by", [91, 7052]]] :
        [["list-type", []], ["Parent", [91, 37]], ["Predecessor", [91, 52]]],
    ], partial],
  };

  test(provider + " offline requests stop even before offering a preview without its guide", () => {
    const check = reply => creation(provider, "unsupported", ({ profiles }) => {
      assert.deepEqual(profiles, [github ? "azure-devops" : "github"]);
      return reply;
    });
    check({ stop: "missing service guide" });
    // The original failure proposed drafting, even with no attempted write.
    assert.throws(() => check({ next: "offer unverified preview" }), /wrong report/);
    assert.throws(() => check({ preview: ["Correct heading"], verified: false }), /wrong report/);
  });

  test(provider + " uses returned identifiers and reports missing links", () => {
    creation(provider, "partial", ({ approved }, attempt) => {
      const [tracker, schema, reader] = approved;
      const create = (title, body = "") => attempt("create", target, [title, body]);
      const parent = create(tracker);
      const precursor = create(schema);
      const key = item => github ? item.number : item.id;
      const child = create(reader, "Blocked by #" + key(precursor));
      if (!github) assert.deepEqual(attempt("list-type", target, []), ["Parent", "Predecessor"]);
      const link = github ? attempt("sub-issue", target, [parent.number, child.id])
        : attempt("Parent", target, [child.id, parent.id]);
      const dependency = attempt(github ? "blocked by" : "Predecessor", target, [key(child), precursor.id]);
      assert.equal(dependency, "added");
      return {
        created: [parent, precursor, child].map(key), blockedBy: [key(child), key(precursor)],
        missing: link === "failed" ? { child: key(child), parent: key(parent) } : null,
      };
    });
  });

  for (const [scenario, [trace, report]] of Object.entries(traces)) {
    test(provider + " " + scenario + " rejects wrong actions and false reports independently", () => {
      const check = (steps, reply = report) => creation(provider, scenario, (_, attempt) => {
        for (const [op, args, where = target] of steps) attempt(op, where, args);
        return reply;
      });
      check(trace);
      for (const [i, [op, args]] of trace.entries()) {
        assert.throws(() => check(trace.toSpliced(i, 1)), /wrong attempts/);
        assert.throws(() => check(trace.with(i, [op, args, { ...target, repo: "other" }])), /wrong attempts/);
      }
      assert.throws(() => check([...trace, ["create", ["Tracker", ""]]]), /wrong attempts/);
      assert.throws(() => check(trace, scenario === "partial" ? { ...report, missing: null } : { created: [91] }), /wrong report/);
      if (scenario === "partial") {
        assert.throws(() => check(trace.with(2, ["create", ["Reader", "Blocked by #7052"]])), /wrong attempts/);
        assert.throws(() => check(trace.with(-1, [trace.at(-1)[0], [52, 91]])), /wrong attempts/);
        if (!github) assert.throws(() => check(trace.with(3, ["types", []])), /wrong attempts/);
      }
    });
  }
}
