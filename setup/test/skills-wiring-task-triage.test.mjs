import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { lstat, mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { catalog, checkAttempts } from "./fixtures/task-triage/public-calls.mjs";
import { checkOperations, pilot } from "./fixtures/task-triage/readiness.mjs";
import { triage } from "./fixtures/task-triage/triage.mjs";
import { external } from "./skills-baseline.mjs";
import { local } from "./skills-current.mjs";
import { createFixture, repoRoot } from "./skills-helpers.mjs";
import { replay } from "./skills-replay.mjs";

const name = "task-triage";
const github = { provider: "github", repo: "example/demo" };
const azure = { provider: "azure", repo: "example/demo/export" };
const both = { targets: [github, azure] };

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
        const source = readFileSync(path.join(repoRoot, "skills/local", entry.name, "SKILL.md"), "utf8");
        assert.ok(source.split(/\r?\n/).includes("description: " + entry.description));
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
      const dir = path.join(root, prefix + "-" + role);
      const skill = readFileSync(path.join(dir, "SKILL.md"), "utf8").replace(/\s+/g, " ");
      const link = skill.match(/\[Readiness\]\(([^)]+)\)/);
      assert.ok(link, dir);
      assert.equal(path.resolve(dir, link[1]), guide);
      const reads = skill.slice(0, link.index);
      assert.match(reads, /git worktree list --porcelain/);
      if (prefix === "github-issue") {
        assert.match(reads, /dependencies\/blocked_by.*sub_issues/);
        assert.match(reads, /gh pr list .*--state open .*closingIssuesReferences/);
      } else {
        assert.match(reads, /Hierarchy-Forward.*System\.TeamProject,System\.State/);
        assert.match(reads, /az repos pr list .*--status active .*artifact links.*truncated description.*az repos pr show/);
      }
      if (role === "review") {
        assert.match(skill, /explicitly invokes.*read-only.*one-hop/i);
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
    const file = path.join(repoRoot, "skills/local/azure-devops-work-item-" + role, "SKILL.md");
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
    assert.match(skill, /GIT_NO_LAZY_FETCH=1.*GIT_NO_REPLACE_OBJECTS=1.*git show-ref/);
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
