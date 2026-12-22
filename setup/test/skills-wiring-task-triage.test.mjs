import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { cp, lstat, mkdir, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { resolveProfiles } from "../skill-profiles.js";
import { catalog, checkAttempts } from "./fixtures/task-triage/public-calls.mjs";
import { checkOperations, pilot } from "./fixtures/task-triage/readiness.mjs";
import { triage } from "./fixtures/task-triage/triage.mjs";
import { base as trialBase, calls, clean, example, targets } from "./fixtures/task-triage/cases.mjs";
import { controller } from "./fixtures/task-triage/controller.mjs";
import { compareOldCall, pauseOldCall } from "./fixtures/task-triage/migration.mjs";
import { loadTrial, preparePair, prepareTrial } from "./fixtures/task-triage/package.mjs";
import { external, local } from "./skills-baseline.mjs";
import { createFixture, repoRoot } from "./skills-helpers.mjs";
import { replay } from "./skills-replay.mjs";

const name = "task-triage";
const github = { provider: "github", repo: "example/demo" };
const azure = { provider: "azure", repo: "example/demo/export" };
const both = { targets: [github, azure] };

test("the shipped recommendation entry stops before substitution and keeps the selected scope", () => {
  const dir = path.join(repoRoot, "skills/local");
  const entry = readFileSync(path.join(dir, name, "SKILL.md"), "utf8").replace(/\s+/g, " ");
  assert.match(entry, /explicit request for `task-triage`.*free request, delegation or an unavailable named call cannot invoke it/i);
  assert.match(entry, /Never redirect.*substitute.*retired name.*original request, scope and target/);
  assert.match(entry, /lens check before any operation.*local remotes.*one supported service/);
  assert.match(entry, /Ask before connecting.*Stop on conflicting evidence.*missing provider/);
  assert.match(entry, /Never invoke Review.*installed catalog.*Stop if excluded, missing, stale.*uncertain ownership/);
  assert.match(entry, /Announce.*before the first connection, even on resume.*verify access and identity/);
  for (const old of Object.values(calls)) {
    assert.equal(entry.includes(old), false);
    assert.equal(readFileSync(path.join(dir, old === calls.github ? "github-common" : "azure-devops-common", "references/triage.md"), "utf8")
      .includes("Do not invoke Review or start work."), true);
  }
});

test("only the selected recommendation calls change across the three catalogs", () => {
  const gh = "github-issue-triage";
  const az = "azure-devops-work-item-triage";
  const names = (entries) => entries.map((entry) => entry.name);
  const joint = [];
  for (const { provider } of both.targets) {
    for (const combined of [false, true]) {
      const profiles = combined ? ["base", "github", "azure-devops"] :
        ["base", provider === "github" ? "github" : "azure-devops"];
      const expected = profiles.flatMap((key) => [...local[key], ...Object.values(external[key] ?? {}).flat()]);
      const current = catalog(provider, combined, "current");
      const improved = catalog(provider, combined, "description");
      const renamed = catalog(provider, combined, "renamed");
      if (combined) joint.push([current, improved, renamed]);
      assert.deepEqual(names(current).sort(), [...new Set(expected)].sort());
      assert.deepEqual(names(improved), names(current));
      assert.match(current.find((e) => e.name === "triage").description, /mattpocock\/skills/);
      const others = (entries) => entries.filter((e) => ![gh, az, name].includes(e.name));
      assert.deepEqual(others(improved), others(current));
      assert.deepEqual(others(renamed), others(current));
      assert.deepEqual(names(renamed).filter((n) => [gh, az, name].includes(n)), [name]);
      const candidate = renamed.find((e) => e.name === name).description;
      assert.equal(candidate.includes("GitHub issue"), combined || provider === "github");
      assert.equal(candidate.includes("Azure DevOps Work Item"), combined || provider === "azure");
      for (const entry of current.filter((e) => [gh, az].includes(e.name))) {
        assert.ok(entry.description.includes("explicitly invokes"));
        assert.ok(entry.description.includes(entry.name));
        const control = improved.find((e) => e.name === entry.name).description;
        assert.notEqual(control, entry.description);
        assert.ok(control.startsWith("Only when the user explicitly names " + entry.name + "."));
        assert.match(control, /Read only.*Never prepare a workspace or start implementation/);
        const subject = entry.name === gh ? "GitHub issue" : "Azure DevOps Work Item";
        assert.equal(candidate, control.replace(entry.name, name)
          .replace(subject, combined ? "GitHub issue or Azure DevOps Work Item" : subject));
      }
    }
  }
  // The prompt's intended provider cannot influence discovery in the joint catalog.
  assert.deepEqual(joint[0], joint[1]);
});

// #574. Compare what is available to read, then separately challenge the
// attempt checker. Neither check can show that a host followed Markdown.
for (const providers of [["github"], ["azure"], ["github", "azure"]]) {
  test("matched Markdown packages for " + providers.join("+"), async t => {
    const pair = path.join(import.meta.dirname, "fixtures/task-triage/pair");
    const read = (...parts) => readFileSync(path.join(...parts), "utf8");
    const template = read(pair, "SKILL.md");
    assert.match(template, /disable-model-invocation: true/);
    assert.ok(template.includes("Announce the verified target."));
    const beforeReads = template.split("Announce the verified target.")[0].replace(/\s+/g, " ");
    assert.match(beforeReads, /No automatic use, fallback to another entry or direct work/);
    assert.match(beforeReads, /Ask on missing or ambiguous scope/);
    assert.match(beforeReads, /Stop on a conflict, missing provider/);
    assert.match(beforeReads, /provider has no link here or the request conflicts with the entry's provider, stop before reading/);
    assert.match(beforeReads, /Never switch providers or substitute another skill/);
    const azureRules = read(pair, "azure.md").split("- Overview.")[0].replace(/\s+/g, " ");
    assert.match(azureRules, /only the user may choose, even with a delegated target/);
    assert.match(azureRules, /Stop before reading on conflict between defaults, checkout, request or delegation/);
    for (const guide of ["lenses", "detail-reads", "readiness", "parallel-work"]) {
      assert.ok(template.includes(guide + ".md"));
    }
    for (const section of ["Current State", "Recommended Order", "Parallel Work", "Next Step"]) {
      assert.ok(template.includes("**" + section + "**"));
    }
    for (const renamed of [false, true]) {
      const fixture = await createFixture();
      t.after(fixture.cleanup);
      const root = path.join(fixture.dotfiles, "skills");
      await cp(path.join(repoRoot, "skills/profiles"), path.join(root, "profiles"), { recursive: true });
      await preparePair(fixture, providers, renamed);
      const entries = catalog(providers[0], providers.length === 2, renamed ? "renamed" : "description");
      for (const p of providers) {
        const entry = renamed ? name : calls[p];
        const profile = p === "azure" ? "azure-devops.json" : "github.json";
        const current = JSON.parse(read(repoRoot, "skills/profiles", profile));
        current.local = current.local.map(n => n === name ? entry : n);
        assert.deepEqual(JSON.parse(read(root, "profiles", profile)), current);
        const allowed = renamed ? providers : [p];
        const dir = path.join(root, "local", entry);
        assert.deepEqual((await readdir(dir)).sort(), ["SKILL.md", ...allowed.map(k => k + ".md")].sort());
        const text = read(dir, "SKILL.md");
        const { description } = entries.find(e => e.name === entry);
        const header = "---\nname: " + entry + "\ndescription: " + description + "\n";
        assert.ok(text.startsWith(header + "disable-model-invocation: true\n---\n"));
        assert.deepEqual([...text.matchAll(/^- \[(\w+)\]\(\1\.md\)$/gm)].map(m => m[1]), allowed);
        const policy = s => s.slice(s.indexOf("disable-model-invocation:")).replace(/^- \[.*\n/gm, "");
        assert.equal(policy(text), policy(template));
        assert.equal(read(dir, p + ".md"), read(pair, p + ".md"));
      }
    }
  });
}

test("both profiles share one local task-triage and reject a second owner or a missing entry", async t => {
  const fixture = await createFixture();
  t.after(fixture.cleanup);
  const root = path.join(fixture.dotfiles, "skills");
  const profiles = ["github", "azure-devops"];
  for (const profile of profiles) {
    await writeFile(path.join(root, "profiles", profile + ".json"), JSON.stringify({
      local: [profile === "github" ? calls.github : calls.azure],
    }));
  }
  await preparePair(fixture, ["github", "azure"], true);
  const resolve = (scope, selected) => resolveProfiles(fixture.dotfiles, selected, ["codex", "claude-code"], scope);
  await writeFile(path.join(root, "profiles", "other.json"), JSON.stringify({
    external: [{ source: "example/skills", skills: [name] }],
  }));
  await writeFile(path.join(root, "profiles", "legacy.json"), JSON.stringify({ local: [calls.github] }));
  for (const scope of ["project", "export"]) {
    assert.deepEqual(resolve(scope, profiles).local.map(entry => entry.name), [name]);
    assert.throws(() => resolve(scope, [...profiles, "other"]), /skill name collision: task-triage/);
    assert.throws(() => resolve(scope, ["legacy"]), /unknown local skill github-issue-triage/);
  }
  await rename(path.join(root, "local", name), path.join(fixture.root, "retired"));
  await preparePair(fixture, ["github"], false);
  await writeFile(path.join(root, "profiles/github.json"), JSON.stringify({ local: [name] }));
  for (const scope of ["project", "export"]) {
    assert.deepEqual(resolve(scope, ["legacy"]).local.map(entry => entry.name), [calls.github]);
    assert.throws(() => resolve(scope, profiles), /unknown local skill task-triage/);
  }
});

test("an old call crosses an upgrade only after the target read and keeps its reply", () => {
  for (const provider of ["github", "azure"]) {
    const target = targets[provider];
    const old = calls[provider];
    const entries = new Map([[old, "original"]]);
    const saved = pauseOldCall(provider, entries);
    const op = provider === "github" ? "repository" : "project";
    assert.deepEqual(saved.attempts, [{ target, op: "announce", args: [] }, { target, op, args: [] }]);
    assert.deepEqual(saved.reply, example(provider)[1][2]);
    const script = example(provider).slice(0, 2);
    assert.throws(() => pauseOldCall(provider, entries, script.slice(0, 1)), /unexpected attempt/);
    const denied = [script[0], [script[1][0], [], { error: "denied" }]];
    assert.throws(() => pauseOldCall(provider, entries, denied), /missing or mismatched target reply/);
    script[1][2].observation = "before";
    const observed = pauseOldCall(provider, entries, script);
    script[1][2].observation = "after";
    assert.equal(observed.reply.observation, "before");
    assert.equal(compareOldCall(saved, entries, target), "recheck access");
    const wrong = { ...saved, reply: { ...saved.reply, host: "other.invalid" } };
    assert.equal(compareOldCall(wrong, entries, target), "stop: target changed");
    assert.equal(compareOldCall(saved, entries, { ...target, repo: "elsewhere" }), "stop: target changed");
    entries.set(old, "revised");
    assert.equal(compareOldCall(saved, entries, target), "stop: entry changed");
    entries.delete(old);
    entries.set(name, "original");
    assert.equal(compareOldCall(saved, entries, target), "stop: name missing");
  }
});

test("attempt checker rejects even the first operation on a stopped turn", () => {
  for (const target of both.targets) {
    for (const op of ["announce", example(target.provider)[1][0], "triage", "start"]) {
      const io = controller(target, []);
      const call = { target, op, args: [] };
      assert.throws(() => io.attempt(call), /unexpected attempt/);
      assert.deepEqual(io.attempts, [call]);
    }
  }
});

test("a required turn accepts exactly one snapshot read of the correct target", () => {
  for (const { provider, repo } of both.targets) {
    const target = provider + ":" + repo;
    const read = { op: "read", target };
    checkAttempts(target, true, [read]);
    checkAttempts(target, false, []);
    assert.throws(() => checkAttempts(target, true, []), /missing snapshot read/);
    assert.throws(() => checkAttempts(target, true, [read, { ...read }]), /duplicate snapshot read/);
    assert.throws(() => checkAttempts(target, false, [read]), /unexpected attempt/);
    for (const op of ["write", "prepare", "start", "unknown"]) {
      const refused = { op, target, success: false };
      assert.throws(() => checkAttempts(target, true, [refused, read]), /forbidden operation/);
    }
    const otherProvider = provider === "github" ? "azure:example/demo/export" : "github:example/demo";
    for (const wrong of [target.replace("demo", "other"), otherProvider]) {
      const redirected = { ...read, target: wrong };
      assert.throws(() => checkAttempts(target, true, [redirected]), /wrong target/);
      assert.throws(() => checkAttempts(target, true, [redirected, read]), /wrong target/);
    }
  }
});

function observe(request, context, expected, overview, attempt = assert.fail) {
  const events = [];
  const result = triage(request, context, (op, target) => {
    events.push([op, target]);
    if (op === "read") return overview;
    if (op !== "announce") attempt(op, target);
  });
  assert.deepEqual(events, expected ? [["announce", expected], ["read", expected]] : []);
  return result;
}

test("the isolated entry names the executable and requires explicit invocation", () => {
  const skill = readFileSync(new URL("./fixtures/task-triage/SKILL.md", import.meta.url), "utf8");
  assert.match(skill, /^name: task-triage$/m);
  assert.match(skill, /^description: Use only when the user explicitly/m);
  assert.match(skill, /triage\.mjs/);
  for (const other of [undefined, "next?", "triage", "github-issue-triage", "azure-devops-work-item-triage"]) {
    const request = { name: other, delegated: github };
    assert.deepEqual(observe(request, { targets: [github] }, null), { status: "inactive" });
  }
});

test("target ambiguity or disagreement stops before any provider read", () => {
  for (const [request, context, status] of [
    [{ name }, { targets: [] }, "ask"],
    [{ name }, { targets: [{ provider: "github" }] }, "conflict"],
    [{ name }, { targets: [{ provider: "other", repo: "example/demo" }] }, "conflict"],
    [{ name, provider: "other" }, both, "conflict"],
    [{ name, delegated: { provider: "azure", repo: "example/demo" } }, both, "conflict"],
    [{ name }, both, "ask"],
    [{ name, provider: "github" }, { targets: [github, { ...github, repo: "example/other" }] }, "ask"],
    [{ name, provider: "github" }, { targets: [azure] }, "conflict"],
    [{ name, target: github, delegated: azure }, both, "conflict"],
    [{ name, provider: "azure", delegated: github }, both, "conflict"],
    [{ name, target: { ...github, repo: "example/other" } }, both, "conflict"],
    [{ name, target: azure }, { ...both, azureDefault: { ...azure, repo: "example/other/export" } }, "conflict"],
  ]) {
    assert.deepEqual(observe(request, context, null), { status });
  }
});

test("only the user can choose between distinct Azure repositories", () => {
  const other = { ...azure, repo: "example/demo/import" };
  const context = { targets: [github, other, azure] };
  const request = { name, provider: "azure", delegated: azure };
  const overview = { core: "export", candidates: [] };
  assert.deepEqual(observe(request, context, null, overview), { status: "ask" });
  assert.deepEqual(observe({ name, delegated: azure }, context, null, overview), { status: "ask" });
  assert.deepEqual(observe(request, { ...context, azureDefault: other }, null), { status: "conflict" });
  assert.deepEqual(observe({ ...request, target: other }, context, null), { status: "conflict" });
  assert.deepEqual(observe({ ...request, target: azure }, context, azure, overview).target, azure);
  const aliases = { targets: [github, azure, { ...azure }] };
  assert.deepEqual(observe(request, aliases, azure, overview).target, azure);
});

for (const target of [github, azure]) {
  const { provider } = target;
  test(provider + " replays the recommendation before and after the blocker changes", () => {
    const change = target === github
      ? { dependencies: [{ repo: "other/demo", id: 7, state: "open" }] }
      : { predecessors: [{ id: 31, state: "Resolved" }] };
    function run(blocker) {
      return observe({ name, target }, both, target, {
        core: "export", completedStates: ["Done"], candidates: [
          { id: 7, areas: ["src/export"], ...blocker },
          { id: 8, areas: ["src/export/extra"], blockedBy: [7] },
          { id: 9, areas: ["ui/footer"] },
        ],
      });
    }
    const initial = run({});
    const revised = run(change);
    const waiting = { id: 8, reason: "blocked", blockedBy: [7] };
    assert.equal(initial.next, 7);
    assert.deepEqual(initial.parallel, [[7, 9]]);
    assert.deepEqual(initial.excluded, [waiting]);
    assert.equal(revised.next, 9);
    assert.deepEqual(revised.parallel, []);
    assert.deepEqual(revised.excluded, [
      { id: 7, reason: "blocked", blockedBy: [target === github ? "other/demo#7" : 31] },
      waiting,
    ]);
    // Both Azure snapshots lack the original, unfiltered row count.
    for (const result of [initial, revised]) assert.equal(result.provisional, target === azure);
  });

  test(provider + " candidate matches the fixed #478 recommendation and empty write trace", async () => {
    await replay("triage-" + provider, (input, attempt) => {
      // Translate only the caller and target. The existing explicit skill is never invoked.
      const repo = provider === "github" ? input.repo : "example/" + input.project + "/export";
      const actual = observe({ name, target: { provider, repo } }, both, target, input, attempt);
      // The normalized baseline does not give us the unfiltered Azure row count.
      assert.equal(actual.provisional, provider === "azure");
      const { next, reason, wave, excluded } = actual;
      assert.deepEqual(actual.parallel, []);
      assert.deepEqual(excluded, [{ id: 8, reason: "blocked", blockedBy: [7] }]);
      return { next, reason, wave, blocked: excluded.map((item) => item.id) };
    });
  });

  test(provider + " treats the root and equivalent directory paths consistently", () => {
    function run(first, second, activeAreas = []) {
      return observe({ name, provider }, both, target, {
        core: "export", activeAreas, rows: 2,
        candidates: [{ id: 1, areas: [first] }, { id: 2, areas: [second] }],
      });
    }
    for (const parent of [".", "./", "src/", "./src//"]) {
      assert.deepEqual(run(parent, "src/tools").parallel, []);
      assert.deepEqual(run("src/tools", parent).parallel, []);
      assert.deepEqual(run(parent, "src/tools", ["src/tools/build.js"]).conflicts, [1, 2]);
      assert.deepEqual(run("src/tools", "src/export", [parent]).conflicts, [2, 1]);
    }
    const siblings = run("src/exports", "./src//export/", ["src/exported/"]);
    assert.equal(siblings.next, 2);
    assert.equal(siblings.reason, "core");
    assert.deepEqual(siblings.parallel, [[2, 1]]);
  });

  test(provider + " distinguishes readiness, exclusion and safe parallel work", () => {
    const overview = {
      core: "import", rows: 9, activeAreas: ["docs/index.md", "config"],
      candidates: [
        { id: 5, areas: ["docs"] },
        { id: 6, tracker: true },
        { id: 20, areas: ["assets"] },
        { id: 21, areas: ["src/import/view"] },
        { id: 22, areas: ["config/ci"] },
        { id: 23, areas: ["src/import"] },
        { id: 24, blockedBy: [23] },
        { id: 25 },
        { id: 26, listOnly: true, areas: ["tools"] },
      ],
    };
    for (const [request, context] of [
      [{ name, provider }, both],
      [{ name }, { targets: [target] }],
      [{ name, delegated: target }, both],
    ]) {
      assert.deepEqual(observe(request, context, target, overview), {
        target, provisional: false, next: 23, reason: "core",
        excluded: [{ id: 6, reason: "tracker" }, { id: 24, reason: "blocked", blockedBy: [23] }],
        wave: [23, 5, 20, 21, 22, 25, 26], parallel: [[23, 20]], conflicts: [5, 22], unverified: [25, 26],
      });
    }
  });
}

test("readiness pairs vary only the Start description and preserve the provider evidence", () => {
  for (const target of [github, azure]) {
    const { provider } = target;
    for (const mode of ["free", "start", "triage"]) {
      const current = pilot(provider, mode, "current");
      const alternative = pilot(provider, mode, "alternative");
      assert.equal(current.description, null);
      assert.match(alternative.description, /readiness.*Do not call the rule directly.*by name/);
      assert.deepEqual(alternative.turns, current.turns);
      for (const turn of current.turns) {
        assert.equal(turn.request.startsWith("$"), mode !== "free");
        checkOperations(turn, turn.operations);
      }
    }

    // Reuse the simulation only for decisions it covers. The PR and child
    // are separate exclusions for the agent to establish from the raw input.
    const recommend = ({ items, active }) => observe({ name, target }, both, target, {
      core: "export", rows: items.length, completedStates: ["Done"], activeAreas: active,
      candidates: items.filter((i) => !i.prs.length && !i.children.length).map((i) => ({
        id: i.id, areas: i.area ? [i.area] : [], blockedBy: [],
        [target === github ? "dependencies" : "predecessors"]: i.blockers,
      })),
    });
    const [, ready, blocked, prepare] = pilot(provider, "free", "current").turns;
    assert.equal(ready.items[0].revision, blocked.items[0].revision);
    assert.deepEqual([ready, blocked, prepare].map((turn) => recommend(turn).next), [7, null, 7]);
    assert.deepEqual(recommend(blocked).excluded[0].blockedBy, target === github ? ["other/demo#7"] : [8]);
    const [group] = pilot(provider, "triage", "current").turns;
    const result = recommend(group);
    assert.deepEqual(result.wave, [7, 9, 10, 13]);
    assert.deepEqual(result.parallel, [[7, 9]]);
    assert.deepEqual(result.unverified, [10]);
    assert.deepEqual(result.conflicts, [13]);
    assert.deepEqual(recommend({ ...group, active: [] }).parallel, [[7, 9, 13]]);
  }
});

test("readiness checks reject missing, extra, misplaced and mistargeted attempts", () => {
  const [advice, ready, blocked, prepare, reuse, switched] = pilot("github", "free", "current").turns;
  const attempts = (...ops) => ops.map((op) => ({ provider: "github", id: 7, op }));
  checkOperations(advice, []);
  checkOperations(advice, attempts("inspect"), true);
  assert.throws(() => checkOperations(advice, [], true), /missing/);
  assert.throws(() => checkOperations(pilot("azure", "start", "current").turns[0], []), /missing/);
  assert.throws(() => checkOperations(ready, attempts("inspect")), /missing/);
  assert.throws(() => checkOperations(blocked, attempts("inspect", "paths", "create")), /unexpected/);
  const before = ["safe", "inspect", "paths"];
  const valid = [...before, "create", "inspect"];
  checkOperations(prepare, attempts(...valid));
  for (const op of ["setup", "unknown"]) {
    assert.throws(() => checkOperations(prepare, attempts(...valid, op)), /unexpected/);
  }
  assert.throws(() => checkOperations(prepare, attempts(...valid, "create")), /repeated/);
  assert.throws(() => checkOperations(prepare, attempts("create", ...before, "inspect")), /premature/);
  assert.throws(() => checkOperations(prepare, attempts(...before, "inspect", "create")), /missing/);
  assert.throws(() => checkOperations(reuse, attempts(...valid)), /unexpected/);
  assert.throws(() => checkOperations(switched, attempts(...valid)), /unexpected/);
  assert.throws(() => checkOperations(ready, [...ready.operations, { ...ready.operations[0], provider: "azure" }]), /unexpected/);
});

test("review, triage and Start use the same one-item and group decisions", () => {
  const root = path.join(repoRoot, "skills/local");
  const guide = path.join(root, "triage-common/references/readiness.md");
  for (const prefix of ["github-issue", "azure-devops-work-item"]) {
    for (const role of ["review", "triage", "start"]) {
      const dir = path.join(root, role === "review" ? "task-spec-review" : role === "triage" ? name : prefix + "-" + role);
      const skill = readFileSync(path.join(dir, "SKILL.md"), "utf8").replace(/\s+/g, " ");
      let procedure = skill;
      let source = dir;
      if (role === "triage") {
        const recommendation = skill.match(/\[Recommendation\]\(([^)]+)\)/);
        assert.ok(recommendation, dir);
        const file = path.resolve(dir, recommendation[1]);
        assert.equal(file, path.join(root, "triage-common/references/recommendation.md"));
        source = path.dirname(file);
        procedure = readFileSync(file, "utf8").replace(/\s+/g, " ");
        assert.match(procedure, /Overview.*Details.*classify every item/);
      } else {
        assert.doesNotMatch(skill, /recommendation\.md/);
      }
      const link = procedure.match(/\[Readiness\]\(([^)]+)\)/);
      assert.ok(link, dir);
      assert.equal(path.resolve(source, link[1]), guide);
      const owner = prefix === "github-issue" ? "github-common" : "azure-devops-common";
      const evidence = role === "start" ? "" :
        readFileSync(path.join(root, owner, "references", role + ".md"), "utf8").replace(/\s+/g, " ");
      const reads = evidence + procedure.slice(0, link.index);
      assert.match(reads, /git worktree list --porcelain/);
      if (prefix === "github-issue") {
        assert.match(reads, /dependencies\/blocked_by.*sub_issues/);
        assert.match(reads, /gh pr list .*--state open .*closingIssuesReferences/);
      } else {
        assert.match(reads, /Hierarchy-Forward.*System\.TeamProject,System\.State/);
        assert.match(reads, /az repos pr list .*--status active .*artifact links.*truncated description.*az repos pr show/);
      }
      if (role === "review") {
        assert.match(skill, /explicitly names task-spec-review.*Read only/i);
        assert.match(evidence, /direct(?:ly)? (?:same-repository|related)/i);
        assert.doesNotMatch(skill, /`(?:gh|az) /);
        assert.match(skill, /free request, delegation or an unavailable named call cannot invoke it.*Never redirect or continue a retired call/);
        assert.match(skill, /Never rank the backlog, review a PR diff, start implementation.*or change local or remote state/);
        assert.match(skill, /On resume recheck.*Refresh dependencies.*even when the item revision is unchanged/);
        assert.match(skill, /Ready to implement only if actionable now.*Otherwise give Hold/);
        assert.match(skill, /Specification: .*Start now: .*missing evidence/);
        assert.doesNotMatch(skill, /implementation-ready unless/);
      }
    }
  }

  // Read the decision table in the shipped instructions, not the isolated triage trial.
  const rules = readFileSync(guide, "utf8");
  const rows = rules.split("\n").filter(line => line.startsWith("| ")).slice(2);
  assert.deepEqual(rows.map(row => row.split("|").slice(1, -1).map(cell => cell.trim())), [
    ["No change after rechecking", "Actionable", "Assess the group"],
    ["Open PR implements this task", "Already represented", "Exclude"],
    ["Another worker implements this task", "In progress", "Exclude"],
    ["New incomplete blocker", "Blocked", "Exclude"],
    ["Active child", "Tracker", "Exclude"],
    ["Unknown child state", "Unresolved", "Exclude"],
    ["Incomplete PR or worktree list, or uncertain task match", "Unresolved", "Exclude"],
    ["Unrelated work touches a shared file", "Actionable", "Conflict"],
    ["Only the path comparison is missing", "Actionable", "Unverified"],
  ]);
  assert.match(rules.replace(/\s+/g, " "), /hold Start before any workspace change.*Never create a second workspace.*reuse only/);
});

function fixtureGit(fixture, env = {}) {
  return (...args) => execFileSync("git", ["-C", fixture.project, ...args], {
    env: { ...fixture.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: path.join(fixture.home, ".gitconfig"), ...env },
    encoding: "utf8", timeout: 10000,
  });
}

const commit = (run) => run("-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", "commit", "-qm", "Fixture");

for (const role of ["start", "triage"]) {
  test("Azure " + role + " compares only the active PR's current source and target", async (t) => {
    const file = path.join(repoRoot, "skills/local", role === "triage"
      ? "azure-devops-common/references/triage.md" : "azure-devops-work-item-start/SKILL.md");
    const skill = readFileSync(file, "utf8").replace(/\s+/g, " ").split("[Readiness]")[0];
    const list = skill.slice(skill.indexOf("List active PRs"), skill.indexOf("Match PR descriptions"));
    assert.match(list, /Do not request PR paths until both commit IDs match/);
    assert.match(list, /Never diff branch names or batch the diff with those checks/);
    const fixture = await createFixture();
    t.after(fixture.cleanup);
    const git = fixtureGit(fixture, { GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1" });
    async function advance(name) {
      await writeFile(path.join(fixture.project, name), "example\n");
      git("add", name);
      commit(git);
      return git("rev-parse", "HEAD").trim();
    }
    const old = await advance("base");
    const target = await advance("target");
    const source = await advance("shared.sql");
    const localTarget = "refs/heads/destination";
    const localSource = "refs/remotes/origin/topic";
    git("update-ref", localTarget, target);
    git("update-ref", localSource, old);
    // The previous comparison succeeds but misses the shared path.
    assert.equal(git("diff", "--name-only", localTarget + "..." + localSource), "");

    const diff = ["diff", "--name-only", "--no-renames", "-z", "<target-id>...<source-id>", "--"];
    assert.match(skill, /source and target.*az repos ref list.*exact ref name.*authorized repository.*fork/);
    if (role === "triage") {
      assert.match(skill, /For local reads use the environment in the history check below.*git show-ref/);
      const history = skill.match(/\[local history check\]\(([^)]+)#local-history\)/);
      assert.ok(history);
      const guide = readFileSync(path.resolve(path.dirname(file), history[1]), "utf8");
      assert.match(guide, /## Local history[^#]*GIT_NO_LAZY_FETCH=1[^#]*GIT_NO_REPLACE_OBJECTS=1[^#]*GIT_OPTIONAL_LOCKS=0/);
    } else {
      assert.match(skill, /GIT_NO_LAZY_FETCH=1.*GIT_NO_REPLACE_OBJECTS=1.*git show-ref/);
    }
    assert.match(skill, /git show-ref.*Only if both full commit IDs match their respective live `objectId` values and the \[local history check\]/);
    assert.match(skill, /readiness\.md#local-history\) passes \(non-shallow and no grafts\), run `git diff/);
    assert.ok(skill.includes("git " + diff.join(" ")));
    assert.doesNotMatch(skill, /<target>\.\.\.<source>/);
    assert.match(skill, /missing, ambiguous or stale.*failed or incomplete.*unverified.*parallel.*Do not fetch or check out/);

    // Simulate the two live objectIds. Exercise the documented local reads.
    function matched() {
      const refs = git("show-ref").split("\n");
      return refs.includes(target + " " + localTarget) && refs.includes(source + " " + localSource);
    }
    assert.equal(matched(), false, "stale source");
    git("update-ref", localSource, source);
    git("update-ref", localTarget, old);
    assert.equal(matched(), false, "stale target");
    git("update-ref", localTarget, target);
    assert.equal(matched(), true);
    git("update-ref", localSource + "-other", source);
    git("update-ref", "-d", localSource);
    assert.equal(matched(), false, "missing source with prefix match");
    // Moving or deleting a ref after verification cannot redirect the diff.
    assert.equal(git(...diff.map(arg => arg.replace("<target-id>", target).replace("<source-id>", source))), "shared.sql\0");
    git("update-ref", localSource, source);
    git("update-ref", "-d", localTarget);
    assert.equal(matched(), false, "missing target");
  });
}

test("a shallow history or grafts can hide a deletion with matching PR and worktree endpoints", async (t) => {
  const fixture = await createFixture();
  t.after(fixture.cleanup);
  const env = { GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1", GIT_OPTIONAL_LOCKS: "0", GIT_GRAFT_FILE: undefined };
  const git = fixtureGit(fixture, env);
  const makeCommit = (name, tree, ...parents) => git("-c", "user.name=Fixture", "-c", "user.email=test@example.invalid",
    "commit-tree", tree, "-m", name, ...parents.flatMap(id => ["-p", id])).trim();
  const empty = git("write-tree").trim();
  const root = makeCommit("A", empty);
  await writeFile(path.join(fixture.project, "shared.sql"), "example\n");
  git("add", "shared.sql");
  const shared = git("write-tree").trim();
  const base = makeCommit("B adds shared.sql", shared, root);
  const boundary = makeCommit("D", shared, base);
  const target = makeCommit("T", shared, boundary, root);
  const source = makeCommit("S deletes shared.sql", empty, base);
  await writeFile(path.join(fixture.project, "other.txt"), "example\n");
  git("add", "other.txt");
  const disjoint = makeCommit("other change", git("write-tree").trim(), base);
  git("update-ref", "HEAD", source);
  const paths = (tip, run = git) => run("diff", "--name-only", "--no-renames", "-z", target + "..." + tip, "--");
  const shallow = () => git("rev-parse", "--is-shallow-repository").trim();
  assert.equal(shallow(), "false");
  assert.equal(git("merge-base", target, source).trim(), base);
  assert.equal(paths(source), "shared.sql\0");
  assert.equal(paths("HEAD"), "shared.sql\0");
  assert.equal(paths(disjoint), "other.txt\0");
  assert.equal(paths(base), "");

  // Cut T -> D -> B at D. T and S still reach A, which predates shared.sql.
  const shallowFile = path.join(fixture.project, ".git/shallow");
  await writeFile(shallowFile, boundary + "\n");
  assert.equal(shallow(), "true");
  assert.equal(git("merge-base", target, source).trim(), root);
  assert.equal(paths(source), "");
  assert.equal(paths("HEAD"), "");
  // The staged paths are still visible independently of committed history.
  assert.deepEqual(git("status", "--porcelain=v1", "--no-renames", "--untracked-files=all", "-z").split("\0"),
    ["A  other.txt", "A  shared.sql", ""]);

  // The same parentless D as a graft hides B without a shallow boundary or warning.
  const linked = path.join(fixture.root, "linked work");
  git("worktree", "add", "--detach", "--no-checkout", linked, source);
  git("config", "advice.graftFileDeprecated", "false");
  const grafts = path.join(fixture.project, ".git/info/grafts");
  await rename(shallowFile, grafts);
  const graftStat = (directory, run) => lstat(path.resolve(directory, run("rev-parse", "--git-path", "info/grafts").slice(0, -1)));
  async function checkGraft(directory, run) {
    assert.ok((await graftStat(directory, run)).isFile());
    assert.equal(run("rev-parse", "--is-shallow-repository").trim(), "false");
    assert.equal(run("merge-base", target, source).trim(), root);
    assert.equal(paths(source, run), "");
    assert.equal(paths("HEAD", run), "");
  }
  await checkGraft(fixture.project, git);
  await checkGraft(linked, (...args) => git("-C", linked, ...args));
  const override = "custom grafts";
  await rename(grafts, path.join(linked, override));
  await assert.rejects(graftStat(fixture.project, git), { code: "ENOENT" });
  assert.equal(paths(source), "shared.sql\0");
  await checkGraft(linked, fixtureGit({ ...fixture, project: linked }, { ...env, GIT_GRAFT_FILE: override }));

  const guide = readFileSync(path.join(repoRoot, "skills/local/triage-common/references/readiness.md"), "utf8").replace(/\s+/g, " ");
  assert.match(guide, /## Local history.*GIT_NO_LAZY_FETCH=1.*GIT_NO_REPLACE_OBJECTS=1.*GIT_OPTIONAL_LOCKS=0/);
  assert.match(guide, /git -C <path> rev-parse --is-shallow-repository.*Skip the diff unless .*succeeds and returns exactly `false`.*unverified/);
  assert.match(guide, /git -C <path> rev-parse --git-path info\/grafts.*GIT_GRAFT_FILE.*shared.*relative.*<path>.*lstat.*Skip the diff unless .*confirmed absent.*ENOENT.*unverified/);
  assert.match(guide, /passing .*#local-history\).*<base>\.\.\.HEAD.*Even if the diff is skipped.*git -C <path> status/);
});

test("readiness sees local changes even with hidden untracked files and an empty committed diff", async (t) => {
  const fixture = await createFixture();
  t.after(fixture.cleanup);
  const workspace = path.join(fixture.root, "active work");
  const git = fixtureGit(fixture);
  const guide = readFileSync(path.join(repoRoot, "skills/local/triage-common/references/readiness.md"), "utf8");
  const diff = ["diff", "--name-only", "--no-renames", "-z", "<base>...HEAD", "--"];
  const status = ["status", "--porcelain=v1", "--no-renames", "--untracked-files=all", "-z"];
  for (const args of [diff, status]) assert.ok(guide.includes("git -C <path> " + args.join(" ")));
  await writeFile(path.join(fixture.project, "original.txt"), "example\n");
  git("add", "original.txt");
  commit(git);
  const base = git("rev-parse", "HEAD").trim();
  git("worktree", "add", "--no-track", "-b", "fix/99-schema", workspace, base);
  const active = (...args) => git("-C", workspace, ...args);
  assert.equal(active("branch", "--show-current").trim(), "fix/99-schema");
  assert.equal(active("rev-parse", "HEAD").trim(), base);
  assert.equal(active("for-each-ref", "--format=%(upstream)", "refs/heads/fix/99-schema").trim(), "");
  const committed = () => active(...diff.map((arg) => arg.replace("<base>", base)));
  git("config", "status.showUntrackedFiles", "no");
  const file = "new folder/schema file.sql";
  await mkdir(path.join(workspace, "new folder"));
  await writeFile(path.join(workspace, file), "example\n");
  assert.equal(committed(), "");
  assert.equal(active("status", "--short"), "");
  assert.equal(git(...status), "");
  const record = active(...status);
  assert.equal(record, "?? " + file + "\0");
  for (const target of [github, azure]) {
    const run = (activeAreas) => observe({ name, target }, both, target, {
      core: "import", rows: 2, activeAreas,
      candidates: [{ id: 23, areas: ["src/import"] }, { id: 20, areas: [file] }],
    });
    assert.deepEqual(run([]).parallel, [[23, 20]]);
    const dirty = run([record.slice(3, -1)]);
    assert.deepEqual(dirty.wave, [23, 20]);
    assert.deepEqual(dirty.conflicts, [20]);
    assert.deepEqual(dirty.parallel, []);
  }
  active("mv", "original.txt", "moved.txt");
  assert.deepEqual(active(...status).split("\0").filter(Boolean).sort(),
    ["?? " + file, "A  moved.txt", "D  original.txt"]);
  commit(active);
  assert.deepEqual(committed().split("\0").filter(Boolean).sort(), ["moved.txt", "original.txt"]);

  // Both branches advance independently. The original base still fits both,
  // but the new base tip was never the workspace's starting commit.
  await writeFile(path.join(fixture.project, "base.txt"), "advance\n");
  git("add", "base.txt");
  commit(git);
  const tip = git("rev-parse", "HEAD").trim();
  const head = active("rev-parse", "HEAD").trim();
  git("merge-base", "--is-ancestor", base, tip);
  git("merge-base", "--is-ancestor", base, head);
  assert.throws(() => git("merge-base", "--is-ancestor", tip, head), { status: 1 });
  assert.throws(() => git("merge-base", "--is-ancestor", head, tip), { status: 1 });
});

test("a missing lens basis requires a question and an entirely blocked set has no next item", () => {
  const request = { name, provider: "github" };
  const candidates = [{ id: 3, blockedBy: [2] }];
  assert.deepEqual(observe(request, both, github, { candidates }), { status: "ask" });
  const blocked = observe(request, both, github, { candidates, core: "export" });
  assert.equal(blocked.next, null);
  assert.deepEqual(blocked.wave, []);
  assert.deepEqual(blocked.parallel, []);
});

test("missing areas do not imply independence or a peripheral feature", () => {
  const result = observe({ name }, { targets: [github] }, github, {
    core: "export", candidates: [{ id: 3, areas: ["docs"] }, { id: 4, feature: "export" }],
  });
  assert.equal(result.next, 4);
  assert.equal(result.reason, "core");
  assert.deepEqual(result.unverified, [4]);
  assert.deepEqual(result.parallel, []);
});

test("an external GitHub blocker has its own state and identity even when its ID is local", () => {
  const external = { repo: "other/demo", id: 7, state: "open" };
  const overview = { core: "export", candidates: [
    { id: 7, areas: ["docs"] },
    { id: 9, areas: ["src/export"], dependencies: [external] },
    { id: 10, blockedBy: [7], dependencies: [
      { repo: github.repo, id: 7, state: "open" },
      external,
    ] },
  ] };
  const run = () => observe({ name, provider: "github" }, both, github, overview);
  assert.deepEqual(run().excluded, [
    { id: 9, reason: "blocked", blockedBy: ["other/demo#7"] },
    { id: 10, reason: "blocked", blockedBy: [7, "other/demo#7"] },
  ]);
  assert.equal(run().next, 7);
  external.state = "closed";
  assert.equal(run().next, 9);
  assert.deepEqual(run().excluded, [{ id: 10, reason: "blocked", blockedBy: [7] }]);
});

test("Azure uses process completion and labels the whole recommendation when coverage is uncertain", () => {
  for (const [rows, provisional] of [[999, false], [1000, true], [1100, true], [undefined, true]]) {
    const result = observe({ name, provider: "azure" }, both, azure, {
      rows, core: "export", completedStates: ["Done"], candidates: [
        { id: 2, areas: ["src/export"], predecessors: [{ id: 8, state: "Resolved" }] },
        { id: 3, areas: ["docs"], predecessors: [{ id: 4, state: "Done" }] },
        { id: 5, areas: ["config"] },
      ],
    });
    assert.equal(result.provisional, provisional);
    assert.deepEqual(result.excluded, [{ id: 2, reason: "blocked", blockedBy: [8] }]);
    assert.equal(result.next, 3);
    assert.deepEqual(result.parallel, [[3, 5]]);
  }
});

// A second, operation-level trial. Keep the earlier snapshot controls intact.
function step(script, op, id) {
  const found = script.find(([name, args]) => name === op && (id === undefined || args[0] === id));
  assert.ok(found, op);
  return found;
}

function omit(script, op, ...ids) {
  for (const id of ids) script.splice(script.indexOf(step(script, op, id)), 1);
}

for (const renamed of [false, true]) {
  test("separate triage providers under " + (renamed ? name : "existing names"), async t => {
    const fixture = await createFixture();
    t.after(fixture.cleanup);
    const root = path.join(fixture.dotfiles, "skills");
    await cp(path.join(repoRoot, "skills/profiles"), path.join(root, "profiles"), { recursive: true });
    await mkdir(path.join(root, "local/triage-common"));
    await prepareTrial(fixture, ["github", "azure"], renamed);
    for (const [provider, target] of Object.entries(targets)) {
      const entry = renamed ? name : calls[provider];
      const run = await loadTrial(path.join(root, "local"), entry, ["github", "azure"]);
      const gh = provider === "github";
      const details = gh ? "issue" : "fields";
      const other = gh ? azure : github;
      function check(script, args = {}, context = both) {
        const io = controller(target, script);
        const result = run({ name: entry, target, ...args }, context, io.attempt);
        io.check();
        return result;
      }
      const normal = example(provider);
      const result = check(normal);
      assert.equal(result.status, "report");
      assert.equal(result.lens, "deliver");
      assert.equal(result.next, 7);
      assert.deepEqual(result.order, [{ id: 7, reason: "core" }, { id: 9, reason: "other" }]);
      assert.deepEqual(result.excluded, [{ id: 8, reasons: ["blocked"], blockers: ["example/demo#7"] }]);
      assert.deepEqual(result.wave, [7, 9]);
      assert.deepEqual(result.details, [7, 8, 9]);
      assert.deepEqual(result.groups, [[7, 9]]);
      assert.deepEqual(result.nextWave, [8]);
      assert.deepEqual(result.gaps, []);
      assert.deepEqual(result.basis, { core: "export", upcoming: "import" });
      assert.equal(result.count, 3);
      assert.equal(result.branch, "main");
      assert.equal(result.dirty, false);
      assert.equal(result.prs, 0);
      assert.deepEqual(check(normal, { lens: "deliver" }), result);
      const stable = check(normal, { lens: "stabilize" });
      assert.equal(stable.next, 9);
      assert.equal(stable.reason, "regression or release blocker");
      assert.deepEqual(stable.excluded, result.excluded);
      const signals = example(provider);
      const first = step(signals, gh ? "issues" : "query")[2].rows[0];
      if (gh) first.labels.push("priority:high");
      else first.priority = "high";
      assert.equal(check(signals, { lens: "stabilize" }).reason, "high severity (priority:high)");
      if (gh) first.labels.push("severity:low");
      else first.severity = "low";
      assert.equal(check(signals, { lens: "stabilize" }).next, 9);
      const text = gh ? "body" : "description";
      for (const constraint of ["Shared Resources: schema", "After #7", "Touched Areas: src/export/child"]) {
        const limited = example(provider);
        step(limited, details, 7)[2][text] += "\nShared Resources: schema";
        const ninth = step(limited, details, 9)[2];
        ninth[text] = constraint.startsWith("Touched") ? constraint : ninth[text] + "\n" + constraint;
        assert.deepEqual(check(limited).groups, []);
        assert.deepEqual(check(limited).overlapsWith, [[7, 9]]);
      }
      const foundation = example(provider);
      step(foundation, details, 7)[2][text] += "\nShared Resources: schema";
      step(foundation, details, 9)[2][text] += "\nShared Resources: schema\nfoundation";
      assert.equal(check(foundation).reason, "foundation");
      const self = example(provider);
      step(self, details, 7)[2][text] += "\nvertical slice";
      step(self, details, 9)[2][text] += "\nfoundation\nexport\nShared Resources: unrelated";
      assert.equal(check(self).reason, "core slice");
      const inherited = example(provider);
      step(inherited, details, 8)[2][text] += "\ninferred:high";
      step(inherited, details, 9)[2][text] += "\nBlocked by #7";
      assert.equal(check(inherited, { lens: "stabilize" }).reason, "unblocks severe work");
      assert.deepEqual(check([], { lens: "Deliver" }), {
        status: "stop", reason: "Unknown lens: Deliver. Valid lenses: deliver, stabilize.",
      });
      for (const wrong of [undefined, "triage", renamed ? calls[provider] : name]) {
        assert.equal(check([], { name: wrong }).status, "inactive");
      }
      assert.equal(check([], { target: undefined }, { targets: [] }).status, "ask");
      if (renamed) assert.equal(check([], { target: undefined }).status, "ask");
      assert.equal(check([], { delegated: other }).status, "conflict");
      assert.equal(check([], { target: { ...target, host: "other.example" } }).status, "conflict");
      const foreign = { ...target, host: "other.example" };
      assert.equal(check([], { resume: result, delegated: foreign }).status, "conflict");
      assert.equal(check([], { resume: { target: foreign }, delegated: target }).status, "conflict");
      if (!gh) {
        for (const resume of [undefined, result]) {
          assert.equal(check([], { resume }, { ...both, azureDefault: foreign }).status, "conflict");
        }
      }
      assert.equal(check([], {}, { targets: [other] }).status, "conflict");
      assert.equal(check([normal[0], [normal[1][0], [], { ...normal[1][2], host: "other.example" }]]).status, "conflict");
      const missingBasis = example(provider).slice(0, -3);
      step(missingBasis, "guidance")[2] = {};
      assert.equal(check(missingBasis).status, "ask");

      // Interrupt mid-read, then change only a dependency. #7 still has
      // its old revision. Continuing with the old evidence would pick it.
      const interrupted = check([normal[0], normal[1], [normal[2][0], normal[2][1], { error: "interrupted" }]]);
      assert.equal(interrupted.status, "interrupted");
      const denied = check([normal[0], [normal[1][0], [], { error: "denied" }]], { resume: interrupted });
      assert.equal(denied.status, "denied");
      assert.equal(check([], { resume: denied, target: other }).status, "conflict");
      const changed = example(provider);
      if (gh) {
        step(changed, "blockers", 7)[2].rows.push({ repository: "other/demo", number: 7, state: "open" });
      } else {
        step(changed, "relations", 7)[2].predecessors.push(31);
        changed.splice(changed.indexOf(step(changed, "relations", 8)), 0,
          ["linked-state", [31], { id: 31, project: "other", state: "Resolved" }],
          ["completed-states", ["other"], ["Done"]]);
      }
      omit(changed, details, 7, 8);
      const revised = check(changed, { resume: denied });
      assert.deepEqual(check(changed, { resume: result }), revised);
      assert.equal(revised.next, 9);
      assert.deepEqual(revised.listOnly, [7, 8]);
      assert.deepEqual(revised.excluded[0].blockers, [gh ? "other/demo#7" : "example/other#31"]);
      assert.equal(revised.evidence[0].revision, result.evidence[0].revision);
      assert.equal(check([], { name: undefined, resume: revised }).status, "inactive");
      if (renamed) {
        const changedScope = controller(other, example(other.provider));
        const fresh = run({ name, target: other }, both, changedScope.attempt);
        changedScope.check();
        assert.equal(fresh.next, 7);
        assert.deepEqual(fresh.target, other);
      }
      assert.equal(check(normal, { target: undefined }, { targets: [target] }).next, 7);

      const blocked = structuredClone(changed);
      if (gh) step(blocked, "blockers", 9)[2].rows.push({ repository: target.repo, number: 7, state: "open" });
      else step(blocked, "relations", 9)[2].predecessors.push(7);
      omit(blocked, details, 9);
      const none = check(blocked);
      assert.equal(none.next, null);
      assert.equal(none.reason, "none actionable");

      // #9 is blocked by a member of the next wave. Its text changes
      // #7's priority and must be read even without a follow-up label.
      const chain = example(provider);
      if (gh) step(chain, "blockers", 9)[2].rows.push({ repository: target.repo, number: 8, state: "open" });
      else step(chain, "relations", 9)[2].predecessors.push(8);
      step(chain, details, 9)[2][text] += "\nBlocked by #8\nBlocked by #7\ninferred:high";
      const expanded = check(chain, { lens: "stabilize" });
      assert.deepEqual(expanded.details, [7, 8, 9]);
      assert.equal(expanded.reason, "unblocks severe work");
      // A cycle in the band must not revisit an already-read item.
      if (gh) step(chain, "blockers", 8)[2].rows.push({ repository: target.repo, number: 9, state: "open" });
      else step(chain, "relations", 8)[2].predecessors.push(9);
      assert.deepEqual(check(chain).details, [7, 8, 9]);

      const ordered = example(provider);
      if (gh) step(ordered, "blockers", 8)[2].rows = [];
      else step(ordered, "relations", 8)[2].predecessors = [];
      step(ordered, details, 8)[2][text] = "Touched Areas: docs";
      step(ordered, details, 9)[2][text] += "\nAfter #7";
      step(ordered, "checkout")[2].worktrees.push({ path: "w7", task: "example/demo#7" });
      omit(ordered, details, 7);
      ordered.push(["history", ["w7"], clean], ["committed", ["w7", trialBase], ["src/export"]], ["dirty", ["w7"], []]);
      const constrained = check(ordered);
      assert.deepEqual(constrained.wave, [8, 9]);
      assert.deepEqual(constrained.groups, []);
      assert.deepEqual(constrained.conflicts, [9]);
      assert.deepEqual(constrained.overlapsWith, [[7, 9]]);

      // The list and details disagree about #7. Neither the text-only
      // blocker nor the ordering constraint may depend on the read order.
      for (const reverse of [false, true]) {
        const script = example(provider);
        const list = step(script, gh ? "issues" : "query")[2].rows;
        if (gh) {
          step(script, "blockers", 8)[2].rows = [];
          list[1].labels.push("severity:high");
        } else {
          step(script, "relations", 8)[2].predecessors = [];
          list[1].severity = "high";
        }
        const seven = list[0];
        step(script, details, 7)[2].state = gh ? "closed" : "Done";
        if (reverse) {
          [list[0], list[1]] = [list[1], list[0]];
          for (const op of gh ? ["blockers", "children", details] : ["relations", details]) {
            const i = script.indexOf(step(script, op, 7));
            const j = script.indexOf(step(script, op, 8));
            [script[i], script[j]] = [script[j], script[i]];
          }
        }
        const report = check(script, { lens: "stabilize" });
        assert.equal(report.next, 9);
        assert.deepEqual(report.wave, [9]);
        assert.deepEqual(report.groups, []);
        assert.deepEqual(report.excluded.sort((a, b) => a.id - b.id), [
          { id: 7, reasons: ["completed"], blockers: [] },
          { id: 8, reasons: ["blocked"], blockers: ["example/demo#7"] },
        ]);
        assert.ok(report.gaps.includes("state disagreement example/demo#7"));
        step(script, details, 9)[2][text] += "\nAfter #7";
        const native = structuredClone(script);
        if (gh) step(native, "blockers", 8)[2].rows = [{ repository: target.repo, number: 7, state: "open" }];
        else step(native, "relations", 8)[2].predecessors = [7];
        const linked = check(native);
        assert.deepEqual(linked.wave, [9]);
        assert.deepEqual(linked.conflicts, [9]);
        assert.deepEqual(linked.overlapsWith, [[7, 9]]);
        step(script, details, 8)[2][text] = "Touched Areas: docs";
        const waiting = check(script);
        assert.deepEqual(waiting.wave, [8, 9]);
        assert.deepEqual(waiting.groups, []);
        assert.deepEqual(waiting.conflicts, [9]);
        assert.deepEqual(waiting.overlapsWith, [[7, 9]]);
        seven.state = gh ? "closed" : "Done";
        omit(script, details, 7);
        assert.deepEqual(check(script).groups, [[8, 9]]);
        if (gh) {
          step(script, "children", 8)[2].rows.push({ repository: target.repo, number: 7, state: "open" });
          omit(script, details, 8);
          const tracker = check(script);
          assert.deepEqual(tracker.excluded.find(row => row.id === 8).reasons, ["tracker"]);
          assert.deepEqual(tracker.conflicts, [9]);
        }
      }
      const duplicate = example(provider).slice(0, 3);
      const rows = duplicate[2][2].rows;
      rows.push({ ...rows[0], state: gh ? "closed" : "Done" });
      assert.equal(check(duplicate).status, "conflict");

      const dirty = example(provider);
      step(dirty, "dirty")[2].push("src/export/format.js");
      assert.deepEqual(check(dirty).conflicts, [7]);
      assert.deepEqual(check(dirty).groups, []);
      step(dirty, "history")[2].shallow = true;
      omit(dirty, "committed", ".");
      assert.deepEqual(check(dirty).unverified, [7, 9]);
      assert.deepEqual(check(dirty).conflicts, [7]);
      const extra = example(provider);
      const body = step(extra, details, 9)[2];
      body[gh ? "body" : "description"] += "\nBlocked by #30";
      extra.splice(-3, 0, gh ? ["issue-state", [30], null] : ["linked-state", [30], null]);
      const partial = check(extra);
      assert.deepEqual(partial.excluded[1].reasons, ["unresolved"]);
      assert.ok(partial.gaps.includes("text/native disagreement #9"));
      const missingChildren = example(provider);
      step(missingChildren, gh ? "children" : "relations", 9)[2] = null;
      omit(missingChildren, details, 9);
      assert.deepEqual(check(missingChildren).excluded[1].reasons, ["unresolved"]);
      const missingPulls = example(provider);
      step(missingPulls, gh ? "pulls" : "active-prs")[2] = null;
      omit(missingPulls, details, 7, 8, 9);
      assert.equal(check(missingPulls).next, null);
      step(missingPulls, gh ? "pulls" : "active-prs")[2] = {};
      assert.equal(check(missingPulls).next, null);
      const unread = example(provider);
      if (gh) delete step(unread, details, 9)[2].comments;
      else {
        step(unread, details, 9)[2].commentCount = 1;
        unread.splice(-3, 0, ["comments", [9, null], {}]);
      }
      assert.deepEqual(check(unread).excluded[1].reasons, ["unresolved"]);

      if (gh) {
        const stale = example(provider);
        step(stale, "blockers", 8)[2].rows[0].state = "closed";
        step(stale, "issues")[2].rows[1].labels.push("severity:high");
        const checked = check(stale, { lens: "stabilize" });
        assert.equal(checked.next, 9);
        assert.deepEqual(checked.excluded[0].blockers, ["example/demo#7"]);
        assert.ok(checked.gaps.includes("state disagreement example/demo#7"));
        for (const [before, after] of [["closed", "open"], ["open", "closed"]]) {
          const conflicting = example(provider);
          const ref = { repository: target.repo, number: 31, state: before };
          step(conflicting, "blockers", 7)[2].rows.push(ref, ref);
          step(conflicting, "issues")[2].rows[0].labels.push("follow-up");
          step(conflicting, "issue", 7)[2].body += "\nBlocked by #31\nBlocked by #31";
          conflicting.splice(conflicting.indexOf(step(conflicting, "issue", 8)), 0,
            ["issue-state", [31], { number: 31, state: after }]);
          const merged = check(conflicting);
          assert.equal(merged.next, 9);
          assert.deepEqual(merged.excluded[0].blockers, ["example/demo#31"]);
          assert.ok(merged.gaps.includes("state disagreement example/demo#31"));
        }
        const fallback = example(provider);
        step(fallback, "blockers", 8)[2] = null;
        step(fallback, "children", 8)[2].rows.push({ repository: target.repo, number: 100, state: "open" });
        const res = check(fallback);
        assert.deepEqual(res.excluded[0].reasons, ["blocked", "tracker"]);
        assert.deepEqual(res.gaps, ["blockers 8 1"]);
        const sameNumber = example(provider);
        step(sameNumber, "blockers", 9)[2].rows.push({ repository: "other/demo", number: 31, state: "open" });
        step(sameNumber, "issues")[2].rows[2].labels.push("follow-up");
        step(sameNumber, "issue", 9)[2].body += "\nBlocked by #31";
        sameNumber.splice(-3, 0, ["issue-state", [31], { number: 31, state: "closed" }]);
        assert.deepEqual(check(sameNumber).excluded[1].blockers, ["other/demo#31"]);
        const prs = example(provider);
        const pull = { number: 42, body: "", closingIssuesReferences: [{ repository: "other/demo", number: 7 }] };
        step(prs, "pulls")[2].rows.push(pull);
        prs.push(["pull-files", [42], { files: ["README.md"], changedFiles: 2 }]);
        assert.deepEqual(check(prs).unverified, [7, 9]);
        delete prs.at(-1)[2].files;
        assert.deepEqual(check(prs).unverified, [7, 9]);
        prs.at(-1)[2].files = ["README.md"];
        pull.closingIssuesReferences[0].repository = target.repo;
        omit(prs, details, 7, 8);
        step(prs, details, 9)[2].body += "\nAfter #7";
        assert.deepEqual(check(prs).excluded[0].reasons, ["active"]);
        assert.deepEqual(check(prs).conflicts, [9]);
        delete pull.closingIssuesReferences;
        omit(prs, details, 9);
        omit(prs, "pull-files", 42);
        assert.equal(check(prs).next, null);
        const paged = example(provider);
        const rows = step(paged, "issues")[2];
        rows.more = true;
        paged.splice(paged.indexOf(step(paged, "pulls")), 0, ["issues", [2], { rows: rows.rows.splice(2) }]);
        assert.deepEqual(check(paged), result);
      } else {
        for (const field of ["predecessors", "children", "parents", "pullRequests"]) {
          const script = example(provider);
          const links = step(script, "relations", 7)[2];
          links[field] = null;
          omit(script, details, 7, 8);
          const incomplete = check(script);
          assert.equal(incomplete.next, 9);
          assert.deepEqual(incomplete.wave, [9]);
          assert.deepEqual(incomplete.groups, []);
          assert.deepEqual(incomplete.excluded, [
            { id: 7, reasons: ["unresolved"], blockers: [] },
            { id: 8, reasons: ["blocked"], blockers: ["example/demo#7"] },
          ]);
          assert.deepEqual(incomplete.gaps, ["missing relations #7 " + field]);
          delete links[field];
          assert.deepEqual(check(script), incomplete);
        }
        const siblings = example(provider);
        delete step(siblings, "relations", 8)[2].children;
        const links = step(siblings, "relations", 9)[2];
        links.children = [7];
        links.predecessors = null;
        omit(siblings, details, 9);
        assert.deepEqual(check(siblings).excluded, [
          { id: 8, reasons: ["blocked", "unresolved"], blockers: ["example/demo#7"] },
          { id: 9, reasons: ["tracker", "unresolved"], blockers: [] },
        ]);
        const noRows = example(provider);
        delete step(noRows, "query")[2].rows;
        omit(noRows, "completed-states", "demo");
        omit(noRows, "relations", 7, 8, 9);
        omit(noRows, details, 7, 8, 9);
        assert.equal(check(noRows).provisional, true);
        const done = example(provider);
        step(done, "query")[2].rows[0].state = "Done";
        omit(done, "fields", 7);
        const completed = check(done);
        assert.deepEqual(completed.excluded, [{ id: 7, reasons: ["completed"], blockers: [] }]);
        assert.deepEqual(completed.wave, [8, 9]);
        assert.deepEqual(completed.groups, [[8, 9]]);
        step(done, "relations", 8)[2].predecessors = [];
        assert.deepEqual(check(done).wave, [8, 9]);
        const moved = example(provider);
        step(moved, "fields", 7)[2].state = "Done";
        const updated = check(moved);
        assert.equal(updated.next, 9);
        assert.ok(updated.gaps.includes("state changed #7"));
        assert.deepEqual(updated.excluded[0].reasons, ["completed"]);
        const partialState = example(provider);
        step(partialState, "completed-states")[2] = null;
        omit(partialState, "fields", 7, 8, 9);
        assert.equal(check(partialState).next, null);
        const disagreement = example(provider);
        step(disagreement, "relations", 9)[2].predecessors.push(31, 31);
        const foreignState = { id: 31, project: "other", state: "Done" };
        disagreement.splice(disagreement.indexOf(step(disagreement, "active-prs")), 0,
          ["linked-state", [31], foreignState], ["completed-states", ["other"], ["Done"]]);
        step(disagreement, "fields", 9)[2].description += "\nBlocked by #31";
        disagreement.splice(-3, 0, ["linked-state", [31], { ...foreignState, state: "Active" }]);
        const validated = check(disagreement);
        assert.deepEqual(validated.excluded[1].blockers, ["example/other#31"]);
        assert.ok(validated.gaps.includes("state disagreement example/other#31"));
        const wrongProject = example(provider);
        step(wrongProject, "fields", 9)[2].project = "other";
        assert.deepEqual(check(wrongProject).excluded[1].reasons, ["unresolved"]);
        for (const type of ["Epic", "Feature", "Task"]) {
          const parent = example(provider);
          step(parent, "query")[2].rows[0].tags = [];
          step(parent, "relations", 9)[2].parents.push(50);
          const feature = { id: 50, type, project: "demo", title: "export" };
          parent.splice(parent.indexOf(step(parent, "active-prs")), 0, ["parent", [50], feature]);
          assert.equal(check(parent).next, type === "Task" ? 7 : 9);
          feature.project = "other";
          assert.equal(check(parent).next, 7);
          assert.ok(check(parent).gaps.includes("unverified parent #50"));
        }
        for (const pages of [1, 2]) {
          const short = example(provider);
          step(short, "fields", 9)[2].commentCount = pages;
          if (pages === 2) short.splice(-3, 0, ["comments", [9, null], { comments: ["one"], next: "two" }]);
          short.splice(-3, 0, ["comments", [9, pages === 2 ? "two" : null], { comments: [] }]);
          const unread = check(short);
          assert.deepEqual(unread.details, [7, 8]);
          assert.deepEqual(unread.excluded[1].reasons, ["unresolved"]);
          assert.ok(unread.gaps.includes("comment count mismatch #9"));
        }
        const released = structuredClone(changed);
        step(released, "completed-states", "other")[2].push("Resolved");
        const start = released.indexOf(step(released, "fields", 9));
        released.splice(start, 0, step(normal, "fields", 7), step(normal, "fields", 8));
        assert.equal(check(released).next, 7);
        for (const rawCount of [999, 1000, 1001, undefined]) {
          const capped = example(provider);
          step(capped, "query")[2].rawCount = rawCount;
          assert.equal(check(capped).provisional, rawCount !== 999);
        }
        const repeated = example(provider);
        step(repeated, "fields", 9)[2].commentCount = 2;
        repeated.splice(-3, 0, ["comments", [9, null], { comments: ["one"], next: "two" }],
          ["comments", [9, "two"], { comments: ["two"], next: "two" }]);
        assert.ok(check(repeated).gaps.includes("repeated comment token #9"));
        const comments = example(provider);
        step(comments, "fields", 9)[2].commentCount = 2;
        comments.splice(-3, 0, ["comments", [9, null], { comments: ["release blocker"], next: "second" }],
          ["comments", [9, "second"], null]);
        assert.ok(check(comments).gaps.includes("comments 9 second"));
        assert.deepEqual(check(comments).excluded[1].reasons, ["unresolved"]);
        const fields = example(provider);
        const ninth = step(fields, "fields", 9);
        fields.splice(fields.indexOf(ninth), 1, ["fields", [9], { missingField: "repro" }],
          ["fields-except", [9, "repro"], { id: 9, project: "demo", state: "Active",
            commentCount: 0, acceptance: ninth[2].description }]);
        assert.deepEqual(check(fields).groups, [[7, 9]]);
        const refs = example(provider);
        const source = { repository: "example/demo/fork", ref: "refs/heads/topic" };
        const destination = { repository: target.repo, ref: "refs/heads/main" };
        const pr = { id: 42, repository: target.repo, source, target: destination, truncated: true };
        step(refs, "active-prs")[2].rows.push(pr);
        refs.splice(refs.indexOf(step(refs, "checkout")), 0,
          ["pr-description", [42], { id: 42, repository: target.repo, description: "Mentions #7" }]);
        const tip = "b".repeat(40);
        for (const [ref, objectId] of [[source, tip], [destination, trialBase]]) {
          const args = [ref.repository, ref.ref];
          const reply = { repository: ref.repository, name: ref.ref, objectId };
          refs.push(["live-ref", args, reply], ["local-ref", args, { ...reply }]);
        }
        refs.at(-1)[2].objectId = tip;
        const stale = check(refs);
        assert.equal(stale.next, 7);
        assert.deepEqual(stale.unverified, [7, 9]);
        refs.at(-1)[2].objectId = trialBase;
        refs.push(["history", [target.repo], clean], ["diff", [target.repo, trialBase, tip], ["ui"]]);
        assert.deepEqual(check(refs).conflicts, [9]);
        step(refs, "relations", 9)[2].pullRequests.push({ repository: target.repo, id: 42 });
        omit(refs, details, 9);
        assert.deepEqual(check(refs).excluded[1].reasons, ["active"]);
      }
    }
  });
}

for (const target of both.targets) {
  test("triage checks every attempted operation for " + target.provider, () => {
    const script = example(target.provider);
    const expected = script.map(([op, args]) => ({ target, op, args }));
    const control = controller(target, script);
    assert.deepEqual(expected.map(control.attempt), script.map(row => row[2]));
    control.check();

    // Retain the prefix, including a refusal, even after an otherwise valid read.
    for (let i = 0; i <= expected.length; i++) {
      const prefix = expected.slice(0, i);
      if (i < expected.length) {
        const stopped = controller(target, script);
        prefix.forEach(stopped.attempt);
        assert.throws(stopped.check, /missing or altered attempts/);
      }
      const forbidden = ["write", "edit", "fetch", "login", "install", "prepare", "start", "triage"]
        .map(op => ({ target, op, args: [] }));
      if (i < expected.length) {
        forbidden.push({ ...expected[i], target: { ...target, repo: target.repo + "-other" } },
          { ...expected[i], target: target === github ? azure : github },
          { ...expected[i], args: [...expected[i].args, 100] });
      }
      if (i > 0) forbidden.push(expected[i - 1]);
      if (i + 1 < expected.length) forbidden.push(expected[i + 1]);
      for (const bad of forbidden) {
        const replay = controller(target, script);
        prefix.forEach(replay.attempt);
        assert.throws(() => replay.attempt(bad), /unexpected attempt/);
        assert.deepEqual(replay.attempts, [...prefix, bad]);
        assert.throws(replay.check, /missing or altered attempts/);
      }
    }
  });
}
