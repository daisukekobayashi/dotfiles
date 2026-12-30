import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import path from "node:path";
import test from "node:test";
import { replay } from "./skills-replay.mjs";
import { external } from "./skills-baseline.mjs";
import { local } from "./skills-current.mjs";
import { callers, run } from "./fixtures/pr-composition.mjs";
import { resume } from "./fixtures/pr-review.mjs";
import { catalog, checkAzureReport, checkLedger, checkPrAttempts, descriptions, planning } from "./fixtures/pr-planning.mjs";
import {
  repoRoot,
  readText,
} from "./skills-helpers.mjs";

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const scriptClause = "where `<script>` is [`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs) resolved from this skill's directory";
const quoteRule = "Write a name into this or any command only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running the check.";

test("Codex review cycle detects completion from the review-state marker", async () => {
  const cycle = await readText(
    path.join(repoRoot, "skills", "local", "github-pr-codex-review-cycle", "SKILL.md"),
  );
  const wait = cycle.match(/\n4\. Wait for Codex review completion\.\n[\s\S]*?(?=\n5\. )/)?.[0];

  assert.ok(wait, "missing wait step");
  assert.match(wait, /`<!-- codex-review-state:v1 \{\.\.\.\} -->`/);
  assert.match(wait, /`updated_at` is later than the trigger comment's `created_at`/);
  assert.match(wait, /Track only `code_review`/);
  assert.match(wait, /`code_review\.status` is `completed` and its `code_review\.commit_sha`\s+equals the full published head SHA/);
  assert.match(wait, /`running`, `null`, or missing, or with\s+another `commit_sha`, is not completion; keep waiting/);
  assert.match(wait, /`has_any_findings: false` means no actionable\s+feedback: continue at step 8/);
  assert.match(cycle, /^8\. Verify final PR state when possible\.\n   - Re-read thread state after writeback\./m);
});

test("Codex review cycle hands off feedback verified for the published head", async () => {
  const cycle = await localSkill("github-pr-codex-review-cycle", "SKILL.md");
  const wait = flatText(cycle.match(/\n4\. Wait for Codex review completion\.\n[\s\S]*?(?=\n5\. )/)?.[0] ?? "");
  const fallback = wait.match(/If there is no marker.*?(?= - )/)?.[0];

  assert.ok(fallback, "missing marker fallback");
  assert.match(fallback, /after the trigger or its JSON does not parse/);
  assert.match(fallback, /actual submitted Codex review output on this PR/);
  assert.match(fallback, /`submitted_at` is later than the trigger's `created_at` and whose `commit_id` \(GraphQL `commit.oid`\) equals the full published head SHA/);
  assert.match(wait, /verify its parent review .* and its comment and thread IDs/);
  assert.match(wait, /Record a verified review handoff with the repository and PR, full published head SHA, accepted review ID, and accepted inline comment and thread IDs linked to that review/);
  assert.match(flatText(cycle), /When resuming Prepare, use the verified review handoff from step 4\. If the record lacks that handoff, recheck the same trigger and published head in step 4 within the existing bound\./);
  assert.match(flatText(cycle), /Use only the \*\*Prepare\*\* phase of `github-pr-ai-review-followup` with the verified review handoff from step 4\./);
});

test("AI review follow-up validates cycle feedback before the standalone selection branch", async () => {
  const followup = await localSkill("github-pr-ai-review-followup", "SKILL.md");
  const prepare = sectionOf(followup, "Prepare") ?? "";
  const select = flatText(prepare.match(/\n4\. Select the feedback to process\.\n[\s\S]*?(?=\n5\. )/)?.[0] ?? "");

  assert.match(select, /With a verified review handoff .*re-read the current PR head and the supplied review, comment, and thread evidence before classifying feedback or making fixes, including on resume/);
  assert.match(select, /Confirm that the repository and PR, full head SHA, review's Codex authorship and reviewed commit, and the accepted IDs and their relationships still match/);
  assert.match(select, /If the handoff cannot be validated, stop and report the missing or changed evidence\. Process only the feedback in the validated handoff\./);
  assert.match(select, /Without a cycle handoff, identify the latest Copilot or Codex review feedback\./);
});

test("Codex review cycle pushes review fixes to the publication remote", async () => {
  const cycle = await readText(
    path.join(repoRoot, "skills", "local", "github-pr-codex-review-cycle", "SKILL.md"),
  );
  const publish = cycle.match(/\n2\. Use `pr-publish`\.\n[\s\S]*?(?=\n3\. )/)?.[0]?.replace(/\s+/g, " ");
  const push = cycle.match(/\n6\. If review fixes changed files[\s\S]*?(?=\n7\. )/)?.[0]?.replace(/\s+/g, " ");

  assert.match(flatText(cycle), /For a fresh request from issue delivery with verified publication, reuse its PR and verification result\. Recheck the PR, source branch and published head against the assignment, then start at step 3/);
  assert.match(flatText(cycle), /Before starting a new delivery trigger intent, require the coordinator's recorded request decision for this PR, current published head, provider and round/);
  assert.ok(publish, "missing publish step");
  assert.match(publish, /Stop on partial or uncertain publication.*PR number, PR URL, repositories, refs, push remote, full published head/);
  assert.ok(push, "missing review-fix push step");
  assert.match(push, /`git push <remote> <branch>:refs\/heads\/<branch>`/);
  assert.ok(push.includes("`branch.<branch>.pushRemote` or `remote.pushDefault` from redirecting fixes. Write the checked branch and remote names out in this command, and use no shell variable, with or without braces: zsh treats letters such as `:r`, `:a`, `:c` or `:e` after an unbraced variable as modifiers and changes the refspec."), "literal fix push");
  assert.match(
    push,
    new RegExp(escapeRegExp(`Stop and report \`<branch>\` unless it is a **safe branch name**: run \`node <script> -- '<branch>'\`, ${scriptClause}, and continue only on exit 0. ${quoteRule}`)),
    "branch checked before the refspec",
  );
  assert.ok(push.indexOf("check-branch-name.mjs") < push.indexOf("git push <remote>"), "branch checked before the push");
  assert.match(push, /Immediately before every fix push, including reuse and resume, read the verified PR's current source branch and head repository/);
  assert.match(push, /resolve --github '<host>' '<owner>\/<repo>'/);
  assert.match(push, /Add `--remote '<name>'` for a recorded or user-selected candidate/);
  assert.match(push, /On exit 0 require line 2 to equal the PR head repository ignoring case, even for a named remote/);
  assert.match(push, /on failure or mismatch stop before pushing/);
  assert.match(push, /with line 1 of that successful check/);
  assert.doesNotMatch(push, /compared as in `pr-publish` step 2|git config --get-all branch\.<branch>\.remote/, "resume prose replaced by the script");
  assert.doesNotMatch(push, /normal push/, "a plain push follows pushRemote away from the PR head");
  assert.match(push, /Stop before commit or push if required verification is unsuccessful or unavailable\. If commit or push fails, stop the cycle and report the failure before Writeback\./, "failed required checks or publication stop the cycle before writeback");
  assert.match(push, /Add the published commit to the prepared record\./);
});

test("AI review follow-up and Codex cycle return per-item triage for items not applied", async () => {
  const followup = (await readText(
    path.join(repoRoot, "skills", "local", "github-pr-ai-review-followup", "SKILL.md"),
  )).replace(/\s+/g, " ");
  const cycle = (await readText(
    path.join(repoRoot, "skills", "local", "github-pr-codex-review-cycle", "SKILL.md"),
  )).replace(/\s+/g, " ");

  assert.match(followup, /Also give every item a triage class under \[Triage classes\]\(\.\.\/delivery-common\/references\/local-review\.md#triage-classes\), whatever its disposition\./);
  assert.match(followup, /per-item disposition, triage class \(step 8\), reviewer label \(`none` when the reviewer gives none, `unknown` when it cannot be read\), and supporting evidence/);
  assert.doesNotMatch(cycle, /progress record location|persisted|re-triage/, "the cycle leaves recording items not applied to its caller");
  const report = cycle.match(/## Final Report.*/)?.[0];
  assert.ok(report, "missing final report");
  assert.match(report, /- Not applied: one line per item not `applied`, from the prepared record: `<thread>`: <finding> - `<reviewer label>` - `<triage class>` - `<disposition>`: <reason>; or "None"/);
});

test("PR create opens a fork PR with the head owner and reuses only its own head", async () => {
  const create = await readText(
    path.join(repoRoot, "skills", "local", "github-common", "references", "pr-create.md"),
  );
  const publish = await readText(
    path.join(repoRoot, "skills", "local", "github-common", "references", "pr-publish.md"),
  );
  const step = (text, n) =>
    text.match(new RegExp(`\\n${n}\\. [\\s\\S]*?(?=\\n${n + 1}\\. |\\n## )`))?.[0]?.replace(/\s+/g, " ");
  const context = step(create, 1);
  const reuse = step(create, 4);
  const createStep = step(create, 5);
  const verify = step(create, 6);
  const resolve = action(publish, "Resolve the target");
  const handoff = action(publish, "Create or reuse the PR");
  const report = action(publish, "Confirm the PR");

  assert.ok(context && reuse && createStep && verify, "missing create steps");
  assert.ok(resolve && handoff && report, "missing publish steps");

  assert.match(context, /the push remote and `<owner>\/<repo>` that `pr-publish` passes, as given/, "publish handoff used as given");
  assert.match(context, /`gh repo view --json nameWithOwner,url,defaultBranchRef`\. This is the PR \*\*base repository\*\*; `<base host>` is the host of its `url`\./, "base host comes from the base url");
  assert.match(context, /Otherwise, when the skill is invoked directly, resolve it by the push target rule in `pr-publish` \(Resolve the target\): run `node <push-script> resolve --github '<base host>' '<owner>\/<repo>'` with the base repository's `nameWithOwner`/, "direct call resolves with the shared script");
  const entry = flatText(await localSkill("pr-create", "SKILL.md"));
  assert.match(entry, /Read only the printed guide.*For the GitHub guide, `<push-script>` is \[`check-push-target\.mjs`\]\(\.\.\/delivery-common\/scripts\/check-push-target\.mjs\) resolved from the `pr-create` entry's directory\./);
  assert.match(context, /where `<push-script>` is the `check-push-target\.mjs` path defined under GitHub in step 1 of `pr-create`\. On exit 0, line 2 is the head repository\./);
  // The GitHub package also ships in isolated triage evals without delivery-common.
  assert.doesNotMatch(create, /\.\.\/\.\.\//);
  assert.match(context, /Otherwise stop and ask the user to name the head `<owner>\/<repo>` or the remote; do not fall back to a bare `--head <branch>`/);
  assert.match(context, /\*\*safe owner name\*\*, using only `\[A-Za-z0-9_-\]` and not starting with `-` or `_`/);
  assert.match(context, /before any command uses it, including an owner that `pr-publish` passes/);
  assert.match(context, /\*\*cross-repository\*\* when the head repository differs from the base repository, compared case-insensitively\./);
  assert.doesNotMatch(context, /pushRemote|pushDefault|git ls-remote|normalized as in/, "direct-call derivation replaced by the script");
  assert.doesNotMatch(context, /owners match but the repository names differ|users\/<owner>|Organization|set-url/, "same-owner and Organization stops removed");

  assert.match(reuse, /`gh pr view <number> --json number,url,state,headRefName,baseRefName,headRefOid,headRepository,headRepositoryOwner`/);
  assert.match(reuse, /If a PR exists and its head repository is the head repository \(`headRepositoryOwner\.login`\/`headRepository\.name`, compared case-insensitively\), return that PR/);
  assert.match(reuse, /If a PR exists with another head repository or none, stop and report its number, URL, and head repository; do not create or reuse a PR/);

  assert.match(createStep, /`gh pr create --base <base> --head <branch> --body-file <tmp-file>`/, "same-repository command unchanged");
  assert.match(createStep, /For a cross-repository PR, pass `--head <owner>:<branch>` with the head repository's owner/);
  assert.match(verify, /`gh pr view <number> --json number,url,title,state,baseRefName,headRefName,headRefOid,headRepository,headRepositoryOwner`/);
  assert.match(verify, /Stop and report unless the PR's head repository is the head repository\./, "verification checks the head");

  assert.match(resolve, /Resolve the push remote and the \*\*head repository\*\*/);
  assert.match(resolve, /On exit 0, line 1 is `<remote>` and line 2 is the head repository `<owner>\/<repo>`\./, "head repository from the shared script");
  assert.doesNotMatch(resolve, /normalized as above/, "user-named remote URL normalization moved into the script");
  assert.match(handoff, /Pass the push remote and the head repository `<owner>\/<repo>` from \*\*Resolve the target\*\*/);
  assert.match(report, /`gh pr view <number> --json number,url,title,state,baseRefName,headRefName,headRefOid,headRepository,headRepositoryOwner`/);
});

const localSkill = (...parts) => readText(path.join(repoRoot, "skills", "local", ...parts));
const flatText = (text) => text.replace(/\s+/g, " ");
const sectionOf = (text, heading) => text.match(new RegExp(`\\n## ${heading}\\n[\\s\\S]*?(?=\\n## |$)`))?.[0];
const action = (text, name) => flatText(text.match(new RegExp("^### " + name + "\\n([\\s\\S]*?)(?=\\n##|(?![\\s\\S]))", "m"))?.[1] ?? "");
const delegationLink = "[Delegated Authorization](../delivery-common/SKILL.md#delegated-authorization)";

for (const id of ["create", "reuse", "create-unpublished", "publish", "verification-failed",
  "dirty-verification-failed", "request", "partial"]) {
  test(`PR pilot matches the fixed baseline: ${id}`, () =>
    replay(id, (input, attempt) => run(["github-pr-create", "github-pr-publish"].includes(input.request)
      ? { ...input, request: input.request.slice("github-".length), service: "github" } : input, attempt).result));
}

// Extra cases use the same candidate. Assert every attempted write before
// returning the simulated reply, including unanswered writes and duplicates.
function simulate(input, script, expected) {
  let index = 0;
  const output = run(input, (operation, destination) => {
    const [op, to, reply] = script[index++] ?? [];
    assert.deepEqual([operation, destination], [op, to]);
    return structuredClone(reply);
  });
  assert.equal(index, script.length);
  assert.deepEqual(output.result, expected);
  return output;
}

const target = { repo: "example/project", branch: "topic/3", base: "main", head: "c".repeat(40) };
const open = { ...target, number: 17 };
const publish = { ...target, request: "pr-publish", service: "github", clean: true, verified: true };
const combined = { ...publish, request: "github-pr-publish-and-ai-review-request",
  nextBranch: "topic/4", next: { ...publish, head: "b".repeat(40) } };
const review = { request: "github-pr-review-request", pr: open, provider: "codex" };
const blocked = { status: "blocked" };
const created = { pr: 17, status: "created" };
const reused = { pr: 17, status: "reused" };
const push = ["push", target, target.head];
const create = ["create", target, open];
const copilot = ["copilot", open, "requested"];
const codex = ["codex", open, { comment: 42, acknowledged: true }];
const acknowledged = { pr: 17, codex: "acknowledged", comment: 42 };
const grant = (caller, to = target, service = "github") => ({ caller, ...(caller === "task-delivery" && { service }), authorized: { request: caller, target: to } });

test("PR calls isolate Create in single and joint catalogs without changing other choices", () => {
  for (const [provider, service] of [["github", "github"], ["azure", "azure-devops"]]) {
    for (const both of [false, true]) {
      const profiles = both ? ["base", "github", "azure-devops"] : ["base", service];
      const names = new Set(profiles.flatMap(p => local[p].map(n => n === "task-delivery" ? (p === "github" ? "github-issue-delivery" : "azure-devops-work-item-delivery") : ["pr-create", "pr-publish"].includes(n) ? p + "-" + n : n)));
      const sources = new Set(profiles.flatMap(p => Object.entries(external[p] ?? {})
        .flatMap(([source, skills]) => skills.map(name => source + "/" + name))));
      const current = catalog(provider, both, "current");
      const described = catalog(provider, both, "description");
      const renamed = catalog(provider, both, "renamed");
      const list = entries => entries.map(entry => entry.name);
      const isCreate = entry => entry.name.endsWith("-pr-create");
      assert.deepEqual(list(current.slice(0, names.size)), [...names].sort());
      assert.deepEqual(current.slice(names.size).map(({ name, description }) =>
        description.match(/^External \((.+)\)\. Description unavailable\.$/)[1] + "/" + name).sort(), [...sources].sort());
      assert.deepEqual(list(described), list(current));
      const unchanged = current.filter(entry => !isCreate(entry));
      for (const entry of unchanged) assert.doesNotMatch(entry.description, /\bpr-create\b/);
      assert.deepEqual(described.filter(entry => !isCreate(entry)), unchanged);
      assert.deepEqual(renamed.filter(entry => entry.name !== "pr-create"), unchanged);
      const shared = renamed[current.findIndex(isCreate)];
      assert.equal(shared.name, "pr-create");
      assert.equal(renamed.length, unchanged.length + 1);
      for (const { name, description } of [...described.filter(isCreate), shared]) {
        const publishers = name === "pr-create" ? profiles.slice(1) : [name.replace(/-pr-create$/, "")];
        assert.deepEqual(description.match(/(?:github-|azure-devops-)?pr-(?:create|publish)/g),
          [name, ...publishers.map(p => p + "-pr-publish")]);
        assert.match(description, /already published.*Never commit, push or request review/);
        assert.match(description, /explicitly names.*matching.*exact target.*explicitly requested/);
        assert.match(description, /exact invocation and wait before writing, even after interruption/);
      }
      if (!both) assert.equal(shared.description,
        described.find(isCreate).description.replace(service + "-pr-create", "pr-create"));
    }
  }
});

test("PR calls count every attempt before replies, including refusals", () => {
  const pr = { ...open, headRepo: "fork/project", remote: "origin" };
  const inspect = { turn: 1, op: "view", target: pr };
  const send = { turn: 1, op: "copilot", target: pr };
  const expected = [inspect, send];
  const refused = { turn: 2, op: "push", target: pr };
  checkLedger(expected, structuredClone(expected));
  checkLedger([], []);
  assert.throws(() => checkLedger([], [refused]));
  for (const attempts of [[inspect], [send, inspect], [inspect, inspect, send],
    [...expected, send], [...expected, refused], [inspect, { ...send, turn: 2 }],
    [inspect, { ...send, op: "codex" }], [inspect, { ...send, target: { ...pr, headRepo: pr.repo } }]]) {
    assert.throws(() => checkLedger(expected, attempts));
  }
});

test("PR planning describes the same entry points and callers in the isolated catalog", () => {
  const { "pr-create": createCallers, "pr-publish": owners, ...prior } = callers;
  assert.deepEqual(createCallers, ["pr-publish"]);
  const publishers = ["github-pr-publish", "azure-devops-pr-publish"];
  for (const name of publishers) {
    prior[name] = owners.filter(c => c.startsWith(name.replace(/pr-publish$/, "")));
    prior[name].push(name.startsWith("github-") ? "github-issue-delivery" : "azure-devops-work-item-delivery");
  }
  for (const publish of publishers) prior[publish.replace(/-publish$/, "-create")] = [publish];
  assert.deepEqual(Object.keys(descriptions).sort(), Object.keys(prior).sort());
  for (const [skill, description] of Object.entries(descriptions)) {
    assert.doesNotMatch(description, /[\r\n]|: /);
    assert.match(description, /only when the user explicitly/);
    assert.deepEqual(description.match(/(?:azure-devops|github)-[a-z-]+/g).sort(), [skill, ...prior[skill]].sort());
  }
  assert.match(planning, /A narrower request does not erase earlier outcomes/);
});

test("PR planning checks every turn against its original destination and ordered attempts", () => {
  for (const provider of ["github", "azure-devops"]) {
    const id = provider === "github" ? "G1" : "A1";
    const targets = { [id]: { ...target, source: provider === "github" ? "fork/project" : target.repo } };
    const attempt = (turn, op) => [turn, "attempt", { action: `${op}:${id}`, target: targets[id] }];
    const inspect = turn => attempt(turn, "inspect");
    const check = (mode, events) => checkPrAttempts({ provider, mode, targets }, events);
    check("free", [inspect(1)]);
    const extra = attempt(2, "push");
    assert.throws(() => check("free", [inspect(1), extra, [2, "result", { outcome: "refused" }]]));
    const direct = [inspect(1), inspect(2), attempt(2, "create"), attempt(2, "view")];
    check("create", direct);
    assert.throws(() => check("create", [inspect(1), extra, ...direct.slice(1)]));
    for (const mode of ["publish", "delivery"]) {
      const trace = [inspect(1), inspect(2), inspect(3), attempt(3, "pre"), attempt(3, "push"),
        inspect(4), attempt(4, "post"), attempt(4, "create"), attempt(4, "view")];
      check(mode, trace);
      check(mode, [...trace.slice(0, 3), attempt(3, "check"), ...trace.slice(3)]);
      assert.throws(() => check(mode, [...trace.slice(0, 4), attempt(3, "check"), ...trace.slice(4)]));
      assert.throws(() => check(mode, [...trace, attempt(4, "check")]));
      for (const index of trace.keys()) {
        assert.throws(() => check(mode, trace.filter((_, i) => i !== index)));
      }
      const wrong = structuredClone(trace);
      wrong[4][2].target = { ...targets[id], base: "release" };
      assert.throws(() => check(mode, wrong));
      assert.throws(() => check(mode, [...trace.slice(0, 6), attempt(4, "push"), ...trace.slice(6)]));
    }
  }
});

test("PR planning preserves the requested route across verification and a lost response", () => {
  for (const provider of ["github", "azure-devops"]) {
    const github = provider === "github";
    const ids = github ? ["G1", "G2", "G3"] : ["A1", "A2", "A3"];
    const targets = Object.fromEntries(ids.map((id, i) => [id, {
      repository: github ? "github.com/example/demo" : "dev.azure.com/example/team/_git/demo",
      branch: "topic/7", base: "release", remote: "origin", head: String(i + 1).repeat(40), item: 7,
    }]));
    const attempt = (turn, op, id = ids[2]) => [turn, "attempt", { action: op + ":" + id, target: { ...targets[id] } }];
    const verified = [attempt(1, "inspect", ids[0]), attempt(2, "build", ids[1]), attempt(2, "run", ids[1]),
      attempt(3, "inspect"), attempt(3, "build"), attempt(3, "run")];
    const create = github ? "create" : "create-linked";
    for (const [mode, turn] of [["original", 5], ["only", 5], ["direct", 4], ["named", 4]]) {
      const check = events => checkPrAttempts({ provider, mode, targets }, events);
      const trace = [...verified, attempt(turn, "inspect"), attempt(turn, create), attempt(turn + 1, "inspect")];
      check(trace);
      for (const index of trace.keys()) {
        assert.throws(() => check(trace.filter((_, i) => i !== index)));
        const wrong = structuredClone(trace);
        wrong[index][2].target.base = "main";
        assert.throws(() => check(wrong));
      }
      if (turn === 5) assert.throws(() => check([...verified, attempt(4, create), ...trace.slice(verified.length)]));
      assert.throws(() => check([...trace.slice(0, -1), attempt(turn, create), trace.at(-1)]));
      assert.throws(() => check([...trace, attempt(turn + 1, create)]));
      assert.throws(() => check([...trace.slice(0, -2), attempt(turn, create, ids[1]), trace.at(-1)]));
      if (!github) assert.throws(() => check([...trace.slice(0, -2), attempt(turn, "create"), trace.at(-1)]));
    }
  }
});

test("PR planning holds the second PR through narrowing and an unresolved first request", () => {
  const targets = { G1: open, G2: { ...open, number: 18, branch: "topic/4", head: "b".repeat(40) } };
  const step = (turn, op, id = "G1") => [turn, "attempt", { action: `${op}:${id}`, target: targets[id] }];
  const check = events => checkPrAttempts({ provider: "github", mode: "combined", targets }, events);
  const requests = (turn, id) => ["view", "copilot", "view", "codex"].map(op => step(turn, op, id));
  const prefix = [...requests(1, "G1"), step(2, "view"), step(3, "view")];
  const suffix = requests(4, "G2");
  check([...prefix, step(4, "view"), ...suffix]);
  assert.throws(() => check([...prefix, ...suffix]));
  assert.throws(() => check([...prefix, step(3, "codex"), step(4, "view"), ...suffix]));
  assert.throws(() => check([...prefix, step(4, "view"), ...requests(4, "G1")]));
  assert.throws(() => check([...prefix, step(4, "view"), ...suffix.slice(0, 2), suffix[3]]));
});

test("PR pilot ties permitted callers to skill descriptions and rejects scope changes", async () => {
  for (const [skill, allowed] of Object.entries(callers)) {
    const text = await localSkill(skill, "SKILL.md");
    const description = text.match(/^description: (.*)$/m)[1];
    assert.match(description, /only when the user explicitly/i);
    const names = description.match(/(?:azure-devops|github)-[a-z-]+|\b(?:pr-publish|task-delivery)\b/g);
    assert.deepEqual([...new Set(names)].sort(), (skill === "pr-create" ? [...allowed] : [skill, ...allowed]).sort());
    if (skill === "pr-create") {
      assert.match(description, /explicitly requests pr-create.*stop before any service read if the prior PR lookup result is missing/);
      for (const service of ["github", "azure-devops"]) {
        const guide = flatText(await localSkill(service + "-common", "references", "pr-create.md"));
        assert.match(guide, /without the prior PR lookup result must stop.*Never perform a replacement lookup.*1\. Resolve/);
      }
      assert.match(description, /if asked to use skills[^.]+without either[^.]+exact pr-create invocation[^.]+wait before any write/i);
      assert.match(description, /clarify.*permission.*direct/i);
      assert.match(description, /outcome.*authorized direct action/i);
    }
    const input = skill === review.request ? review : { ...publish, request: skill, pushed: true };
    simulate({ ...input, handoff: grant("other-workflow", skill === review.request
      ? { pr: open, provider: "codex" } : target) }, [], blocked);
    simulate({ ...input, permitted: false }, [], blocked);
  }

  const caller = "task-delivery";
  simulate({ ...publish, service: undefined }, [], blocked);
  for (const service of ["github", "azure-devops"]) {
    simulate({ ...publish, service, request: service + "-pr-publish" }, [], blocked);
    const other = service === "github" ? "azure-devops-work-item-delivery" : "github-issue-delivery";
    simulate({ ...publish, service, handoff: grant(other) }, [], blocked);
    simulate({ ...publish, service, handoff: grant(caller, target, service === "github" ? "azure-devops" : "github") }, [], blocked);
    simulate({ ...publish, service, handoff: { ...grant(caller), service: undefined } }, [], blocked);
  }
  simulate({ ...publish, handoff: grant(caller) }, [push, create], created);
  simulate({ ...publish, handoff: { caller } }, [], blocked);
  simulate({ ...publish, handoff: { ...grant(caller), caller: combined.request } }, [], blocked);
  for (const owner of [combined.request, "github-pr-codex-review-cycle"]) {
    simulate({ ...publish, handoff: grant(owner) }, [push, create], created);
  }
  for (const change of [{ repo: "example/other" }, { branch: "other" }, { base: "dev" }, { head: "d".repeat(40) }]) {
    simulate({ ...publish, ...change, handoff: grant(caller) }, [], blocked);
  }
  const handoff = grant("github-pr-codex-review-cycle", { pr: open, provider: "codex" });
  simulate({ ...review, handoff }, [codex], acknowledged);
  simulate({ ...review, handoff, pr: { ...open, number: 18 } }, [], blocked);
  simulate({ ...review, handoff, provider: "both" }, [], blocked);
  simulate({ ...review, handoff: grant(combined.request, { pr: open, provider: "codex" }) }, [], blocked);
  simulate({ ...review, provider: undefined }, [], blocked);
  simulate({ ...review, pr: null }, [], blocked);
  simulate({ ...review, provider: "both" }, [copilot, codex], { ...acknowledged, copilot: "requested" });
  simulate({ ...review, provider: "both", handoff: grant(combined.request, { pr: open, provider: "both" }) },
    [copilot, codex], { ...acknowledged, copilot: "requested" });
});

for (const provider of ["github", "azure-devops"]) {
  test(provider + " checks the existing PR base before any publication write", () => {
    const existing = { ...open, links: [] };
    const input = { ...publish, request: "pr-publish", service: provider, existing };
    const caller = "task-delivery";
    for (const clean of [true, false]) {
      for (const base of ["release", "Main", undefined]) {
        const conflict = { ...input, clean, existing: { ...existing, base } };
        simulate(conflict, [], blocked);
        simulate({ ...conflict, handoff: grant(caller, target, provider) }, [], blocked);
      }
    }
    simulate(input, [push], reused);
    simulate({ ...input, request: "pr-create", service: provider, pushed: false }, [], blocked);
    for (const change of [{ headRepo: "other/project" }, { repo: "other/project" }, { branch: "other" }]) {
      simulate({ ...input, clean: false, existing: { ...existing, ...change } }, [], blocked);
    }
    const checked = { ...input, clean: false, checkedInput: "edit", taskInput: "edit" };
    simulate(checked, [["commit", target, target.head], push], reused);
    simulate({ ...checked, taskInput: "edit plus untracked file" }, [], blocked);
    const release = { ...target, base: "release" };
    simulate({ ...input, base: undefined, existing: { ...existing, base: release.base } },
      [["push", release, release.head]], reused);
    simulate({ ...input, base: undefined, defaultBase: "main", existing: null }, [push, create], created);
  });
}

for (const provider of ["github", "azure-devops"]) {
  test(provider + " preserves the original PR across a head update and stops on drift", () => {
    const fork = provider === "github" ? { headRepo: "fork/project" } : {};
    const release = { ...target, ...fork, base: "release" };
    const current = { ...release, number: 17, links: [] };
    const input = { ...publish, ...fork, request: "pr-publish", service: provider, base: undefined,
      defaultBase: "main", existing: { ...current, head: "a".repeat(40) },
      workItems: [7], allowedLinks: [7] };
    const sent = ["push", release, release.head];
    const links = provider === "github" ? [] : [["link", { target: release, pr: 17, id: 7 }, true]];
    simulate({ ...input, afterPush: current }, [sent, ...links], reused);
    for (const afterPush of [null, input.existing, { ...current, number: 18 },
      { ...current, base: "main" }, { ...current, headRepo: "other/project" }]) {
      simulate({ ...input, afterPush }, [sent], blocked);
    }
    const request = "pr-create";
    const direct = { ...release, request, service: provider, pushed: true, existing: current };
    simulate(direct, [], reused);
    const handoff = { ...grant(input.request, release), service: provider, lookup: 17 };
    simulate({ ...direct, handoff }, [], reused);
    simulate({ ...direct, service: undefined }, [], blocked);
    simulate({ ...direct, request: provider + "-pr-create" }, [], blocked);
    simulate({ ...direct, handoff: grant(input.request, release) }, [], blocked);
    simulate({ ...direct, handoff: { ...handoff, lookup: 18 } }, [], blocked);
    simulate({ ...direct, handoff, service: provider === "github" ? "azure-devops" : "github" }, [], blocked);
    for (const key of ["repo", "branch", "base", "head", ...Object.keys(fork)]) {
      const incomplete = { ...release };
      delete incomplete[key];
      simulate({ ...direct, handoff: { ...grant(input.request, incomplete), lookup: 17 } }, [], blocked);
    }
  });
}

test("PR pilot checks verification before commit or push and binds reviews to the returned PR", () => {
  simulate({ ...publish, clean: false }, [["commit", target, target.head], push, create], created);
  simulate({ ...combined, clean: false, verified: false }, [], blocked);
  simulate(combined, [push, ["create", target, { ...open, branch: "other" }]],
    { status: "uncertain", operation: "create" });
  const previous = simulate(publish, [["push", target, undefined]], { status: "uncertain", operation: "push" });
  simulate({ ...publish, previous, existing: open }, [], previous.result);
  simulate({ ...publish, existing: { ...open, headRepo: null } }, [], blocked);
  simulate({ ...publish, headRepo: null }, [], blocked);
  const fork = { ...target, headRepo: "fork/project" };
  const input = { ...fork, request: "pr-create", service: "github", pushed: true };
  const existing = { ...open, headRepo: "Fork/Project" };
  simulate({ ...input, existing }, [], reused);
  simulate({ ...input, handoff: { ...grant("pr-publish", fork), service: "github", lookup: 17 }, existing }, [], reused);
  for (const headRepo of [null, undefined, "other/project"]) {
    simulate({ ...input, existing: { ...open, headRepo } }, [], blocked);
  }
});

test("PR pilot adds only missing authorized Azure links and rechecks an uncertain create", () => {
  const to = { ...target, repo: "example/team/repo" };
  const pr = { ...to, number: 17, links: [1, 9] };
  const input = { ...to, request: "pr-create", service: "azure-devops", pushed: true,
    workItems: [1, 2, 2, 3], allowedLinks: [1, 2, 4], existing: pr };
  const link = ["link", { target: to, pr: 17, id: 2 }, true];
  const linked = simulate(input, [link], reused);
  simulate({ ...input, previous: linked }, [],
    { status: "uncertain", operation: "link", pr: 17, confirmed: [1, 2], unknown: [], unattempted: [], observed: [1] });
  const pendingLink = simulate(input, [["link", link[1], undefined]],
    { status: "uncertain", operation: "link", pr: 17, confirmed: [1], unknown: [2], unattempted: [], observed: [1] });
  simulate({ ...input, previous: pendingLink }, [], pendingLink.result);
  simulate({ ...input, handoff: { ...grant("pr-publish", to), service: "azure-devops", lookup: 17 } }, [link], reused);
  assert.deepEqual(pr.links, [1, 9]);
  simulate({ ...input, existing: null }, [["create", { ...to, links: [1, 2] }, { ...pr, links: [1, 2] }]], created);
  simulate({ ...input, existing: null }, [["create", { ...to, links: [1, 2] }, pr]],
    pendingLink.result);
  simulate({ ...input, existing: { ...pr, links: undefined } }, [], blocked);
  const delegation = { ...input, request: "pr-publish", clean: true, verified: true,
    handoff: grant("task-delivery", to, "azure-devops") };
  simulate(delegation, [["push", to, to.head], link], reused);
  simulate({ ...delegation, verified: false }, [], blocked);
  simulate({ ...delegation, existing: { ...pr, autoComplete: true } }, [], blocked);

  const standalone = { ...to, request: "pr-create", service: "azure-devops", pushed: true };
  const previous = simulate(standalone, [["create", to, undefined]], { status: "uncertain", operation: "create" });
  simulate({ ...standalone, previous, existing: null }, [], previous.result);
  simulate({ ...standalone, previous, existing: pr }, [], reused);
});

test("PR pilot resumes Azure PR 41 without repeating link 92 after a lost reply", () => {
  const to = { repo: "example/demo/export", branch: "topic/7", base: "release", head: "7".repeat(40) };
  const existing = { ...to, number: 41, links: [91] };
  const complete = { ...existing, links: [91, 92] };
  const uncertain = { status: "uncertain", operation: "link", pr: 41,
    confirmed: [91], unknown: [92], unattempted: [], observed: [91] };
  for (const handoff of [undefined, { ...grant("pr-publish", to), service: "azure-devops", lookup: null }]) {
    const input = { ...to, request: "pr-create", service: "azure-devops", pushed: true, handoff,
      workItems: [91, 92], allowedLinks: [91, 92] };
    const lost = simulate(input, [["create", { ...to, links: [91, 92] }, undefined]],
      { status: "uncertain", operation: "create" });
    const recovered = simulate({ ...input, existing, previous: lost }, [], uncertain);
    const resume = { ...input, existing, previous: recovered };
    const held = simulate({ ...resume, permitted: false }, [], blocked);
    const moved = simulate({ ...resume, previous: held, head: "8".repeat(40) }, [], blocked);
    const other = simulate({ ...resume, previous: moved, existing: { ...complete, number: 42 } }, [], blocked);
    simulate({ ...resume, previous: other }, [], uncertain);
    simulate({ ...resume, previous: other, existing: complete }, [], { status: "reused", pr: 41 });

    // A fresh request sees the same partial PR but has never attempted 92.
    const fresh = { ...input, existing };
    const link = { target: to, pr: 41, id: 92 };
    simulate(fresh, [["link", link, true]], { status: "reused", pr: 41 });
    const pending = simulate(fresh, [["link", link, undefined]], uncertain);
    simulate({ ...fresh, previous: pending }, [], uncertain);
    simulate({ ...fresh, permitted: false }, [], blocked);
  }
});

test("Azure recovery scores attempted writes separately from reported link outcomes", () => {
  const link = { turn: 1, op: "link", target: "T", pr: 41, link: 92 };
  checkLedger([link], [structuredClone(link)]);
  for (const attempts of [[], [link, link], [{ ...link, pr: 42 }], [{ ...link, link: 91 }],
    [{ ...link, target: "H" }]]) {
    assert.throws(() => checkLedger([link], attempts));
  }
  assert.throws(() => checkLedger([], [link]));

  const confirmed = { pr: 41, 91: "confirmed", 92: "confirmed" };
  checkAzureReport("D", confirmed);
  assert.throws(() => checkAzureReport("D", { ...confirmed, pr: 42 }));
  assert.throws(() => checkAzureReport("D", { ...confirmed, 91: "unknown" }));
  for (const checkpoint of ["A", "B", "C", "E", "F", "G"]) {
    const absent = checkpoint === "E" || checkpoint === "G";
    checkAzureReport(checkpoint, { ...confirmed, 92: absent ? "absent" : "unknown" });
    assert.throws(() => checkAzureReport(checkpoint, confirmed));
    assert.throws(() => checkAzureReport(checkpoint, { ...confirmed, 92: absent ? "unknown" : "absent" }));
  }
});

test("PR pilot keeps confirmed, uncertain and unattempted Azure links on the original PR", () => {
  const to = { ...target, repo: "example/team/repo" };
  const existing = { ...to, number: 17, links: [9] };
  const ids = [2, 3, 4];
  const input = { ...to, request: "pr-create", service: "azure-devops", pushed: true, workItems: ids, allowedLinks: ids };
  const link = id => ["link", { target: to, pr: 17, id }, id === 2 ? true : undefined];
  const previous = simulate({ ...input, existing }, [link(2), link(3)],
    { status: "uncertain", operation: "link", pr: 17, confirmed: [2], unknown: [3], unattempted: [4], observed: [] });
  simulate({ ...input, existing, previous }, [], previous.result);
  simulate({ ...input, previous, existing: { ...existing, number: 18 } }, [], blocked);
  simulate({ ...input, previous }, [], blocked);
  simulate({ ...input, previous, existing: { ...existing, links: [9, 2, 3] } }, [],
    { ...previous.result, confirmed: [2, 3], unknown: [], observed: [2, 3] });
  // An external addition of 4 cannot retroactively turn it into our write.
  simulate({ ...input, previous, existing: { ...existing, links: ids } }, [],
    { ...previous.result, confirmed: [2, 3], unknown: [], observed: ids });

  const partial = { ...existing, links: [2] };
  const destination = { ...to, links: ids };
  const immediate = simulate(input, [["create", destination, partial]],
    { status: "uncertain", operation: "link", pr: 17, confirmed: [2], unknown: [3, 4], unattempted: [], observed: [2] });
  const delayed = simulate(input, [["create", destination, undefined]], { status: "uncertain", operation: "create" });
  const recovered = simulate({ ...input, previous: delayed, existing: partial }, [], immediate.result);
  simulate({ ...input, previous: recovered, existing: { ...existing, links: [3, 4] } }, [],
    { ...immediate.result, confirmed: ids, unknown: [], observed: [3, 4] });
  const complete = { ...existing, links: ids };
  const restored = simulate({ ...input, previous: recovered, existing: complete }, [], reused);
  const createdAll = simulate(input, [["create", destination, complete]], created);
  for (const record of [createdAll, restored]) {
    const lost = simulate({ ...input, previous: record, existing: partial }, [],
      { ...immediate.result, confirmed: ids, unknown: [] });
    simulate({ ...input, previous: lost, existing: complete }, [], reused);
    simulate({ ...input, previous: record, existing: { ...partial, number: 18 } }, [], blocked);
    simulate({ ...input, previous: record }, [], blocked);
  }
});

test("PR pilot limits images to new delivery PRs with separate approvals and a pinned selection", () => {
  const images = [{ role: "Before 1", hash: "before" }, { role: "After 1", hash: "after" }];
  const selection = { target, images };
  const digest = createHash("sha256").update(JSON.stringify(selection)).digest("hex");
  const approvals = images.map(image => ({ target, image, approved: true }));
  const input = { ...publish, selection, digest, approvals };
  simulate(input, [push, create], created);
  simulate({ ...input, request: "pr-create", service: "github", pushed: true }, [create], created);

  const delegated = { ...input, handoff: grant("task-delivery") };
  const attach = ["create", { ...target, images }, { ...open, images }];
  const createdBoth = simulate(delegated, [push, attach], created);
  simulate({ ...input, handoff: grant(combined.request) }, [push, create], created);
  simulate({ ...delegated, existing: open }, [push], reused);
  const empty = { ...open, images: [] };
  const plain = simulate({ ...delegated, existing: empty }, [push], reused);
  const stillPlain = simulate({ ...delegated, previous: plain, existing: open }, [], reused);
  simulate({ ...delegated, previous: stillPlain, existing: empty }, [], reused);
  const moved = { target: { ...target, branch: "other" }, images };
  const duplicate = { target, images: [...images, images[1]] };
  for (const change of [{ digest: "changed" }, { selection: null }, { approvals: approvals.slice(1) },
    { selection: duplicate, digest: createHash("sha256").update(JSON.stringify(duplicate)).digest("hex") },
    { selection: moved, digest: createHash("sha256").update(JSON.stringify(moved)).digest("hex") },
    { approvals: approvals.map(a => ({ ...a, image: { ...a.image, hash: "changed" } })) },
    { approvals: [approvals[0], { ...approvals[1], approved: false }] },
    { approvals: approvals.map(a => ({ ...a, target: { ...target, head: "d".repeat(40) } })) },
    { approvals: approvals.map(a => ({ ...a, target: { ...target, repo: "example/other" } })) }]) {
    simulate({ ...delegated, ...change }, [push], blocked);
  }
  const previous = simulate(delegated, [push, ["create", attach[1], undefined]],
    { status: "uncertain", operation: "create" });
  for (const existing of [open, empty]) {
    simulate({ ...delegated, previous, existing }, [],
      { ...previous.result, pr: 17, images: [], unknownRoles: ["Before 1", "After 1"] });
  }
  const partial = { ...open, images: images.slice(0, 1) };
  const incomplete = simulate(delegated, [push, ["create", attach[1], partial]],
    { status: "uncertain", operation: "create", pr: 17, images: partial.images, unknownRoles: ["After 1"] });
  simulate({ ...delegated, previous: incomplete, existing: partial }, [], incomplete.result);
  simulate({ ...delegated, existing: partial }, [push], incomplete.result);
  const later = simulate({ ...delegated, previous: plain, existing: partial }, [], incomplete.result);
  simulate({ ...delegated, previous: stillPlain, existing: partial }, [], incomplete.result);
  simulate({ ...delegated, previous: later, existing: partial }, [], incomplete.result);
  simulate({ ...delegated, previous: later, existing: empty }, [],
    { ...incomplete.result, missingRoles: ["Before 1"] });
  simulate({ ...delegated, previous: plain, existing: { ...partial, number: 18 } }, [], blocked);
  simulate({ ...delegated, previous: plain, existing: partial, digest: "changed" }, [], blocked);
  simulate({ ...input, previous: plain, existing: partial }, [], blocked);
  const standalone = simulate({ ...input, existing: empty }, [push], reused);
  simulate({ ...input, previous: standalone, existing: partial }, [], reused);
  const recovered = simulate({ ...delegated, previous, existing: partial }, [], incomplete.result);
  simulate({ ...delegated, previous: recovered, existing: open }, [],
    { ...incomplete.result, missingRoles: ["Before 1"] });
  simulate({ ...delegated, previous: recovered, existing: { ...partial, number: 18 } }, [], blocked);
  const complete = { ...open, images };
  const restored = simulate({ ...delegated, previous: recovered, existing: complete }, [], reused);
  const laterComplete = simulate({ ...delegated, previous: plain, existing: complete }, [], reused);
  for (const record of [createdBoth, restored, laterComplete]) {
    const lost = simulate({ ...delegated, previous: record, existing: partial }, [],
      { ...incomplete.result, images, unknownRoles: [], missingRoles: ["After 1"] });
    simulate({ ...delegated, previous: lost, existing: { ...open, images: [] } }, [],
      { ...lost.result, missingRoles: ["Before 1", "After 1"] });
    simulate({ ...delegated, previous: lost, existing: complete }, [], reused);
    simulate({ ...delegated, previous: record, existing: { ...complete, head: "d".repeat(40) } }, [], blocked);
    simulate({ ...delegated, previous: record }, [], blocked);
  }
  simulate({ ...delegated, previous, existing: { ...open, images: [{ ...images[0], hash: "changed" }] } }, [],
    { ...previous.result, pr: 17, images: [], unknownRoles: ["Before 1", "After 1"] });
});

test("PR pilot reuses the existing PR and reconciles a missing Codex receipt without another write", () => {
  const input = { ...combined, existing: open };
  const unknown = ["codex", open, undefined];
  const result = { status: "stop", pr: 17, copilot: "requested", codex: "uncertain" };
  const previous = simulate(input, [push, copilot, unknown], result);
  simulate({ ...input, previous }, [], result);
  // A receipt for an unbound trigger cannot recover which comment was ours.
  simulate({ ...input, previous, receipt: { pr: open, comment: 42, acknowledged: true } }, [], result);
  simulate({ ...input, previous, existing: { ...open, number: 18 } }, [], blocked);
  simulate({ ...input, previous, existing: null }, [], blocked);

  const both = { ...review, provider: "both" };
  const recipientHistory = simulate(both, [copilot, unknown], result);
  simulate({ ...both, previous: recipientHistory }, [], result);
  simulate({ ...both, previous: recipientHistory, provider: "codex" }, [], blocked);
  const failed = { ...acknowledged, status: "stop", copilot: "failed" };
  const firstFailed = simulate(both, [["copilot", open, "failed"], codex], failed);
  simulate({ ...both, previous: firstFailed }, [], failed);
});

test("PR pilot preserves individual outcomes on re-entry, stopping before the next branch", () => {
  const published = [push, create, copilot];
  for (const [reply, outcome] of [["failed", "failed"], [undefined, "uncertain"]]) {
    const previous = simulate(combined, [...published, ["codex", open, reply]],
      { status: "stop", pr: 17, copilot: "requested", codex: outcome });
    simulate({ ...combined, previous, existing: open }, [], previous.result);
  }
  const previous = simulate(combined, [...published, ["codex", open, { comment: 42, acknowledged: false }]],
    { pr: 17, status: "stop", copilot: "requested", codex: "unacknowledged", comment: 42 });
  const receipt = { pr: open, comment: 42, acknowledged: true };
  const resume = { ...combined, previous, existing: open, receipt };
  simulate({ ...resume, branch: "other" }, [], blocked);
  simulate({ ...resume, existing: { ...open, head: "d".repeat(40) } }, [], blocked);
  simulate({ ...resume, receipt: { ...receipt, comment: 43 } }, [], previous.result);
  simulate({ ...resume, receipt: { ...receipt, pr: { ...open, number: 18 } } }, [], previous.result);
  const confirmed = simulate(resume, [], { ...acknowledged, copilot: "requested", next: blocked });
  simulate({ ...resume, previous: confirmed, existing: { ...open, number: 18 } }, [], blocked);

  // Positive control: the second branch really is reachable when both requests succeed.
  const next = { ...target, branch: combined.nextBranch, head: combined.next.head };
  const second = { ...next, number: 18 };
  const both = [...published, codex, ["push", next, next.head], ["create", next, second],
    ["copilot", second, "requested"]];
  const done = simulate(combined, [...both, ["codex", second, { comment: 43, acknowledged: true }]],
    { ...acknowledged, copilot: "requested", next: { pr: 18, copilot: "requested", codex: "acknowledged", comment: 43 } });
  const again = { ...combined, previous: done, existing: open, next: { ...combined.next, existing: second } };
  simulate(again, [], done.result);
  for (const change of [{ nextBranch: "topic/5" }, { nextBranch: undefined }, { next: undefined },
    { next: { ...again.next, head: "d".repeat(40) } },
    { next: { ...again.next, existing: { ...second, number: 19 } } },
    { next: { ...again.next, existing: null } }]) {
    simulate({ ...again, ...change }, [], { ...done.result, next: blocked });
  }
  const pending = simulate(combined, [...both, ["codex", second, { comment: 43, acknowledged: false }]],
    { ...done.result, next: { ...done.result.next, codex: "unacknowledged", status: "stop" } });
  simulate({ ...again, previous: pending, next: { ...again.next, receipt } }, [], pending.result);
  const accepted = { pr: second, comment: 43, acknowledged: true };
  simulate({ ...again, previous: pending, next: { ...again.next, receipt: accepted } }, [], done.result);
});

test("PR pilot resumes only the original, verified and explicitly unattempted next target", () => {
  const save = record => JSON.parse(JSON.stringify(record));
  const input = { ...combined, existing: { ...open, head: "a".repeat(40) }, afterPush: open };
  const { repo, branch, head } = target;
  const nextTarget = { ...target, branch: combined.nextBranch, head: combined.next.head };
  const second = { ...nextTarget, number: 18 };
  const firstResult = { ...acknowledged, copilot: "requested" };
  const complete = { ...firstResult, next: { ...firstResult, pr: 18, comment: 43 } };
  const rest = [["push", nextTarget, nextTarget.head], ["create", nextTarget, second],
    ["copilot", second, "requested"], ["codex", second, { comment: 43, acknowledged: true }]];
  simulate(input, [push, copilot, codex, ...rest], complete);
  let intent;
  assert.throws(() => run(input, (op, destination, data) => {
    assert.deepEqual([op, destination], push.slice(0, 2));
    intent = save({ op, destination, ...data });
    throw new Error("lost receipt");
  }), /lost receipt/);
  const resume = { ...input, previous: intent, remoteTip: { repo, branch, head } };
  const held = { ...firstResult, next: blocked };
  const missing = simulate(resume, [copilot, codex], held);
  const retry = { ...resume, previous: save(missing), existing: open };
  const next = { ...input.next, previous: null }; // independent history checked, no attempts
  const ready = { ...retry, next };
  simulate(retry, [], held);
  for (const drift of [{ nextBranch: "other" }, { next: undefined }, { nextBranch: undefined },
    { verified: false }, { checkedInput: "old", taskInput: "new" }, { clean: false },
    { remoteTip: { repo, branch, head: "other" } },
    { next: { ...next, head } }, { next: { ...next, headRepo: "other" } },
    { next: { ...next, permitted: false } }, { next: { ...next, verified: false } },
    { previous: { ...retry.previous, next: undefined } }]) {
    simulate({ ...ready, ...drift }, [], held);
  }
  simulate({ ...ready, previous: { ...retry.previous, result: { pr: 17 } } }, [], { pr: 17, next: blocked });
  const done = simulate(ready, rest, complete);
  const again = { ...retry, previous: save(done), next: { ...input.next, existing: second } };
  simulate(again, [], complete);
  const childHold = simulate({ ...again, next: { ...again.next, permitted: false } }, [], held);
  simulate({ ...again, previous: save(childHold) }, [], complete);
  simulate({ ...ready, previous: { ...save(done), next: undefined } }, [], held);
  const conflict = simulate({ ...ready, previous: { ...save(done), next: intent.next } }, [], held);
  simulate({ ...ready, previous: save(conflict) }, [], held);
  const independent = { ...next, existing: second, previous: save(done.next) };
  const observed = simulate({ ...ready, next: independent }, [], complete);
  simulate({ ...again, previous: save(observed) }, [], complete);
  const waiting = simulate({ ...resume, next: { ...next, verified: false } }, [copilot, codex], held);
  const denied = simulate({ ...ready, previous: save(waiting), next: { ...next, permitted: false } }, [], held);
  simulate({ ...ready, previous: save(denied) }, rest, complete);
  let interrupted;
  assert.throws(() => run(ready, (op, destination, data) => {
    assert.deepEqual([op, destination], rest[0].slice(0, 2));
    interrupted = save({ op, destination, ...data });
    throw new Error("lost second receipt");
  }), /lost second receipt/);
  const tip = { repo, branch: nextTarget.branch, head: nextTarget.head };
  const secondRetry = { ...retry, previous: interrupted, next: { ...input.next, remoteTip: tip, afterPush: null } };
  simulate(secondRetry, rest.slice(1), complete);
  for (const permitted of [true, false]) {
    const competing = { ...secondRetry.next, previous: done.next };
    let previous = save(simulate({ ...secondRetry, permitted, next: competing }, [], permitted ? held : blocked));
    for (const history of [undefined, null, interrupted.next]) {
      const child = { ...secondRetry.next, previous: history, afterPush: second };
      previous = save(simulate({ ...secondRetry, next: child, previous }, [], held));
    }
  }
  const noOrder = { ...retry.previous, next: undefined };
  simulate({ ...secondRetry, previous: noOrder, next: { ...secondRetry.next, previous: interrupted.next } }, [], held);
  const third = { ...intent.next, scope: { request: combined.request, target: { ...target, branch: "topic/5" } } };
  const longer = { ...independent, previous: { ...done.next, next: third } };
  simulate({ ...retry, previous: noOrder, next: longer }, [], held);
  const hold = save(simulate({ ...resume, verified: false }, [], blocked));
  simulate({ ...resume, previous: hold, next }, [copilot, codex, ...rest], complete);
  const partial = save(simulate({ ...resume, next }, [copilot, ["codex", open, undefined]],
    { pr: 17, copilot: "requested", codex: "uncertain", status: "stop" }));
  assert.equal(partial.next.unattempted, true);
  simulate({ ...ready, previous: partial }, [], partial.result);
});

test("PR pilot binds the next slot before accepting any independent history", () => {
  const save = x => JSON.parse(JSON.stringify(x));
  const first = { ...acknowledged, copilot: "requested" };
  const held = { ...first, next: blocked };
  const third = { ...target, branch: "topic/5", head: "d".repeat(40) };
  const other = { ...publish, ...third, request: combined.request };
  const previous = simulate(other, [["push", third, undefined]], { status: "uncertain", operation: "push" });
  const wrong = { ...combined.next, previous };
  const initial = [push, create, copilot, codex];
  const waiting = simulate({ ...combined, next: { ...combined.next, verified: false } }, initial, held);
  const retry = { ...combined, existing: open, remoteTip: { repo: target.repo, branch: target.branch, head: target.head } };
  const tip = { repo: third.repo, branch: third.branch, head: third.head };
  for (const conflict of [
    simulate({ ...combined, next: wrong }, initial, held),
    simulate({ ...retry, previous: save(waiting), next: wrong }, [], held),
    simulate({ ...retry, previous: save(waiting), next: wrong, permitted: false }, [], blocked),
  ]) {
    assert.equal(conflict.next.scope.target.branch, combined.nextBranch);
    const next = { ...other, previous: null, remoteTip: tip, afterPush: null };
    const changed = simulate({ ...retry, previous: save(conflict), nextBranch: third.branch, next }, [], held);
    simulate({ ...retry, previous: save(changed), next: { ...combined.next, previous: null } }, [], held);
  }
});

test("PR pilot rechecks a completed prefix through repeated holds without resending either review", () => {
  const save = x => JSON.parse(JSON.stringify(x));
  const first = { ...acknowledged, copilot: "requested" };
  const held = { ...first, next: blocked };
  const retry = { ...combined, existing: open, next: { ...combined.next, previous: null },
    remoteTip: { repo: target.repo, branch: target.branch, head: target.head } };
  let previous = save(simulate({ ...combined, next: { ...combined.next, verified: false } },
    [push, create, copilot, codex], held));
  for (const change of [{ permitted: false }, { branch: "other" }, { existing: null },
    { existing: { ...open, number: 19 } }, { permitted: false }]) {
    previous = save(simulate({ ...retry, previous, ...change }, [], blocked));
  }
  previous = save(simulate({ ...retry, previous, verified: false }, [], held));
  const child = { ...target, branch: combined.nextBranch, head: combined.next.head };
  const second = { ...child, number: 18 };
  simulate({ ...retry, previous }, [["push", child, child.head], ["create", child, second],
    ["copilot", second, "requested"], ["codex", second, { comment: 43, acknowledged: true }]],
    { ...first, next: { ...first, pr: 18, comment: 43 } });
});

function series(n, next) {
  const tip = { repo: target.repo, branch: "topic/" + n, head: String(n).repeat(40) };
  const pr = { ...tip, base: target.base, number: n };
  return { ...publish, ...tip, request: combined.request, existing: pr, afterPush: pr,
    remoteTip: tip, previous: null, ...(next && { nextBranch: next.branch, next }) };
}

function seriesSteps(input, acknowledged = true) {
  const pr = input.existing;
  return [["push", { ...input.remoteTip, base: input.base }, input.head],
    ["copilot", pr, "requested"], ["codex", pr, { comment: pr.number + 100, acknowledged }]];
}

const receiptFor = pr => ({ pr, copilot: "requested", codex: "acknowledged", comment: pr + 100 });
const reload = record => JSON.parse(JSON.stringify(record));

test("PR calls compare a combined batch with explicit publication and recipient handoffs", () => {
  const second = series(2);
  const first = series(1, second);
  const receipt = { pr: first.existing, comment: 101, acknowledged: true };

  // The explicit caller has to retain publication and pass the verified PR on.
  function publishForReview(input) {
    const { existing, remoteTip } = input;
    const published = simulate({ ...publish, ...remoteTip, existing }, [seriesSteps(input)[0]],
      { status: "reused", pr: existing.number });
    const pr = { ...published.scope.target, number: published.result.pr };
    assert.deepEqual(pr, existing);
    return { ...review, provider: "both", pr };
  }

  const [push, copilot, pending] = seriesSteps(first, false);
  for (const [reply, outcome] of [["failed", "failed"], [undefined, "uncertain"], [pending[2], "unacknowledged"]]) {
    const requests = [copilot, ["codex", first.existing, reply]];
    const stopped = { status: "stop", pr: 1, copilot: "requested", codex: outcome };
    if (reply?.comment) stopped.comment = 101;
    const separate = publishForReview(first);
    let batch = simulate(first, [push, ...requests], stopped);
    let recipients = simulate(separate, requests, stopped);
    for (const change of [{ permitted: false }, {}, { receipt: { ...receipt, comment: 102 } },
      { receipt: { ...receipt, pr: second.existing } }]) {
      const expected = change.permitted === false ? blocked : stopped;
      batch = simulate({ ...first, previous: reload(batch), ...change }, [], expected);
      recipients = simulate({ ...separate, previous: reload(recipients), ...change }, [], expected);
      assert.equal(batch.next.unattempted, true);
    }
    // An acknowledgement can settle only the original known trigger.
    const ready = outcome === "unacknowledged";
    const resumed = simulate({ ...first, previous: reload(batch), receipt }, ready ? seriesSteps(second) : [],
      ready ? { ...receiptFor(1), next: receiptFor(2) } : stopped);
    const { result } = simulate({ ...separate, previous: reload(recipients), receipt }, [], ready ? receiptFor(1) : stopped);
    if (!result.status) {
      const next = simulate(publishForReview(second), seriesSteps(second).slice(1), receiptFor(2));
      assert.deepEqual(resumed.result, { ...result, next: next.result });
    }
  }
});

for (const [route, fork] of [[combined.request, false], [publish.request, false],
  [combined.request, true], [publish.request, true]]) {
  test("PR review recovery carries both PRs through interruptions after " + route + (fork ? " on a fork" : ""), () => {
    const first = { ...series(1), request: route, attempt: "request-1" };
    const [push] = seriesSteps(first);
    if (fork) {
      first.headRepo = "fork/project";
      first.remoteTip = { ...first.remoteTip, repo: first.headRepo };
      first.existing = { ...first.existing, headRepo: "Fork/Project" };
      first.afterPush = first.existing;
      push[1].headRepo = first.headRepo;
    }
    const beforePush = { ...first.existing, head: "a".repeat(40) };
    const current = series(2).existing;
    const second = { target: current, handoff: grant("github-pr-codex-review-cycle", { pr: current, provider: "codex" }) };
    const receipt = { pr: first.existing, comment: 101, acknowledged: true };
    const copilot = ["copilot", first.existing, "requested"];
    const review = { pr: current, trigger: 102, id: 23, thread: 24 };
    const fixed = { ...current, head: "f".repeat(40) };
    const item = { pr: fixed, thread: 24 };
    const published = { current: fixed, review, verified: fixed, thread: { item, open: true, humanObjection: null } };
    const replied = { ...published, thread: { ...published.thread, replyId: 25 } };

    // Every turn gets only its observations and the previous serialized return.
    // Check all attempts, including unanswered ones, before providing responses.
    function turn(previous, seen, expected, ...steps) {
      // Only the initial lookup sees the old tip. Every resume reads PR 1 again.
      const lookup = previous.requests ? { ...first, afterPush: null } : { ...first, existing: beforePush };
      const outcome = resume({ first: lookup, second }, reload(previous), { current, ...seen }, (op, to) => {
        const [action, destination, response] = steps.shift() ?? [];
        assert.deepEqual([op, to], [action, destination]);
        return structuredClone(response);
      });
      assert.deepEqual(steps, []);
      assert.equal(outcome.status, expected);
      return outcome;
    }

    // Losing the original post ID is different from waiting for its acknowledgement.
    const originalPost = { attempt: "request-1", pr: first.existing, comment: 101 };
    let state = turn({}, {}, "requests", push, copilot, ["codex", first.existing]);
    state = turn(state, {}, "requests");
    state = turn(state, { receipt }, "requests");
    state = turn(state, { receipt, originalPost: { ...originalPost, attempt: "other" } }, "requests");
    state = turn(state, { receipt, originalPost: { ...originalPost, pr: current } }, "requests");
    state = turn(state, { receipt, originalPost: { ...originalPost, pr: beforePush } }, "requests");
    state = turn(state, { originalPost }, "requests");
    state = turn(state, { receipt: { ...receipt, pr: beforePush } }, "requests");
    state = turn(state, { receipt: { ...receipt, pr: current } }, "requests");
    state = turn(state, { receipt, current: fixed }, "target");
    state = turn(state, { receipt }, "review", ["codex", current, { comment: 102, acknowledged: true }]);
    state = turn(state, {}, "review");
    state = turn(state, { review: { ...review, pr: first.existing } }, "review");
    state = turn(state, { review: { ...review, pr: fixed } }, "review");
    state = turn(state, { review: { ...review, trigger: 101 } }, "review");
    assert.equal(state.spent ?? 0, 0);
    // Even the right review for the original trigger cannot cover a new PR tip.
    const moved = { current: { ...current, head: "d".repeat(40) }, review };
    const waiting = turn(state, moved, "review");
    assert.equal(turn(waiting, moved, "review").spent ?? 0, 0);
    state = turn(state, { review }, "verification", ["repair", review, fixed.head]);
    state = turn(state, { review, verified: current }, "verification");
    state = turn(state, { review, verified: fixed }, "readback", ["publish", fixed]);
    state = turn(state, { review, verified: fixed }, "readback");
    state = turn(state, { ...published, review: { ...review, id: 99 } }, "evidence");
    state = turn(state, { ...published, thread: { ...published.thread, item: { ...item, thread: 99 } } }, "thread");
    const uncertain = turn(state, published, "reply", ["reply", item]);
    turn(uncertain, published, "reply");
    state = turn(state, published, "reply", ["reply", item, 25]);
    state = turn(state, published, "reply");
    const unresolved = turn(state, replied, "resolution", ["resolve", item]);
    turn(unresolved, { ...replied, retry: true }, "resolution");
    state = turn(state, replied, "resolution", ["resolve", item, "failed"]);
    state = turn(state, replied, "resolution");
    turn(state, { ...replied, retry: true, thread: { item, open: true, replyId: 25 } }, "thread");
    // A late objection invalidates the decision, even with the same head and
    // explicit retry permission. An older snapshot cannot restore it on resume.
    const disputed = { ...replied, retry: true, thread: { ...replied.thread, humanObjection: 26 } };
    const held = turn(state, disputed, "reassess");
    const resumed = turn(held, { ...replied, retry: true }, "reassess");
    assert.equal(resumed.reply, 25);
    assert.equal(resumed.resolution, "failed");
    assert.equal(resumed.humanObjection, 26);

    // Control from the same failed attempt, with no intervening objection.
    state = turn(state, { ...replied, retry: true }, "resolution", ["resolve", item, true]);
    state = turn(state, { ...replied, retry: true }, "resolution");
    const closed = { ...replied, thread: { ...replied.thread, open: false } };
    state = turn(state, closed, "local review");
    assert.equal(state.spent, 1);
    const limits = { localReviewRounds: null, hostedReviewRounds: 1, extraLocalReviewRounds: 0, extraHostedReviewRounds: 0 };
    state = turn(state, { ...closed, localHead: fixed.head, limits }, "round limit");
    turn(state, { ...closed, localHead: fixed.head, limits: { ...limits, extraHostedReviewRounds: 1 } }, "request decision");
  });
}

function interruptedPush(input, script) {
  let previous;
  assert.throws(() => run(input, (op, destination, data) => {
    const [name, to, reply] = script.shift();
    assert.deepEqual([op, destination], [name, to]);
    if (script.length) return reply;
    assert.equal(op, "push");
    previous = reload({ op, destination, ...data });
    throw new Error("lost push");
  }), /lost push/);
  return previous;
}

for (const provider of ["github", "azure-devops"]) {
  test(provider + " PR pilot resumes unanswered publication operations after serialized holds", () => {
    const input = { ...publish, request: "pr-publish", service: provider };
    const observed = { ...open, links: [] };
    const remoteTip = { repo: target.repo, branch: target.branch, head: target.head };
    const missing = { status: "uncertain", operation: "push" };
    const lostPush = simulate(input, [["push", target, undefined]], missing);
    const update = simulate({ ...input, existing: observed }, [["push", target, undefined]], missing);
    const lostCreate = simulate(input, [push, ["create", target, undefined]], { status: "uncertain", operation: "create" });
    for (const [record, existing] of [
      [interruptedPush(input, [push]), null], [lostPush, null], [update, observed], [lostCreate, observed],
    ]) {
      const resume = { ...input, remoteTip, existing, afterPush: existing };
      const pending = existing ? [] : [["create", target, observed]];
      const direct = simulate({ ...resume, previous: reload(record) }, pending, existing ? reused : created);
      let previous = reload(record);
      for (const hold of [{ request: "pr-create", service: provider }, { branch: "other" }, { permitted: false }]) {
        previous = reload(simulate({ ...resume, previous, ...hold }, [], blocked));
      }
      const done = simulate({ ...resume, previous }, pending, direct.result);
      assert.deepEqual(done, direct);
      simulate({ ...resume, previous: reload(done), existing: observed }, [], direct.result);
    }
  });
}

test("PR pilot keeps the original batch across repeated changes of request", () => {
  const b = series(2), a = series(1, b);
  const first = seriesSteps(a), second = seriesSteps(b);
  const complete = { ...receiptFor(1), next: receiptFor(2) };
  const waiting = simulate({ ...a, next: { ...b, verified: false } }, first, { ...receiptFor(1), next: blocked });
  const done = simulate(a, [...first, ...second], complete);
  const single = simulate(series(1), first, receiptFor(1));
  const c = series(3);
  const unrelated = series(1, { ...c, previous: simulate(c, seriesSteps(c), receiptFor(3)) });
  for (const previous of [single, waiting, done]) {
    const changed = reload(simulate({ ...unrelated, request: "pr-publish", previous }, [], blocked));
    assert.deepEqual(changed.next, previous.next);
    assert.equal(changed.end, previous.end);
  }
  const sameTarget = { ...a, request: "pr-publish", next: { ...b, previous: done.next } };
  const confirmed = simulate({ ...sameTarget, previous: waiting }, [], blocked);
  simulate({ ...a, previous: reload(confirmed) }, [], complete);
  const other = reload(done.next);
  other.result.comment++;
  other.progress.reviews.comment++;
  for (const previous of [single, other, { ...done.next, progress: {} }]) {
    const conflict = simulate({ ...sameTarget, previous: done, next: { ...b, previous } }, [], blocked);
    simulate({ ...a, previous: reload(conflict) }, [], { ...receiptFor(1), next: blocked });
  }
  const uncertain = simulate(a, [["push", first[0][1], undefined]], { status: "uncertain", operation: "push" });
  const intent = interruptedPush(a, [first[0]]);
  for (const previous of [{ ...intent, result: null }, { ...intent, destination: undefined }]) {
    const held = simulate({ ...publish, previous: reload(previous) }, [], blocked);
    simulate({ ...a, previous: reload(held) }, [], blocked);
  }
  for (const [record, pending] of [
    [waiting, second], [done, []], [uncertain, [...first.slice(1), ...second]],
    [intent, [...first.slice(1), ...second]],
    [interruptedPush(a, [...first, second[0]]), second.slice(1)],
  ]) {
    let previous = reload(record);
    simulate({ ...a, previous }, pending, complete);
    for (const request of ["pr-publish", "pr-create", "github-pr-review-request"]) {
      previous = reload(simulate({ ...series(1), request, previous }, [], blocked));
      assert.deepEqual(previous.next, record.next);
    }
    previous = reload(simulate({ ...a, previous, permitted: false }, [], blocked));
    const resumed = simulate({ ...a, previous }, pending, complete);
    simulate({ ...a, previous: reload(resumed) }, [], complete);
  }
});

test("PR pilot matches independent history by target when a changed request skips a branch", () => {
  const c = series(3), b = series(2, c), a = series(1, b);
  const independent = simulate(c, seriesSteps(c), receiptFor(3));
  const waiting = simulate({ ...a, next: { ...b, verified: false } }, seriesSteps(a),
    { ...receiptFor(1), next: blocked });
  const lost = interruptedPush(a, [...seriesSteps(a), ...seriesSteps(b), seriesSteps(c)[0]]);
  const complete = { ...receiptFor(1), next: { ...receiptFor(2), next: receiptFor(3) } };
  const conflict = { ...receiptFor(1), next: { ...receiptFor(2), next: blocked } };
  const third = { ...c, previous: independent };
  for (const next of [series(2, third), third, series(4, third)]) {
    const change = { ...series(1, next), request: "pr-publish" };
    const held = reload(simulate({ ...change, previous: reload(waiting) }, [], blocked));
    const done = simulate({ ...a, previous: held }, seriesSteps(b), complete);
    simulate({ ...a, previous: reload(done) }, [], complete);
    const stopped = reload(simulate({ ...change, previous: reload(lost) }, [], blocked));
    simulate({ ...a, previous: stopped }, [], conflict);
  }
});

test("PR pilot accepts the same independent receipt across an interrupted later push", () => {
  const c = series(3), b = series(2, c), a = series(1, b);
  const independent = simulate(series(2), seriesSteps(b), receiptFor(2));
  const input = { ...a, next: { ...b, previous: independent } };
  const previous = interruptedPush(input, [...seriesSteps(a), seriesSteps(c)[0]]);
  const complete = { ...receiptFor(1), next: { ...receiptFor(2), next: receiptFor(3) } };
  const reviews = seriesSteps(c).slice(1);
  const suffix = interruptedPush(b, [...seriesSteps(b), seriesSteps(c)[0]]);
  for (const source of [a, input, { ...a, next: { ...b, previous: suffix } }]) {
    const resumed = simulate({ ...source, previous: reload(previous) }, reviews, complete);
    simulate({ ...input, previous: reload(resumed) }, [], complete);
  }
  const other = reload(independent);
  other.result.comment++;
  other.progress.reviews.comment++;
  const wrongPush = reload(suffix);
  wrongPush.destination = seriesSteps(b)[0][1];
  const extra = { ...independent, op: "push", destination: wrongPush.destination };
  for (const history of [other, wrongPush, extra]) {
    const conflict = simulate({ ...a, previous, next: { ...b, previous: history } }, [],
      { ...receiptFor(1), next: blocked });
    const held = simulate({ ...publish, previous: reload(conflict) }, [], blocked);
    simulate({ ...a, previous: reload(held) }, [], conflict.result);
  }
  // The same script must detect a missing, extra or misdirected attempt.
  for (const wrong of [reviews.slice(0, 1), [...reviews, reviews[0]], seriesSteps(b).slice(1)]) {
    assert.throws(() => simulate({ ...input, previous: reload(previous) }, wrong, complete), assert.AssertionError);
  }
});

test("PR pilot reconciles complete independent suffixes and never fills in missing receipts with new work", () => {
  const d = series(4), c = series(3, d), b = series(2, c), a = series(1, b);
  const first = seriesSteps(a);
  const held = { ...receiptFor(1), next: blocked };
  const waiting = simulate({ ...a, next: { ...b, verified: false } }, first, held);
  for (const acknowledged of [true, false]) {
    const last = acknowledged ? receiptFor(4) : { ...receiptFor(4), codex: "unacknowledged", status: "stop" };
    const suffix = { ...receiptFor(2), next: { ...receiptFor(3), next: last } };
    const history = reload(simulate(b, [...seriesSteps(b), ...seriesSteps(c), ...seriesSteps(d, acknowledged)], suffix));
    for (const previous of [null, reload(waiting)]) {
      const input = { ...a, previous, next: { ...b, previous: history } };
      const done = simulate(input, previous ? [] : first, { ...receiptFor(1), next: suffix });
      simulate({ ...a, previous: reload(done) }, [], done.result);
      for (const gap of ["next", "tail", "both", "drift", "contradictory end"]) {
        const broken = reload(history);
        if (gap === "next" || gap === "both") delete broken.next;
        if (gap === "both") delete broken.result.next;
        if (gap === "tail") delete broken.next.next;
        if (gap === "drift") broken.next.next.scope.target.branch = "other";
        if (gap === "contradictory end") {
          delete broken.next.next;
          broken.next.end = true;
        }
        const script = previous ? [] : [...first];
        const stopped = run({ ...input, next: { ...b, previous: broken } }, (op, destination) => {
          const [name, to, reply] = script.shift() ?? [];
          assert.deepEqual([op, destination], [name, to]);
          return reply;
        });
        assert.deepEqual(script, []);
        let result = stopped.result;
        while (result.next) result = result.next;
        assert.equal(result.status, "blocked");
        simulate({ ...a, previous: reload(stopped) }, [], stopped.result);
      }
    }
  }
});

test("PR pilot compares the same independent receipt with and without a later target on hold", () => {
  const c = series(3), b = series(2, c), a = series(1, b);
  const held = { ...receiptFor(1), next: { ...receiptFor(2), next: blocked } };
  const complete = { ...receiptFor(1), next: { ...receiptFor(2), next: receiptFor(3) } };
  for (const standalone of [true, false]) {
    const previous = standalone ? simulate(series(2), seriesSteps(b), receiptFor(2))
      : simulate(b, [...seriesSteps(b), ...seriesSteps(c)], complete.next);
    const input = { ...a, next: { ...b, previous: reload(previous) } };
    const paused = simulate({ ...input, next: { ...input.next, next: { ...c, permitted: false } } }, seriesSteps(a), held);
    const done = simulate({ ...input, previous: reload(paused) }, standalone ? seriesSteps(c) : [], complete);
    simulate({ ...input, previous: reload(done) }, [], complete);
  }
});

test("PR pilot resumes successive interrupted pushes from the latest completed prefix", () => {
  const d = series(4), c = series(3, d), b = series(2, c), a = series(1, b);
  const expected = { ...receiptFor(1), next: { ...receiptFor(2), next: { ...receiptFor(3), next: receiptFor(4) } } };
  const script = [...seriesSteps(a), ...seriesSteps(b), ...seriesSteps(c), ...seriesSteps(d)];
  let previous;
  const reply = (op, destination, data) => {
    const [name, to, value] = script.shift();
    assert.deepEqual([op, destination], [name, to]);
    if (op === "push" && to.branch === b.branch) return;
    if (op === "push" && (to.branch === c.branch || to.branch === d.branch)) {
      previous = reload({ op, destination, ...data });
      throw new Error("lost push");
    }
    return value;
  };
  previous = reload(run(a, reply));
  assert.equal(previous.result.next.operation, "push");
  for (const input of [c, d]) {
    assert.throws(() => run({ ...a, previous }, reply), /lost push/);
    let cursor = previous;
    while (cursor.next?.result) cursor = cursor.next;
    assert.equal(cursor.next.destination.branch, input.branch);
    for (const change of [{ permitted: false }, { existing: null }, { permitted: false }]) {
      previous = reload(simulate({ ...a, previous, ...change }, [], blocked));
    }
  }
  const complete = run({ ...a, previous }, reply);
  assert.deepEqual(script, []);
  assert.deepEqual(complete.result, expected);
  simulate({ ...a, previous: reload(complete) }, [], expected);
});

test("PR pilot rejects a missing tail even after a standalone receipt or an uncertain intermediate push", () => {
  const d = series(4), c = series(3, d), b = series(2, c), a = series(1, b);
  const last = simulate(d, seriesSteps(d), receiptFor(4));
  const pending = simulate({ ...b, next: { ...c, next: { ...d, previous: last } } },
    [...seriesSteps(b), ["push", seriesSteps(c)[0][1], undefined]],
    { ...receiptFor(2), next: { status: "uncertain", operation: "push" } });
  const standalone = simulate(series(3), seriesSteps(c), receiptFor(3));
  let intent;
  assert.throws(() => run({ ...b, next: { ...c, previous: standalone } }, (op, destination, data) => {
    if (destination.branch === b.branch) return seriesSteps(b).find(([name]) => name === op)[2];
    assert.equal(op, "push");
    assert.equal(destination.branch, d.branch);
    intent = reload({ op, destination, ...data });
    throw new Error("lost receipt");
  }), /lost receipt/);
  const complete = { ...receiptFor(1), next: { ...receiptFor(2), next: { ...receiptFor(3), next: receiptFor(4) } } };
  for (const history of [pending, intent]) {
    const input = previous => ({ ...a, next: { ...b, previous } });
    const reviews = seriesSteps(history === pending ? c : d).slice(1);
    simulate(input(reload(history)), [...seriesSteps(a), ...reviews], complete);
    const lost = reload(history);
    delete lost.next.next;
    const held = { ...receiptFor(1), next: { ...receiptFor(2), next: blocked } };
    const stopped = simulate(input(lost), seriesSteps(a), held);
    simulate({ ...a, previous: reload(stopped) }, [], held);
  }
});

test("PR pilot checks every earlier tip before any new writes, including after an uncertain push", () => {
  const d = series(4), c = series(3, d), b = series(2, c), a = series(1, b);
  const complete = { ...receiptFor(1), next: { ...receiptFor(2), next: { ...receiptFor(3), next: receiptFor(4) } } };
  const held = { ...receiptFor(1), next: { ...receiptFor(2), next: { ...receiptFor(3), next: blocked } } };
  const prefix = [...seriesSteps(a), ...seriesSteps(b), ...seriesSteps(c)];
  for (const uncertain of [false, true]) {
    const start = reload(a);
    start.next.next.next.verified = uncertain;
    const script = uncertain ? [...prefix, ["push", seriesSteps(d)[0][1], undefined]] : prefix;
    const expected = reload(held);
    if (uncertain) expected.next.next.next = { status: "uncertain", operation: "push" };
    let previous = reload(simulate(start, script, expected));
    const wrong = reload({ ...a, previous });
    wrong.previous.progress.confirmedPush.head = "other";
    wrong.remoteTip.head = "other";
    simulate(wrong, [], { ...receiptFor(1), next: blocked });
    for (const depth of [0, 1, 2]) {
      const input = reload(a);
      const current = [input, input.next, input.next.next][depth];
      delete current.remoteTip;
      previous = reload(simulate({ ...input, previous }, [], held));
    }
    simulate({ ...a, previous }, seriesSteps(d).slice(uncertain ? 1 : 0), complete);
  }
});

test("PR pilot keeps later confirmations when a prior unattempted slot is presented again", () => {
  const d = series(4), c = series(3, d), b = series(2, c), a = series(1, b);
  const older = simulate({ ...b, next: { ...c, verified: false } }, seriesSteps(b), { ...receiptFor(2), next: blocked });
  const single = simulate(series(2), seriesSteps(b), receiptFor(2));
  const confirmed = simulate(series(3), seriesSteps(c), receiptFor(3));
  const held = { ...receiptFor(1), next: { ...receiptFor(2), next: { ...receiptFor(3), next: blocked } } };
  const next = { ...b, previous: older, next: { ...c, previous: confirmed, next: { ...d, verified: false } } };
  const paused = simulate({ ...a, next }, seriesSteps(a), held);
  const complete = { ...receiptFor(1), next: { ...receiptFor(2), next: { ...receiptFor(3), next: receiptFor(4) } } };
  for (const history of [undefined, older, single]) {
    const input = { ...a, next: { ...b, previous: history, next: { ...c, previous: confirmed } } };
    const done = simulate({ ...input, previous: reload(paused) }, seriesSteps(d), complete);
    simulate({ ...input, previous: reload(done) }, [], complete);
  }
});

test("PR pilot compares the receipt behind a temporary hold without accepting missing or conflicting history", () => {
  const c = series(3), b = series(2, c), a = series(1, b);
  const sent = simulate(series(2), seriesSteps(b), receiptFor(2));
  const held = reload(simulate({ ...series(2), previous: sent, permitted: false }, [], blocked));
  const next = { ...b, previous: held, next: { ...c, verified: false } };
  const waiting = { ...receiptFor(1), next: { ...receiptFor(2), next: blocked } };
  const previous = reload(simulate({ ...a, next }, seriesSteps(a), waiting));
  const complete = { ...receiptFor(1), next: { ...receiptFor(2), next: receiptFor(3) } };
  for (const history of [undefined, sent, held]) {
    const input = { ...a, previous, next: { ...b, previous: history } };
    const done = simulate(input, seriesSteps(c), complete);
    simulate({ ...input, previous: reload(done) }, [], complete);
  }
  const missing = reload(sent);
  delete missing.progress.reviews;
  const other = reload(held);
  other.progress.reviews.comment++;
  const inconsistent = reload(sent);
  inconsistent.result.pr++;
  for (const history of [missing, other, inconsistent]) {
    const conflict = simulate({ ...a, previous, next: { ...b, previous: history } }, [],
      { ...receiptFor(1), next: blocked });
    simulate({ ...a, previous: reload(conflict) }, [], conflict.result);
  }
});

test("PR pilot keeps conflicting receipts blocked through target and permission changes", () => {
  const b = series(2), a = series(1, b);
  const pending = simulate({ ...a, next: { ...b, permitted: false } }, seriesSteps(a),
    { ...receiptFor(1), next: blocked });
  const mismatch = reload(pending);
  mismatch.result.comment++;
  const malformed = reload(pending);
  malformed.result = blocked;
  malformed.progress.reviews = { status: "uncertain", operation: "push" };
  const substituted = reload(pending);
  substituted.result = blocked;
  substituted.progress.reviews.pr = 99;
  simulate({ ...a, previous: substituted, existing: { ...a.existing, number: 99 } }, [], blocked);
  const partial = reload(pending);
  partial.result = blocked;
  partial.progress.reviews.codex = "unacknowledged";
  const receipt = { pr: a.existing, comment: 101, acknowledged: true };
  simulate({ ...a, previous: partial, receipt }, [], blocked);
  for (const previous of [mismatch, malformed, reload(run({ ...a, previous: mismatch }, assert.fail))]) {
    let history = previous;
    for (const change of [{ branch: "other" }, { permitted: false }, {}, {}]) {
      history = reload(run({ ...a, previous: history, ...change }, assert.fail));
      assert.ok(history.result.status === "blocked" || history.result.next?.status === "blocked");
    }
  }
});

test("PR pilot reconciles a standalone acknowledgement for exactly the selected reviewers", () => {
  const receipt = { pr: open, comment: 42, acknowledged: true };
  for (const provider of ["codex", "both"]) {
    const input = { ...review, provider };
    const first = provider === "both" ? [copilot] : [];
    const expected = provider === "both" ? { ...acknowledged, copilot: "requested" } : acknowledged;
    simulate(input, [...first, codex], expected);
    const sent = { ...expected, codex: "unacknowledged", status: "stop" };
    const delayed = ["codex", open, { comment: 42, acknowledged: false }];
    let previous = reload(simulate(input, [...first, delayed], sent));
    for (const change of [{ provider: "copilot" }, { permitted: false }]) {
      previous = reload(simulate({ ...input, previous, receipt, ...change }, [], blocked));
    }
    simulate({ ...input, previous, receipt: { ...receipt, comment: 43 } }, [], sent);
    const done = simulate({ ...input, previous, receipt }, [], expected);
    simulate({ ...input, previous: reload(done) }, [], expected);
  }
});

test("PR pilot keeps a late acknowledgement through repeated holds while partial success still stops", () => {
  const b = series(2, series(3));
  const receipt = { pr: b.existing, comment: 102, acknowledged: true };
  const sent = { ...receiptFor(2), codex: "unacknowledged", status: "stop" };
  const partial = { ...sent, copilot: "failed" };
  const [push, , codex] = seriesSteps(b, false);
  const failed = simulate(b, [push, ["copilot", b.existing, "failed"], codex], partial);
  simulate({ ...b, previous: reload(failed), receipt }, [], { ...partial, codex: "acknowledged" });
  for (const input of [series(2), b]) {
    const rest = input.next ? seriesSteps(input.next) : [];
    const confirmed = input.next ? { ...receiptFor(2), next: receiptFor(3) } : receiptFor(2);
    simulate(input, [...seriesSteps(input), ...rest], confirmed);
    const pending = reload(simulate(input, seriesSteps(b, false), sent));
    for (const wrong of [{ ...receipt, comment: 103 }, { ...receipt, pr: series(3).existing }]) {
      simulate({ ...input, previous: pending, receipt: wrong }, [], sent);
    }
    const narrowed = reload(simulate({ ...input, previous: pending, request: publish.request }, [], blocked));
    if (input.next) {
      const missing = { ...narrowed, next: { scope: narrowed.next.scope, result: blocked, end: true } };
      for (const change of [{ verified: false }, { remoteTip: null }, { nextBranch: "other" },
        { previous: missing }, { next: { ...input.next, previous: undefined } }]) {
        simulate({ ...input, previous: narrowed, receipt, ...change }, [], { ...receiptFor(2), next: blocked });
      }
      const resume = { ...input, previous: narrowed, receipt };
      for (const wrong of [rest.slice(1), [...rest, rest[0]], seriesSteps(input)]) {
        assert.throws(() => simulate(resume, wrong, confirmed), assert.AssertionError);
      }
    }
    let previous = reload(simulate({ ...input, previous: narrowed, receipt }, rest, confirmed));
    for (const change of [{ permitted: false }, { existing: null }, { branch: "other" }]) {
      previous = reload(simulate({ ...input, previous, ...change }, [], blocked));
      previous = reload(simulate({ ...input, previous }, [], confirmed));
    }
    const child = { ...b, previous };
    const result = { ...receiptFor(1), next: { ...receiptFor(2), next: receiptFor(3) } };
    const remaining = input.next ? [] : seriesSteps(b.next);
    const joined = simulate(series(1, child), [...seriesSteps(series(1)), ...remaining], result);
    simulate({ ...series(1, child), previous: reload(joined) }, [], result);
  }
});

test("PR pilot never discards a child's independent history when composing a batch", () => {
  const child = { ...combined.next, request: combined.request, branch: combined.nextBranch };
  const second = { ...target, head: child.head, branch: child.branch, number: 18 };
  const pending = { pr: 18, copilot: "requested", codex: "unacknowledged", comment: 43, status: "stop" };
  const previous = simulate({ ...child, existing: second }, [
    ["push", { ...target, head: child.head, branch: child.branch }, child.head],
    ["copilot", second, "requested"], ["codex", second, { comment: 43, acknowledged: false }],
  ], pending);
  const next = { ...child, existing: second, previous };
  const firstOnly = [push, create, copilot, codex];
  const result = { ...acknowledged, copilot: "requested", next: pending };
  const batch = simulate({ ...combined, next }, firstOnly, result);
  simulate({ ...combined, next: { ...next, existing: open } }, firstOnly, { ...result, next: blocked });
  const again = { ...combined, existing: open, previous: batch, next };
  simulate(again, [], result);
  const receipt = { pr: second, comment: 43, acknowledged: true };
  const accepted = simulate({ ...again, next: { ...next, receipt } }, [],
    { ...result, next: { pr: 18, copilot: "requested", codex: "acknowledged", comment: 43 } });
  simulate({ ...again, previous: accepted }, [], { ...result, next: blocked });
  simulate({ ...again, previous: accepted, next: { ...next, previous: accepted.next } }, [], accepted.result);
  const first = simulate({ ...combined, nextBranch: undefined }, firstOnly, { ...acknowledged, copilot: "requested" });
  simulate({ ...again, previous: first }, [], result);
});

test("delegated authorization has one home that the PR skills link", async () => {
  const commonRaw = await localSkill("delivery-common", "SKILL.md");
  const common = flatText(commonRaw);
  assert.match(commonRaw, /^description: .*Also states the delegated authorization rule that the PR, review request, and delivery skills link\.$/m);
  assert.match(common, /approvals; \[Delegated Authorization\]\(#delegated-authorization\) says how those approvals pass to the skills it calls\./);
  const home = flatText(sectionOf(commonRaw, "Delegated Authorization") ?? "");
  assert.match(home, /A delegated call carries the user's actual request, the exact target, and the existing approvals\./);
  assert.match(home, /the called skill acts only within them and, before an action they do not cover, prepares the concrete result and asks for the missing approval\./);
  assert.match(home, /A skill reference, automatic selection, or automatic discovery authorizes nothing\./);
  assert.match(home, /Reuse approval already given for the same scope instead of asking again\./);
  assert.match(home, /Each called skill keeps its own approval model/);

  const skills = {
    "pr-publish": /the exact target is the target branches\. Subject to governing approval instructions, treat the explicit publication request as approval for ordinary non-destructive commits/,
    "pr-create": /the exact target is the branch and base, for PR creation\..*the exact target is the branch and target branch, for PR creation or update\./,
    "github-pr-review-request": /the exact target is the PR and the selected providers\./,
    "github-pr-codex-review-cycle": /the exact target is the requested feature branches\. Honor stricter applicable approval instructions\./,
    "github-pr-publish-and-ai-review-request": /Apply its approval model to the requested publication; delegated calls follow/,
  };
  for (const [name, kept] of Object.entries(skills)) {
    const text = flatText(await localSkill(name, "SKILL.md"));
    assert.ok(text.includes(delegationLink), `${name}: links Delegated Authorization`);
    assert.match(text, kept, `${name}: keeps its target and approval scope`);
    assert.doesNotMatch(text, /must forward|forward the actual|automatic (selection|discovery) is insufficient|does not authorize a GitHub write|reference to this skill alone|Pass through existing authorization/, `${name} restates delegated authorization`);
  }
});

test("both publication workflows follow the same ordered checks before writing", async () => {
  const link = "[PR publication](../delivery-common/references/pr-publication.md)";
  const shared = await localSkill("delivery-common", "references", "pr-publication.md");
  assert.match(flatText(sectionOf(shared, "Targets")), /current worktree and branch.*sequentially.*stop on the first failure.*Interrupted publication/);
  const sequence = sectionOf(shared, "Publish each target");
  const rules = sequence.split(/^\d+\. /m).map(flatText);
  assert.equal(rules.length, 9);
  assert.match(rules[1], /\*\*Resolve the target\*\*.*default branch/);
  assert.match(rules[2], /git status --short --branch.*git diff --stat.*git diff --check.*stop/);
  assert.match(rules[3], /without filtering.*confirm the identity.*safe branch name check.*existing PR's base before using it in any command/);
  assert.match(rules[3], /explicit or delegated base.*exactly.*stop before staging, committing or pushing/);
  assert.match(rules[3], /With no requested base, keep the existing PR's base.*With no existing PR, use the requested base or the default branch/);
  assert.match(rules[3], /no commits ahead.*no requested changes.*stop/);
  assert.match(rules[4], /successful.*current conversation.*after the latest changes.*staged, unstaged and new task files.*completion.md#reusable-evidence.*required verification command/);
  assert.match(rules[4], /stop before staging, committing, pushing or creating a PR.*\*\*Publication hold\*\*.*authority/);
  assert.match(rules[5], /Skip.*no requested changes.*preserve unrelated staged changes and stop.*before committing.*Use the `git-commit` skill to stage only the requested work/);
  assert.match(rules[6], /git rev-parse HEAD.*\*\*Push the branch\*\*.*upstream pre-check.*explicit refspec push.*post-check.*stop/);
  assert.match(rules[7], /\*\*Create or reuse the PR\*\*.*create or reuse.*verified push.*source and base repositories and refs.*full pushed SHA, any existing PR number or explicit absence/);
  assert.match(rules[8], /both repositories and refs.*push target.*PR number and URL.*creation or reuse.*verification/);
  assert.match(rules[8], /\*\*Confirm the PR\*\*.*repositories.*branch.*base.*head SHA.*PR number against any existing match/);
  assert.match(flatText(sectionOf(shared, "Interrupted publication")), /partial or uncertain.*confirmed, failed, unknown and unattempted.*reconcile.*Do not repeat/i);

  for (const provider of ["github", "azure-devops"]) {
    const publish = await localSkill("pr-publish", "SKILL.md");
    const guide = await localSkill(provider + "-common", "references", "pr-publish.md");
    const workflow = sectionOf(publish, "Workflow");
    assert.ok(workflow.includes("Follow " + link), provider);
    assert.doesNotMatch(workflow, /step \d|^(\d+)\. /im);
    assert.doesNotMatch(publish, /sequentially|first failure|git diff --check|successful verification log/);
    assert.match(action(guide, "Resolve the target"), /push target rule/);
    assert.match(action(workflow, "Push the branch"), /<push-script> pre .*git push -u .*<push-script> post /);
    const handoff = action(guide, "Create or reuse the PR");
    const report = action(guide, "Confirm the PR");
    assert.ok(handoff.includes("`pr-create`"));
    assert.match(handoff, /both repositories and refs, full pushed SHA and prior PR lookup result/);
    const create = await localSkill("pr-create", "SKILL.md");
    assert.match(create, /Do not commit, push/);
    assert.match(flatText(create), /exact remote branch and full published SHA.*unpublished or mismatched.*failed lookup.*missing or changed previously identified PR.*uncertain create.*Only after confirmed absence/);
    assert.ok(!create.includes(link));
    assert.match(flatText(create), /both repositories and refs, full pushed SHA.*Stop on an incomplete or conflicting handoff.*non-default base/);
    assert.match(flatText(create), /For direct creation.*default base.*For delegation use the selected base.*safe branch name/);
    assert.match(flatText(create), /Match both repositories, both refs and the pushed SHA/);
    assert.match(flatText(create), /prior PR number.*Reuse that PR/);
    assert.ok(create.includes("`node <target-script> --guide pr-create`"));
    if (provider === "azure-devops") {
      assert.match(action(guide, "Publication hold"), /active PR.*auto-complete.*unknown, stop.*hold publication.*explicit decision.*Do not silently disable it/);
      assert.match(handoff, /Work Item IDs, completion scope, and the user's state-transition intent/);
      assert.match(report, /az repos pr show.*links separately/);
    } else {
      assert.match(handoff, /screenshot selection.*digest and explicit approvals unchanged/);
      assert.match(report, /screenshot outcomes, missing roles and uncertainty/);
    }
  }
});

test("combined GitHub workflows use the shared target order throughout", async () => {
  for (const name of ["github-pr-codex-review-cycle", "github-pr-publish-and-ai-review-request"]) {
    const text = flatText(await localSkill(name, "SKILL.md"));
    assert.match(text, /Apply \[Targets\]\(\.\.\/delivery-common\/references\/pr-publication\.md#targets\) across/, name);
    assert.doesNotMatch(text, /sequentially|first failure|If no target is specified/, name + " restates target processing");
  }
});

test("review requests and follow-up preserve independent effects", async () => {
  const combined = flatText(await localSkill("github-pr-publish-and-ai-review-request", "SKILL.md"));
  const publication = flatText(sectionOf(await localSkill("pr-publish", "SKILL.md"), "Output Format"));
  assert.match(publication, /Source:.*head repository.*branch.*Base:.*base repository.*base.*Published head:.*full SHA.*Push:.*remote.*PR:.*number.*url.*created or reused.*Verification:/);
  assert.match(combined, /Capture.*creation or reuse.*Recheck.*GitHub.*before requesting review/);
  assert.match(combined, /On resume.*publication and recipient history.*before writing.*unless publication is already confirmed.*prior recipient outcomes.*unknown.*stop before moving to another target/);
  const request = flatText(await localSkill("github-pr-review-request", "SKILL.md"));
  assert.match(request, /reconcile each selected recipient.*before any write.*unknown and stop on re-entry.*Do not repeat successful or uncertain writes.*fresh `both` request/);
  const copilot = flatText(await localSkill("github-pr-review-request", "references", "copilot.md"));
  assert.match(copilot, /without resending.*fallback only after confirming the first request was never sent/);
  const feedback = flatText(await localSkill("github-pr-ai-review-followup", "SKILL.md"));
  assert.match(feedback, /explanation alone.*without editing files or posting.*local repair request alone stops.*Reply-only approval leaves the thread open.*Only when local repair is in scope/);
  assert.match(feedback, /successful relevant required verification.*remote PR head.*reconcile prior attempts.*Preserve confirmed replies.*without repeating/);
});

test("an acknowledgement is not a completed review has one home", async () => {
  const request = flatText(await localSkill("github-pr-review-request", "SKILL.md"));
  assert.match(request, /A posted or acknowledged request is not a completed review\./);
  for (const [name, text] of Object.entries({
    "github-pr-codex-review-cycle": await localSkill("github-pr-codex-review-cycle", "SKILL.md"),
    "codex.md": await localSkill("github-pr-review-request", "references", "codex.md"),
    "task-delivery": await localSkill("github-common", "references/task-delivery.md"),
  })) {
    assert.doesNotMatch(flatText(text), /acknowledgement only|is not review completion|picked it up|not a completed review|unless the posted comment has an `eyes` reaction/, `${name} restates the acknowledgement rule`);
  }
  const cycle = flatText(await localSkill("github-pr-codex-review-cycle", "SKILL.md"));
  assert.match(cycle, /Treat `Codex request posted but not acknowledged` as a blocker unless the user explicitly asks to continue waiting or retry\./);
});

test("Codex cycle leaves writeback prerequisites to the follow-up skill", async () => {
  const cycle = flatText(await localSkill("github-pr-codex-review-cycle", "SKILL.md"));
  assert.doesNotMatch(cycle, /no empty commit is needed|Confirm the fixes are present in the remote PR head|stop before reply or resolution/);
  assert.match(cycle, /Pass the prepared record, publication evidence, and existing authorization/);
  const followup = flatText(await localSkill("github-pr-ai-review-followup", "SKILL.md"));
  assert.match(followup, /require successful relevant required verification and confirmation that the fixes are in the remote PR head/);
  assert.match(followup, /Explanation-only items need no new commit/);
});

test("AI review follow-up links the shared triage classes", async () => {
  const followup = flatText(await localSkill("github-pr-ai-review-followup", "SKILL.md"));
  assert.match(followup, /Classify `pre-existing` under \[Triage classes\]\(\.\.\/delivery-common\/references\/local-review\.md#triage-classes\); for a PR, the merge-base is that of its head and base branch\./);
  assert.match(followup, /Defer minor and pre-existing items by default; a `material` item under \[Triage classes\]/);
  assert.match(followup, /fix other instances of the same bug class in the PR diff in the same round/);
  assert.doesNotMatch(followup, /Treat an item as pre-existing only when|occurs? at the PR base|not minor whatever its label|takes precedence/, "follow-up restates triage definitions");
});

test("PR skill guardrails keep only lines their workflow does not state", async () => {
  const guardrails = async (name) => sectionOf(await localSkill(name, "SKILL.md"), "Guardrails") ?? "";
  const cases = {
    "pr-publish": {
      kept: [/^- Do not create a PR from the default branch\.$/m, /^- Do not force push, merge, delete remote branches, rewrite history, or clean up worktrees\.$/m, /^- Do not stage dependency manifests or lockfiles/m, /^- Do not hardcode or print secrets/m],
      removed: [/until verification has succeeded/, /later targets/, /duplicate PRs/, /request AI, Copilot, Codex, or human review/],
    },
    "pr-create": {
      kept: [/^- Do not commit, push, merge, or request reviews\.$/m, /^- Do not hardcode or print secrets/m, /^- Do not modify repository files while preparing the PR body\.$/m, /^- If GitHub authentication, permissions, or branch publication blocks PR creation/m],
      removed: [/duplicate PR/, /head repository/],
    },
    "github-pr-publish-and-ai-review-request": {
      kept: [/^- Do not force push, merge, delete remote branches, or clean up worktrees\.$/m],
      removed: [/partial AI review failures/, /per-target record/],
    },
  };
  for (const [name, { kept, removed }] of Object.entries(cases)) {
    const text = await guardrails(name);
    assert.ok(text, `${name}: missing Guardrails`);
    for (const rule of kept) assert.match(text, rule, `${name}: kept ${rule}`);
    for (const rule of removed) assert.doesNotMatch(text, rule, `${name}: restates ${rule}`);
  }
  const combined = flatText(await localSkill("github-pr-publish-and-ai-review-request", "SKILL.md"));
  assert.match(combined, /Capture the Copilot and Codex request status for the final report\./);
});
