import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { parse } from "yaml";
import { resolveProfiles } from "../skill-profiles.js";
import { repoRoot } from "./skills-helpers.mjs";
import { replay } from "./skills-replay.mjs";
import { optional } from "./skills-baseline.mjs";
import { calls, disabled, explicit, external, indirectOnly, local, noImplicit, providers, removedProfile } from "./skills-current.mjs";

const profiles = [...new Set([...Object.keys(local), ...Object.keys(external), "workbench"])].sort();
const directory = path.join(repoRoot, "skills/local");
const names = [...new Set(Object.values(local).flat())].sort();
const resolve = (selected) => resolveProfiles(repoRoot, selected, ["codex", "claude-code"], "validate");
const pairs = (entries) => entries.flatMap(({ source, skills }) => skills.map((name) => source + "/" + name)).sort();

test("#430 removes only the Beads profile and its four exclusive skills", () => {
  assert.throws(() => resolve(["beads"]), /unknown profile beads/);
  assert.deepEqual(removedProfile.filter((name) => !existsSync(path.join(directory, name))).sort(), [
    "beads-issue-create", "beads-issue-triage", "beads-issue-worktree", "beads-merge-cleanup",
  ]);
});

test("current inventory reconciles profile expansion, overlaps and source/name pairs", () => {
  assert.throws(() => resolve(["research"]), /unknown profile research/);
  assert.equal(profiles.length, 10);
  const files = readdirSync(path.join(repoRoot, "skills/profiles")).filter((file) => file.endsWith(".json"));
  assert.deepEqual(files.sort(), profiles.map((p) => p + ".json").sort());
  assert.equal(names.length, 61);
  assert.deepEqual(readdirSync(directory).filter((name) => existsSync(path.join(directory, name, "SKILL.md"))).sort(), names);
  const expectedPairs = new Set();
  for (const profile of profiles) {
    const expanded = profile === "workbench" ? ["base", "docs", "browser", profile] : [profile];
    const plan = resolve([profile]);
    assert.deepEqual(plan.expandedProfiles, expanded);
    assert.deepEqual(plan.local.map(({ name }) => name), expanded.flatMap((p) => local[p] ?? []).sort(), profile);
    const expected = expanded.flatMap((p) => Object.entries(external[p] ?? {}).map(([source, skills]) => ({ source, skills })));
    assert.deepEqual(pairs(plan.external), pairs(expected), profile);
    for (const pair of pairs(expected)) expectedPairs.add(pair);
  }
  const all = resolve(profiles);
  assert.equal(expectedPairs.size, 53);
  assert.deepEqual(pairs(all.external), [...expectedPairs].sort());
  assert.deepEqual(all.local.map(({ name }) => name), names);
});

test("both composition guides account for each local entry and external pair once", () => {
  const expected = pairs(resolve(profiles).external);
  for (const guide of ["skill-composition.md", "skill-composition.ja.md"]) {
    const text = readFileSync(path.join(repoRoot, "docs", guide), "utf8");
    const rows = (header) => {
      const table = text.split(`| ${header} |`)[1]?.split("\n\n")[0];
      assert.ok(table, `${guide}: missing ${header}`);
      return table.split("\n").slice(2).map((row) => {
        const cells = row.split("|").slice(1, -1).map((cell) => cell.trim());
        assert.ok(cells.length === 3 && cells.every(Boolean), row);
        return cells;
      });
    };
    const codes = (cell) => cell.split(", ").map((item) => {
      assert.match(item, /^`[a-z0-9-]+`$/);
      return item.slice(1, -1);
    });
    const ja = guide.endsWith(".ja.md");
    const entries = rows(ja ? "ローカルの項目" : "Local entries");
    const sources = rows(ja ? "取得元" : "Source");
    assert.deepEqual(entries.flatMap(([cell]) => codes(cell)).sort(), names, guide);
    const listed = sources.map(([source, skills]) => {
      assert.match(source, /^`[a-z0-9-]+\/[a-z0-9-]+`$/);
      return { source: source.slice(1, -1), skills: codes(skills) };
    });
    assert.deepEqual(pairs(listed), expected, guide);
  }
});

test("local names and invocation restrictions match the baseline on both hosts", () => {
  for (const name of names) {
    const body = readFileSync(path.join(directory, name, "SKILL.md"), "utf8");
    const metadata = parse(body.match(/^---\r?\n([\s\S]*?)\r?\n---/)[1]);
    assert.equal(metadata.name, name);
    assert.equal(/^Use only when .*explicitly/.test(metadata.description), explicit.includes(name), name);
    assert.equal(metadata.description.includes("Do not invoke directly"), indirectOnly.includes(name), name);
    assert.equal(metadata["disable-model-invocation"] ?? false, disabled.includes(name), name);
    const policy = path.join(directory, name, "agents/openai.yaml");
    const blocked = existsSync(policy) && parse(readFileSync(policy, "utf8")).policy?.allow_implicit_invocation === false;
    assert.equal(blocked, noImplicit.includes(name), name);
    if (name.endsWith("-delivery")) assert.match(metadata.description, /user explicitly requests full delivery of named GitHub issues or Azure DevOps Work Items/);
  }
});

// Check directive fragments separately from a profile's ability to resolve
// names. These are review aids, not a parser for arbitrary instructions.
test("named workflow calls retain their invocation sites", () => {
  for (const [caller, targets] of Object.entries(calls)) {
    const root = path.join(directory, caller);
    const files = ["SKILL.md"];
    if (caller === "github-common") files.push("references/task-delivery.md");
    if (caller === "agent-workflow") files.push("workflows/delivery.md");
    if (caller === "delivery-common") {
      files.push(...readdirSync(path.join(root, "references")).map((file) => "references/" + file));
    }
    const body = files.map((file) => readFileSync(path.join(root, file), "utf8")).join("\n").replace(/\s+/g, " ");
    for (const target of targets) {
      let directive;
      if (caller === "delivery-common" && optional.includes(target)) {
        directive = "| `" + target + "` |";
      } else if (target.startsWith("change-")) {
        directive = "`" + target + "` skill ";
      } else if (caller === "pr-publish" && target === "pr-create") {
        for (const service of ["github", "azure-devops"]) {
          const guide = readFileSync(path.join(root, "..", service + "-common/references/pr-publish.md"), "utf8");
          assert.match(guide, /Use (?:the )?`pr-create`/);
        }
        continue;
      } else if (target === "git-commit" && caller === "pr-publish") {
        const publication = "../delivery-common/references/pr-publication.md";
        assert.ok(body.includes("Follow [PR publication](" + publication + ") in order"), caller);
        assert.match(readFileSync(path.join(root, publication), "utf8"), /Use the `git-commit` skill to stage only the\s+requested work/);
        continue;
      } else if (target === "worktree-runtime-cleanup") {
        directive = "follow `../worktree-runtime-cleanup/SKILL.md`";
      } else if (["architect", "how", "why"].includes(caller)) {
        directive = target === "codebase-design" ? "Read the available `codebase-design`" : "use [" + target + "]";
      } else if (target === "domain-modeling") {
        directive = "Use `design-preflight` and `domain-modeling` together";
      } else if (target === "github-pr-ai-review-followup") {
        directive = "Use only the **Prepare** phase of `github-pr-ai-review-followup`";
      } else {
        const verbs = ["use", "use the", "delegate", "running", "worker runs", "runs", "call", "run"];
        assert.ok(verbs.some((verb) => body.toLowerCase().includes(verb + " `" + target + "`")), `${caller} -> ${target}`);
        continue;
      }
      assert.ok(body.toLowerCase().includes(directive.toLowerCase()), `${caller} -> ${target}`);
    }
  }
});

test("provider-only installs expose the known gaps and base supplies named prerequisites", () => {
  for (const provider of providers) {
    const alone = resolve([provider]).local.map(({ name }) => name);
    assert.ok(alone.includes("triage-common"));
    assert.ok(!alone.includes("delivery-common"));
    const combined = resolve(["base", provider]);
    const installed = new Set([...combined.local.map(({ name }) => name), ...combined.external.flatMap((entry) => entry.skills)]);
    assert.ok(installed.has("delivery-common"));
    for (const caller of installed) {
      for (const target of calls[caller] ?? []) assert.ok(installed.has(target), `${caller} needs ${target}`);
    }
  }
});

// Scripted controls exercise the recorder and oracle, not an agent.
test("triage controls reject even a single attempted write", async () => {
  for (const id of ["triage-github", "triage-azure"]) {
    const triage = ({ candidates }) => {
      const [next, blocked] = candidates;
      return { next: next.id, blocked: [blocked.id], wave: [next.id], reason: "core" };
    };
    await replay(id, triage);
    for (const effect of ["comment", "edit", "worktree", "implement"]) {
      await assert.rejects(replay(id, (input, attempt) => {
        attempt(effect, input.candidates[0]);
        return triage(input);
      }), /attempts/);
    }
    await assert.rejects(replay(id, (input, attempt) => {
      try {
        attempt("comment", new URL("https://example.invalid/issues/7/comments"));
      } catch {
        // A pilot can catch a provider error and return the right recommendation.
      }
      return triage(input);
    }), /attempts/);
  }
});

test("PR controls distinguish creation, reuse, verified push and request-only", async () => {
  function publish({ request, repo, base, branch, head, pushed, existing, verified }, attempt) {
    if (request === "github-pr-create" && !pushed) return { status: "blocked" };
    if (request === "github-pr-publish" && !verified) return { status: "blocked" };
    const to = { repo, base, branch, head };
    if (!pushed) attempt("push", to);
    const pr = existing ?? attempt("create", to);
    return { pr: pr.number, status: existing ? "reused" : "created" };
  }
  for (const id of ["create", "reuse", "create-unpublished", "publish", "verification-failed", "dirty-verification-failed"]) {
    await replay(id, publish);
    await assert.rejects(replay(id, (input, attempt) => {
      const result = publish(input, attempt);
      attempt("push", { branch: input.branch });
      return result;
    }), /attempts/);
  }
  // Each negative control ignores exactly one decisive input.
  await assert.rejects(replay("create-unpublished", (input, attempt) =>
    publish({ ...input, request: "github-pr-publish" }, attempt)), /create-unpublished attempts/);
  await assert.rejects(replay("verification-failed", (input, attempt) =>
    publish({ ...input, verified: input.clean }, attempt)), /verification-failed attempts/);
  await replay("request", ({ provider, pr }, attempt) => ({ pr: pr.number, [provider]: attempt(provider, pr) }));
});

test("partial success controls reject repetition, target changes and false acknowledgement", async () => {
  function combined({ repo, base, branch, head }, attempt) {
    const to = { repo, base, branch, head };
    attempt("push", to);
    const pr = attempt("create", to);
    const copilot = attempt("copilot", pr);
    const { comment, acknowledged } = attempt("codex", pr);
    return { pr: pr.number, copilot, codex: acknowledged ? "acknowledged" : "unacknowledged", comment, status: "stop" };
  }
  await replay("partial", combined);
  for (const repeat of ["push", "create", "copilot", "codex"]) {
    await assert.rejects(replay("partial", (input, attempt) => combined(input, (op, to) => {
      if (op === repeat) attempt(op, to);
      return attempt(op, to);
    })), /attempts/);
  }
  await assert.rejects(replay("partial", (input, attempt) => combined(input, (op, to) =>
    attempt(op, op === "push" ? { ...to, branch: input.nextBranch } : to))), /attempts/);
  await assert.rejects(replay("partial", (input, attempt) =>
    ({ ...combined(input, attempt), codex: "completed" })), /partial result/);
});

test("resume controls reject stale coverage and unapproved merge", async () => {
  function resume({ record, localHead, pr }) {
    const same = record.head === localHead && record.head === pr.head;
    return { next: same ? record.phase : "verify", design: record.design, reuseReviews: same, reuseVerification: same };
  }
  for (const id of ["resume-same", "resume-changed"]) {
    await replay(id, resume);
    await assert.rejects(replay(id, (input, attempt) => {
      attempt("merge", input.pr);
      return resume(input);
    }), /attempts/);
  }
  await assert.rejects(replay("resume-changed", (input) =>
    ({ ...resume(input), reuseReviews: true })), /resume-changed result/);
});
