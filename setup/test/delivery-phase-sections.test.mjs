import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createFixture, runSkills } from "./skills-helpers.mjs";

const skillRoot = fileURLToPath(new URL("../../skills/local/delivery-common/", import.meta.url));
const script = path.join(skillRoot, "scripts/read-sections.mjs");
const execute = (command, args) => spawnSync(process.execPath, [command, ...args], {
  cwd: tmpdir(),
  encoding: "utf8",
  timeout: 5000,
});
const run = (skill, ...args) => execute(script, ["--skill", skill, "--", ...args]);
const runPart = (skill, part, ...args) => execute(script, ["--skill", skill, "--part", String(part), "--", ...args]);

function sections(output) {
  return new Map([...output.matchAll(/^<!-- (references\/[^\n]+) -->\n([\s\S]*?)(?=^<!-- references\/|$(?![\s\S]))/gm)]
    .map(([, label, body]) => [label, body.trimEnd()]));
}

test("the phase rows limit the two previously observed whole-file reads", () => {
  const targets = [
    ["Prepare and dispatch", "worker-dialogue.md", ["Assign the worker"]],
    ["Shared understanding and preflight", "risk-tier.md", [
      "Set and update the tier", "Rate the dimensions", "Assign the tier",
      "Sensitive paths", "Tier procedure", "Select the security review",
    ]],
  ];

  for (const [phase, reference, expected] of targets) {
    const { status, stdout, stderr } = run(skillRoot, phase);
    assert.equal(status, 0, stderr);
    const blocks = sections(stdout);
    assert.equal(blocks.has("references/local-review.md#Blast radius"), false, phase);
    assert.equal(blocks.has("references/local-review.md#Remaining proof work"), false, phase);
    const label = `references/${reference}`;
    assert.equal(blocks.has(label), false);
    const actual = [...blocks].filter(([name]) => name.startsWith(`${label}#`));
    assert.deepEqual(actual.map(([name]) => name.slice(label.length + 1)), expected);

    const before = readFileSync(path.join(skillRoot, label), "utf8");
    for (const [, body] of actual) assert.ok(before.includes(body));
    assert.ok(actual.reduce((count, [, body]) => count + body.length, 0) < before.length);

    if (phase === "Prepare and dispatch") {
      assert.ok(blocks.has("references/completion.md#Progress record"));
      assert.ok(!blocks.has("references/completion.md#Resume"));
    } else {
      assert.ok(blocks.has("references/worker-dialogue.md#Draft and ask"));
      assert.ok(blocks.has("references/worker-dialogue.md#Worker defaults"));
      assert.ok(blocks.has("references/completion.md#Progress record"));
      for (const name of ["Run or report", "Installed", "Shared bounds", "Keys", "Record and report",
        "Design preflight entries"]) {
        assert.ok(blocks.has(`references/optional-workflows.md#${name}`), name);
      }
      for (const name of ["Report path", "Report file", "Worker summary", "Check a handoff"]) {
        assert.ok(blocks.has(`references/report-handoff.md#${name}`), name);
      }
      const entries = blocks.get("references/optional-workflows.md#Design preflight entries");
      assert.match(entries, /^\| `architect` \|.*All tiers.*15 minutes.*without delegation the coordinator/m);
      assert.match(entries, /^\| `arena` \|.*High.*30 minutes.*explicitly.*without delegation/m);
      assert.match(stdout, /forwarding the user's delivery request and exact target/);
      assert.match(blocks.get("references/optional-workflows.md#Record and report"), /no outcome entry after it; never relaunch/);
      assert.match(stdout, /A limit or opt-out the user gives in the delivery request takes precedence/);
    }
  }
});

test("preflight can reuse the preparation output in the same context", () => {
  const prepare = "Prepare and dispatch";
  const preflight = "Shared understanding and preflight";
  const prepared = run(skillRoot, prepare);
  const full = run(skillRoot, preflight);
  const additional = run(skillRoot, preflight, "--after", prepare);
  for (const result of [prepared, full, additional]) assert.equal(result.status, 0, result.stderr);

  const earlier = sections(prepared.stdout);
  const required = sections(full.stdout);
  const remaining = sections(additional.stdout);
  const shared = [...required].filter(([label, body]) => earlier.get(label) === body);
  assert.ok(shared.length > 0);
  for (const [label] of shared) assert.equal(remaining.has(label), false, label);
  for (const [label, body] of required) {
    assert.equal(remaining.get(label) ?? earlier.get(label), body, label);
  }
  assert.ok(additional.stdout.length < full.stdout.length);
  for (const context of [full.stdout, prepared.stdout + additional.stdout]) {
    assert.ok(/A run keyed to a phase input belongs to no round\s+and counts only against its entry's once-per-key bound/.test(context),
      "design workflows use their once-per-key allowance without consuming a local review round");
  }
  for (const output of [full.stdout, additional.stdout]) {
    assert.match(output, /^## Design preflight entries$/m);
    assert.doesNotMatch(output, /^## (Merge confirmation|Disposable worktree|Parent rerun|Implementation and local review entries)$/m);
    assert.doesNotMatch(output, /^\| `(?:blast-radius|verify-<app>|benchmark-checklist)` \|/m);
  }

  // The delivery-only alias is gone, so an old command stops instead of reading less.
  const alias = run(skillRoot, preflight, "--after-prepare");
  assert.equal(alias.status, 2, alias.stderr);
  assert.equal(alias.stdout, "");
});

test("merge and local review still load the procedures deferred by preflight", () => {
  const skill = readFileSync(path.join(skillRoot, "SKILL.md"), "utf8");
  const row = (phase) => skill.split("\n").find((line) => line.startsWith(`| ${phase} |`));
  assert.match(row("Merge"), /Delivery Completion: [^;|]*Merge confirmation/);
  assert.match(row("Local reviews and focused follow-up"),
    /Repro Runs: Trusted heads, Disposable worktree, Boundary, Git commands, Bounds, Evidence, Parent rerun;/);
  assert.match(readFileSync(path.join(skillRoot, "references/completion.md"), "utf8"), /^## Merge confirmation$/m);
  const repro = readFileSync(path.join(skillRoot, "references/repro-runs.md"), "utf8");
  for (const heading of ["Disposable worktree", "Parent rerun"]) {
    assert.ok(repro.includes(`\n## ${heading}\n`), heading);
  }
});

test("the local review row states the round's input, result and resume rules on its own", () => {
  const { status, stdout, stderr } = run(skillRoot, "Local reviews and focused follow-up");
  assert.equal(status, 0, stderr);
  const review = sections(stdout).get("references/local-review.md");
  const part = (heading) => {
    const body = review.match(new RegExp(`^## ${heading}\\n([\\s\\S]*?)(?=^## )`, "m"))?.[1];
    assert.ok(body, `local-review.md: missing ${heading}`);
    return body.replace(/\s+/g, " ");
  };
  const contract = part("Round contract");
  for (const input of [
    /Fix its \*\*input\*\* before any reviewer starts/,
    /reviewed worktree and branch, recorded delivery base, and pinned head, as full SHAs/,
    /paths to the task, accepted design and docs, and earlier dispositions, never their pasted text/,
    /the tier, round kind and number, and required reviewers/,
    /each reviewer's route, diff base, report path, and trust decision/,
    /recorded delivery base as the source for the root `REVIEW\.md`, even when its diff base is later/,
  ]) assert.match(contract, input);
  assert.match(contract, /The \*\*result\*\* is each required reviewer's checked summary, each rerun outcome with its retained evidence, and any unfinished work/);
  assert.match(contract, /complete when every required report passes, except a security review the user excepted, every `ran` finding has a rerun outcome or a recorded reason for none under Parent rerun or Remaining proof work, and the cleanup result is known; until then it is unfinished, never a pass/);
  assert.match(contract, /Dispositions and advancement stay outside it/);

  const resume = part("Resume a round");
  for (const rule of [
    /Before launch, append a one-line `\[round R<n>\]` entry to `log\.md` with the kind, head, and every reviewer's diff base, report path, and attempt; update it before a retry/,
    /On resume, match it to the target, live head, and required reviewers, then check each latest report against its own base/,
    /\*\*Passes, with its hash when recorded:\*\* completed\. Record a missing hash line and never rerun that reviewer in this round/,
    /\*\*Missing, truncated, or invalid:\*\* unfinished\. Use the handoff's single retry, if unspent, once its agent has stopped/,
    /If the target or base cannot be reconciled, stop and report\. Reports on another head cover only that head: pin the live head and decide what is owed under Repeat and advance/,
    /A newly required reviewer is unfinished\. Without an entry, check the reports at this head's paths the same way, then record the entry before any launch/,
    /Copy a stopped agent's evidence and Remove its worktree\. If an agent may still run, launch no replacement, keep its worktree, and report it/,
  ]) assert.match(resume, rule);
  assert.match(part("Assess findings"), /task, code, and evidence\. Apply Record each round even with zero findings:/);
  assert.match(part("Skill instruction smoke"), /select one existing case per surviving changed skill from its `evals\/evals\.json`/);
  assert.match(part("Focused follow-up"), /Reviewers verify the fixes, read enough surrounding context to trace behavior, and check affected paths for regressions across all changes since that head/);
  // The rules those lines rely on are in the same row.
  assert.match(stdout.replace(/\s+/g, " "), /with the expected base and head SHAs and round, and `--kind review --reviewer <skill> --show`/);
  assert.match(stdout.replace(/\s+/g, " "), /Exit status 3, any other non-zero status, or a failed Codex run is not a pass/);
  assert.match(stdout.replace(/\s+/g, " "), /For `blast-radius`, apply \*\*Remaining proof work\*\* in \[Local Review\]\(local-review\.md\) before creating the rerun's worktree and before each command/);
  assert.match(stdout.replace(/\s+/g, " "), /For a required handoff, retry once as the next attempt\. A second failure is a missing prerequisite/);
  assert.match(stdout, /^### Remove$/m);
});

function fixture(t, notes, rules = "Explicit approval.") {
  const root = mkdtempSync(path.join(tmpdir(), "delivery-phase-sections-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, "references"));
  writeFileSync(path.join(root, "SKILL.md"), [
    "Use [Notes](references/notes.md) and [Rules](references/rules.md).",
    "## Phase sections",
    "| Phase | Sections |",
    "| --- | --- |",
    "| Prepare and dispatch | Notes: Start; Rules: all |",
    "| Shared understanding and preflight | Notes: Start; Rules: Approval |",
    "",
  ].join("\n"));
  writeFileSync(path.join(root, "references/notes.md"), notes);
  writeFileSync(path.join(root, "references/rules.md"), `# Rules\n\n## Approval\n\n${rules}\n`);
  return root;
}

test("includes nested headings and checks navigation cycles without emitting them", (t) => {
  const skill = fixture(t, [
    "# Notes", "## Start", "[approval](rules.md#approval) and [more](#details)",
    "### Child", "````markdown", "```", "## Start", "[example](#not-a-link)", "````", "## Details",
    "See [start](#start) and [finish](#finish).", "## Handoff", "Required by the whole reference.",
    "## Finish", "Required by the linked section.", "## Later", "Beyond this phase.",
  ].join("\r\n"), "See [handoff](notes.md#handoff).");
  const { status, stdout, stderr } = run(skill, "Prepare and dispatch");
  assert.equal(status, 0, stderr);
  const blocks = sections(stdout);
  assert.deepEqual([...blocks.keys()], [
    "references/notes.md#Start", "references/rules.md",
  ]);
  assert.equal([...stdout.matchAll(/^<!-- references\//gm)].length, blocks.size);
  assert.match(blocks.get("references/notes.md#Start"), /^### Child$/m);
  assert.doesNotMatch(stdout, /Required by the linked section/);
  assert.doesNotMatch(stdout, /Beyond this phase/);
});

test("reports missing and ambiguous headings before emitting any instructions", (t) => {
  for (const [source, error, rules] of [
    ["## Other", /Missing heading "Start" in references\/notes\.md/],
    ["## Start\n## Start", /Ambiguous heading "Start" in references\/notes\.md/],
    ["## Start\n[missing](#gone)", /Missing heading "gone" in references\/notes\.md/],
    ["## Start\n[details](#details)\n## Details\n[missing](#gone)", /Missing heading "gone" in references\/notes\.md/],
    ["## Start\n[duplicate](#a-b)\n## A B\n## A B!", /Ambiguous heading "a-b" in references\/notes\.md/],
    ["## Start", /Missing heading "gone" in references\/notes\.md/, "See [missing](notes.md#gone)."],
  ]) {
    const { status, stdout, stderr } = run(fixture(t, source, rules), "Prepare and dispatch");
    assert.equal(status, 3, stderr);
    assert.equal(stdout, "");
    assert.match(stderr, error);
  }
});

test("preflight fails before output for a missing or ambiguous required heading", (t) => {
  for (const [source, error] of [
    ["## Other", /Missing heading "Start"/],
    ["## Start\n## Start", /Ambiguous heading "Start"/],
    ["## Start\n[rule](#next)\n## Next\n[missing](#gone)", /Missing heading "gone"/],
    ["## Start\n[rule](#next)\n## Next\n## Next!", /Ambiguous heading "next"/],
  ]) {
    const skill = fixture(t, source);
    for (const args of [[], ["--after", "Prepare and dispatch"]]) {
      const result = run(skill, "Shared understanding and preflight", ...args);
      assert.equal(result.status, 3);
      assert.equal(result.stdout, "");
      assert.match(result.stderr, error);
    }
  }
});

test("phase prerequisites match independent sets, including hosted and resumed routes", () => {
  const refs = (file, ...names) => names.length ? names.map((name) => `${file}.md#${name}`) : [`${file}.md`];
  const completion = (...titles) => refs("completion", ...titles);
  const handoff = (...titles) => refs("report-handoff", ...titles);
  const dialogue = (...titles) => refs("worker-dialogue", ...titles);
  const optional = (...titles) => refs("optional-workflows", ...titles);
  const tier = refs("risk-tier", "Select the security review", "Tier procedure");
  // The PR body line matters only once a PR exists or is about to.
  const line = refs("risk-tier", "PR body security line");
  const rating = [...tier, ...refs("risk-tier", "Set and update the tier", "Rate the dimensions", "Assign the tier", "Sensitive paths")];
  const report = handoff("Report path", "Report file", "Worker summary", "Check a handoff");
  const agent = refs("phase-delegation", "Responsibilities", "Choose the agent", "Brief the agent", "Return to the coordinator", "Report path");
  const overview = optional("Run or report", "Record and report");
  const workflows = [...overview, ...optional("Installed", "Shared bounds", "Keys", "Accounting", "Registry")];
  const verification = [...workflows, ...optional("Implementation and local review entries")];
  const advance = [...agent, ...report, ...tier, ...line, ...refs("risk-tier", "Recommend human review"),
    ...completion("Decision summary", "After publication"), ...refs("local-review", "Repeat and advance")];
  const stopping = [...overview, ...completion("Report and complete", "Follow-up candidates")];
  const resume = "Resume, including after context compaction";
  const expected = {
    "Prepare and dispatch": [...dialogue("Assign the worker"), ...completion("Progress record", "Bounds"), ...handoff("Report path")],
    "Shared understanding and preflight": [...dialogue("Draft and ask", "Worker defaults"), ...rating,
      ...workflows, ...optional("Design preflight entries"), ...completion("Progress record"), ...report],
    Implementation: [...dialogue("Preflight and implementation", "Worker defaults"), ...verification, ...report,
      ...refs("risk-tier", "Tier procedure")],
    "Local reviews and focused follow-up": [...refs("local-review"),
      ...refs("repro-runs", "Trusted heads", "Disposable worktree", "Boundary", "Git commands", "Bounds", "Evidence", "Parent rerun"),
      ...rating, ...verification.filter((label) => !label.endsWith("#Keys")), ...handoff("Report path", "Check a handoff"),
      ...refs("review-decisions", "Record each round")],
    "Local reviews through Codex": handoff("Review block", "Codex route"),
    Publication: [...advance, ...completion("Before publication")],
    "Hosted review": [...refs("phase-delegation", "Bind the hosted Prepare target"), ...rating, ...line, ...refs("local-review", "Triage classes", "Assess findings"),
      ...refs("review-decisions", "Record each round"), ...handoff("Hosted fix verification evidence"),
      ...dialogue("Project verification"), ...verification],
    Merge: [...advance, ...completion("Merge confirmation"), ...refs("review-decisions")],
    "Report and cleanup": [...agent, ...tier, ...line, ...report, ...completion("Merge confirmation"), ...stopping,
      ...refs("review-decisions", "Already merged", "Post and verify", "Prepare a shared record")],
    [resume]: [...completion("Progress record", "Resume", "Merge confirmation", "Bounds"),
      ...refs("phase-delegation", "Responsibilities", "Resume a delegated phase"), ...tier, ...line,
      ...refs("risk-tier", "Review requirements"),
      ...overview, ...handoff("Report path", "Check a handoff")],
    "Stopping report": [...stopping, ...completion("Bounds")],
  };

  for (const phases of [
    ...Object.keys(expected).map((phase) => [phase]),
    [resume, "Implementation"], [resume, "Local reviews and focused follow-up"], ["Local reviews and focused follow-up", "Implementation"],
    ["Local reviews and focused follow-up", "Local reviews through Codex"], [resume, "Publication"], ["Publication", "Hosted review"],
    [resume, "Publication", "Hosted review"], [resume, "Report and cleanup"],
  ]) {
    const { status, stdout, stderr } = run(skillRoot, ...phases);
    assert.equal(status, 0, stderr);
    const blocks = sections(stdout);
    const labels = phases.flatMap((phase) => expected[phase]).map((entry) => `references/${entry}`);
    assert.deepEqual(new Set(blocks.keys()), new Set(labels), phases.join(", "));
    const prose = stdout.replace(/\s+/g, " ");
    if (phases.includes("Local reviews and focused follow-up")) {
      // Conditional rows are named by the text the coordinator already holds.
      assert.match(prose, /Before dispatching a fix or using its report, load the Implementation row/);
      assert.match(prose, /Before any Codex launch, including `blast-radius`, read the `Local reviews through Codex` row/);
    }
    if (phases.some((name) => ["Implementation", "Hosted review"].includes(name))) {
      assert.match(prose, /Prefer the project's applicable procedure/);
      assert.match(prose, /no project skill applies or it cannot run.*actual changed path/);
      assert.match(prose, /Ordinary checks consume no optional run/);
      assert.match(prose, /before and after screenshots.*either side.*safe alternative/);
      assert.match(prose, /new UI flow.*interaction.*visible result.*CLI, API or library/);
      assert.match(prose, /secrets and personal data out of the capture/);
      assert.match(prose, /outside the task worktree and cleanup targets.*Never commit evidence/);
    }
    if (phases.includes("Implementation")) {
      assert.match(prose, /tested revision and input, action, expected result, observed result and retained evidence location/);
      assert.match(prose, /unavailable environment or a lost file/);
      assert.match(prose, /HEAD alone is insufficient.*Never count stale evidence as current/);
    }
    if (phases.includes("Publication") || phases.includes("Merge")) {
      assert.match(prose, /safe verification summary.*through to creation/);
      assert.match(prose, /Publishing an artifact.*separate explicit approval/);
      assert.match(prose, /creation, reuse or any new published head, including hosted fixes and resume/);
      assert.match(prose, /only the exact summary previously recorded.*independent security review line/);
      assert.match(prose, /both appends and replacements.*atomically checks the body version.*preserving concurrent edits/);
      assert.match(prose, /Never send an unconditional whole-body replacement.*neither operation is available.*stop and report the proposed change/);
    }
    if (phases.includes("Merge")) assert.match(prose, /PR verification summary.*again before merging/);
    if (phases.includes("Report and cleanup")) assert.match(prose, /After cleanup check that the reported evidence still exists/);
    if (labels.some((label) => label.startsWith("references/optional-workflows.md#"))) {
      assert.match(prose, /a skill without an entry is never run as an optional workflow/, phases.join(", "));
      assert.match(prose, /Any other missing required skill, reviewer, check, or tool still stops the phase/);
    }
    if (phases.includes("Hosted review")) {
      assert.match(prose, /again once a round's findings are assessed/, phases.join(", "));
      assert.match(prose, /When it cannot confirm Low, use Medium/);
      assert.match(prose, /Strong protection lowers likelihood and raises confidence/);
      assert.match(prose, /and no sensitive path touched/);
      assert.match(prose, /Always read policy at the delivery's recorded base/);
    }
    assert.equal([...stdout.matchAll(/^<!-- references\//gm)].length, blocks.size);
    for (const [label, body] of blocks) {
      const [file, heading] = label.split("#");
      const text = readFileSync(path.join(skillRoot, file), "utf8");
      assert.ok(body && text.includes(body), label);
      if (!heading) assert.equal(body, text.trimEnd());
    }
  }
});

test("installed delivery callers share the workflow and resume before and after publication", async (t) => {
  const install = await createFixture();
  t.after(install.cleanup);
  const providers = ["github-common", "azure-devops-common"];
  const local = ["delivery-common", "task-delivery", ...providers, "pr-publish"];
  for (const name of local) {
    cpSync(path.resolve(skillRoot, "..", name), path.join(install.dotfiles, "skills/local", name), { recursive: true });
  }
  writeFileSync(path.join(install.dotfiles, "skills/profiles/recovery.json"),
    JSON.stringify({ description: "Local delivery callers", local }));
  const result = runSkills(["--scope", "project", "--copy", "--profile", "recovery", "--agent", "codex"],
    install, { cwd: install.project });
  assert.equal(result.status, 0, result.stderr);

  for (const provider of providers) {
    const root = path.join(install.project, ".agents/skills/task-delivery");
    const skill = readFileSync(path.join(root, "SKILL.md"), "utf8");
    assert.match(skill, /On resume, follow Delivery Completion's Resume/);
    const [, link] = skill.match(/\[Phase sections\]\(([^)]+)#phase-sections\)/);
    const file = path.resolve(root, link);
    const common = readFileSync(file, "utf8");
    for (const [guide, anchor] of [["risk-tier", "review-requirements"], ["completion", "reusable-evidence"]]) {
      assert.ok(common.includes(`(references/${guide}.md#${anchor})`));
    }
    const [, reader] = common.match(/\[section reader\]\(([^)]+)\)/);
    const [, workflow] = skill.match(/\[Delivery workflow\]\(([^)]+)#delivery-workflow\)/);
    assert.equal(path.resolve(root, workflow), file);
    const sequence = common.match(/^## Delivery workflow\n([\s\S]*?)(?=^## )/m)[1];
    assert.match(sequence.replace(/\s+/g, " "), /Resume.*earliest incomplete phase.*verified publication.*merged PR/);
    assert.deepEqual([...sequence.matchAll(/^(\d+)\. /gm)].map(m => m[1]), ["1", "2", "3", "4", "5"]);
    const publisher = "pr-publish";
    assert.ok(skill.includes("`" + publisher + "`"));
    const publish = readFileSync(path.resolve(root, "..", publisher, "SKILL.md"), "utf8");
    const [, reference] = publish.match(/\[PR publication\]\(([^)]+)\)/);
    const [, shared] = sequence.match(/\[PR publication\]\(([^)]+)\)/);
    const policy = path.resolve(path.dirname(file), shared);
    assert.equal(path.resolve(root, "..", publisher, reference), policy);
    assert.match(readFileSync(policy, "utf8"), /Do not\s+repeat a successful or uncertain write/);
    const before = execute(path.resolve(path.dirname(file), reader),
      ["--skill", path.dirname(file), "--", "Resume, including after context compaction", "Publication"]);
    assert.equal(before.status, 0, before.stderr);
    for (const name of ["Resume", "Before publication", "After publication"]) {
      assert.ok(sections(before.stdout).has("references/completion.md#" + name), name);
    }
    const guide = readFileSync(path.resolve(root, "..", provider, "references/task-delivery.md"), "utf8");
    assert.ok(skill.includes("`node <target-script> --guide task-delivery`"));
    assert.equal(guide.includes("`github-pr-codex-review-cycle`"), provider === "github-common");
    const extra = provider === "github-common" ? ["Hosted review"] : [];
    const { status, stdout, stderr } = execute(path.resolve(path.dirname(file), reader),
      ["--skill", path.dirname(file), "--", "Resume, including after context compaction", "Merge", ...extra]);
    assert.equal(status, 0, stderr);
    const blocks = sections(stdout);
    const record = blocks.get("references/completion.md#Progress record");
    const resume = blocks.get("references/completion.md#Resume").replace(/\s+/g, " ");
    const tier = blocks.get("references/risk-tier.md#Tier procedure").replace(/\s+/g, " ");
    const advice = blocks.get("references/risk-tier.md#Review requirements").replace(/\s+/g, " ");
    const [procedure, delivery] = tier.split("### Apply the procedure in delivery");
    assert.match(advice, /comparison base ref and SHA.*Resolve the procedure.*verified history/);
    assert.match(procedure, /### Resolve the procedure .*resolve-tier-procedure\.mjs/);
    assert.match(advice, /Never run the sensitive path matcher for advice.*prior matcher result.*base SHA, head SHA and previous reviewed SHA.*verified current v1 state/);
    assert.match(advice, /missing or stale evidence.*affected requirements unknown/);
    assert.doesNotMatch(advice + procedure, /match-sensitive-paths\.mjs|--classifications/);
    assert.match(delivery, /each committed head.*match-sensitive-paths\.mjs.*--classifications.*replay any missing evidence/);
    assert.match(resume, /### Reusable evidence .*Do not run workflow steps, capture input keys, classify paths or replay evidence.*Only in delivery, capture a fresh/);
    assert.match(resume, /### Reusable evidence .*staged, unstaged and new task files.*Review requirements.*### Choose the next phase .*delegated handoff/);
    assert.match(record, /`state\.md`.*`log\.md`.*append an intent entry.*outcome entry/s);
    assert.doesNotMatch(record, /earliest incomplete phase|Invalidate stale evidence/);
    assert.match(resume, /provider, repository, task, worktree, branch, base and PR.*actual local and provider state/);
    assert.match(resume, /current user approvals.*same head, resume voids a one-time .*security review exception.*requires .*separate cleanup confirmation/);
    assert.match(resume, /each logged external action.*Never repeat a successful or uncertain write.*stricter action-specific checks.*exactly one artifact matches.*stop and report/);
    assert.match(resume, /pending review comment edit.*original ID.*approved new body.*pending creation/);
    assert.match(blocks.get("references/review-decisions.md"), /## Post and verify\b.*reconcile the edit\s+against that ID and its current body/s);
    assert.match(resume, /settled preflight decisions carry forward.*Reuse only verification and review evidence that still covers the current head and actual inputs/);
    assert.match(resume, /recorded .*verification mode.*Invalidate stale evidence and repeat the affected checks/);
    assert.match(resume, /review coverage for a committed task.*changed head, .*reassess the tier.*Even at the same head, .*Tier procedure.*Repeat and advance.*Resume the earliest incomplete phase/);
  }
});

test("children, parents, whole files and prior coverage emit each line once in either order", (t) => {
  const skill = fixture(t, "## Start\nfirst\n### Child\nchild content\n## Next\nlast");
  const table = path.join(skill, "SKILL.md");
  writeFileSync(table, readFileSync(table, "utf8") + "| Child | Notes: Child |\n| Parent | Notes: Start |\n| Whole | Notes: all |\n");
  for (const phases of [["Child", "Parent"], ["Parent", "Child"], ["Child", "Parent", "Parent", "Whole"], ["Whole", "Child"]]) {
    const { status, stdout, stderr } = run(skill, ...phases);
    assert.equal(status, 0, stderr);
    assert.equal((stdout.match(/^child content$/gm) ?? []).length, 1);
    assert.equal((stdout.match(/^first$/gm) ?? []).length, 1);
    assert.equal(stdout.includes("last"), phases.includes("Whole"));
    assert.equal(sections(stdout).size, 1);
  }
  const more = run(skill, "Whole", "--after", "Child");
  assert.equal(more.status, 0, more.stderr);
  assert.match(more.stdout, /first\n## Next\nlast/);
  assert.doesNotMatch(more.stdout, /Child|child content/);
});

test("invalid combinations and late errors never return a partial selection", (t) => {
  const skill = fixture(t, "## Start");
  const table = path.join(skill, "SKILL.md");
  writeFileSync(table, readFileSync(table, "utf8") + "| Late | Notes: Missing |\n");
  for (const phases of [["Late"], ["Unknown"], ["--after"], ["--after", "Late"], ["--after", "--after"]]) {
    const result = run(skill, "Prepare and dispatch", ...phases);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, "");
  }
  const resume = "Resume, including after context compaction";
  for (const rows of [[resume], [resume, "Implementation"], ["Implementation", resume]]) {
    const invalid = run(skillRoot, ...rows, "--after", "Prepare and dispatch");
    assert.equal(invalid.status, 2);
    assert.equal(invalid.stdout, "");
    assert.match(invalid.stderr, /cannot be combined with --after/);
  }
  const map = readFileSync(path.join(skillRoot, "SKILL.md"), "utf8").replace(/\s+/g, " ");
  assert.match(map, /read `state.md` first, then the Resume row .*recorded phase/);
  assert.match(map, /On resume, changed sources, incomplete output or any doubt, discard prior coverage/);
  assert.match(map, /If it cannot run, read only the listed ranges of each file\. Stop and report any unresolved prerequisite/);
});

test("a full read after context loss or source changes does not use earlier coverage", (t) => {
  const skill = fixture(t, "## Start\nfirst version");
  const first = run(skill, "Prepare and dispatch");
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /first version/);
  const additional = run(skill, "Shared understanding and preflight", "--after", "Prepare and dispatch");
  assert.equal(additional.status, 0, additional.stderr);
  assert.doesNotMatch(additional.stdout, /first version/);
  writeFileSync(path.join(skill, "references/notes.md"), "## Start\nsecond version");
  const full = run(skill, "Shared understanding and preflight");
  assert.equal(full.status, 0, full.stderr);
  assert.match(full.stdout, /second version/);
  assert.match(full.stdout, /Explicit approval/);
});

function table(t, header, ...rows) {
  const skill = fixture(t, "# Notes\n\n## Start\n\nfirst\n\n## Next\n\nsecond\n");
  writeFileSync(path.join(skill, "SKILL.md"), ["# Demo", "[Notes](references/notes.md)", "", "## Steps", "", ...header, ...rows, "", "Later text."].join("\n"));
  return skill;
}

test("any skill can name its rows and mark one as not reusable", (t) => {
  const header = ["| Step | Sections |", "| --- | --- |"];
  const skill = table(t, header, "| First | Notes: Start |", "| Fresh | no reuse; Notes: Next |");
  assert.equal(run(skill, "First", "Fresh").stdout,
    "<!-- references/notes.md#Start -->\n## Start\n\nfirst\n\n<!-- references/notes.md#Next -->\n## Next\n\nsecond\n");
  assert.equal(run(skill, "First", "--after", "Fresh").status, 0);
  const refused = run(skill, "First", "Fresh", "--after", "First");
  assert.equal(refused.status, 2);
  assert.equal(refused.stdout, "");

  for (const broken of [table(t, []), table(t, header, "| First | Notes: Start |", "", ...header)]) {
    const result = run(broken, "First");
    assert.equal(result.status, 3);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Expected one table with a Sections column/);
    // A direct selection needs no table.
    assert.equal(run(broken, "references/notes.md#Next").stdout, "<!-- references/notes.md#Next -->\n## Next\n\nsecond\n");
  }
  assert.doesNotMatch(readFileSync(script, "utf8"), /deliver|phase|resume|prepare/i);
});

test("a direct selection stays inside the skill and never prints a whole file", (t) => {
  const skill = fixture(t, "# Notes\n## Start\nfirst\n## Twice\n## Twice");
  writeFileSync(path.join(skill, "secret.md"), "## Start\n");
  const outside = fixture(t, "## Start\noutside");
  symlinkSync(path.join(outside, "references/notes.md"), path.join(skill, "references/linked.md"));
  for (const [item, error] of [
    ["references/notes.md", /Expected one row/],
    ["references/notes.md#Notes", /selects all of references\/notes\.md/],
    ["references/notes.md#Gone", /Missing heading "Gone"/],
    ["references/notes.md#Twice", /Ambiguous heading "Twice"/],
    ["references/linked.md#Start", /Unexpected path/],
    ["secret.md#Start", /Unexpected file/],
    ["references/../secret.md#Start", /Unexpected file/],
    ["../SKILL.md#Start", /Unexpected file/],
    [`${outside}/references/notes.md#Start`, /Unexpected file/],
  ]) {
    const result = run(skill, "references/notes.md#Start", item);
    assert.equal(result.status, 3, item);
    assert.equal(result.stdout, "", item);
    assert.match(result.stderr, error);
  }
  // Installed skills are links to their source directory.
  const link = path.join(outside, "installed");
  symlinkSync(skill, link);
  assert.match(run(link, "references/notes.md#Start").stdout, /^first$/m);
});

test("missing or misplaced options are usage errors without output", (t) => {
  const skill = fixture(t, "## Start");
  const row = "Prepare and dispatch";
  for (const args of [
    [], ["--", row], ["--skill", skill, row], ["--skill", "--", row], ["--skill", skill, "--"],
    ["--skill", skill, "--part", "--", row], ["--skill", skill, "--part", "0", "--", row],
    ["--skill", skill, "--part", "x", "--", row], ["--part", "1", "--skill", skill, "--", row],
    ["--skill", skill, "--", row, "--part", "1"],
  ]) {
    const result = execute(script, args);
    assert.equal(result.status, 2, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^usage: read-sections\.mjs --skill/);
  }
});

const continued = /^<!-- [^\n]+ \(continued\) -->\n/;
const status = /\n\n<!-- part (\d+) of (\d+), id ([0-9a-f]{12}); (?:complete|not finished, run again with --part (\d+)) -->\n$/;

function readParts(skill, ...args) {
  const parts = [];
  const ids = new Set();
  for (let next = 1; next;) {
    const { status: code, stdout, stderr } = runPart(skill, next, ...args);
    assert.equal(code, 0, stderr);
    const [, part, total, id, following] = stdout.match(status) ?? assert.fail("missing last line");
    parts.push(stdout);
    ids.add(id);
    assert.equal(Number(part), next);
    next = following && Number(following);
    assert.equal(Boolean(next), Number(part) < Number(total));
    if (next) assert.equal(next, Number(part) + 1);
  }
  assert.equal(ids.size, 1, "one id for all parts of unchanged sources");
  return parts;
}

test("parts fit in one tool result, start with their section and join to the unsplit output", () => {
  const skill = readFileSync(path.join(skillRoot, "SKILL.md"), "utf8");
  const rows = [...skill.matchAll(/^\| (?!Phase \||---)([^|]+) \| .+ \|$/gm)].map(([, row]) => [row]);
  assert.ok(rows.length >= 8);
  const resume = "Resume, including after context compaction";
  for (const args of [...rows, [resume, "Local reviews and focused follow-up"],
    ["Implementation", "--after", "Shared understanding and preflight"], ["Publication", "--after", "Publication"]]) {
    const whole = run(skillRoot, ...args).stdout;
    const parts = readParts(skillRoot, ...args);
    for (const part of parts) {
      assert.ok(part.length < 25500, `${args.join(" ")}: ${part.length}`);
      if (whole !== "\n") assert.match(part, /^<!-- references\/[^\n]+ -->\n/);
    }
    assert.equal(parts.map((part) => part.replace(status, "").replace(continued, "")).join("\n") + "\n", whole, args.join(" "));
    const beyond = runPart(skillRoot, parts.length + 1, ...args);
    assert.equal(beyond.status, 3);
    assert.equal(beyond.stdout, "");
  }
});

test("a split keeps example labels as text and refuses a line that cannot fit", (t) => {
  const filler = Array.from({ length: 700 }, (_, i) => `line ${i} ${"x".repeat(50)}`).join("\n");
  const skill = fixture(t, `## Start\n\`\`\`\n<!-- references/example.md#Demo -->\n\`\`\`\n${filler}`);
  const parts = readParts(skill, "references/notes.md#Start");
  assert.equal(parts.length, 2);
  assert.match(parts[1], /^<!-- references\/notes\.md#Start \(continued\) -->\nline \d+ x/);
  writeFileSync(path.join(skill, "references/notes.md"), `## Start\n${"x".repeat(25000)}`);
  const result = runPart(skill, 1, "references/notes.md#Start");
  assert.equal(result.status, 3);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /too long for one part/);
});

test("the last line of each part shows when a source changed between parts", (t) => {
  const lines = (name, count) => Array.from({ length: count }, (_, i) => `${name} ${i} ${"x".repeat(50)}`).join("\n");
  const skill = fixture(t, `## Start\n${lines("early", 300)}\n## Next\n${lines("late", 400)}`);
  const args = ["references/notes.md#Start", "references/notes.md#Next"];
  const id = (part) => runPart(skill, part, ...args).stdout.match(status)?.[3] ?? assert.fail("missing id");
  const first = id(1);
  assert.equal(id(2), first);
  // Shortening the first section moves the split, so part 2 would skip lines and still end as complete.
  const notes = path.join(skill, "references/notes.md");
  const original = readFileSync(notes, "utf8");
  writeFileSync(notes, original.replace(lines("early", 300), lines("early", 250)));
  assert.match(runPart(skill, 2, ...args).stdout, /; complete -->\n$/);
  assert.notEqual(id(2), first);
  // An edit of equal length moves no line, and still shows.
  writeFileSync(notes, original.replace("early 0", "early 9"));
  assert.notEqual(id(2), first);
  // A change outside the selection does not start the read again.
  writeFileSync(notes, `${original}\n## Unread\nother`);
  assert.equal(id(2), first);
  assert.doesNotMatch(run(skill, ...args).stdout, /, id /);
  assert.match(readFileSync(path.join(skillRoot, "SKILL.md"), "utf8").replace(/\s+/g, " "), /Start again at part 1 if the id changes between parts\./);
});

test("checks links from SKILL.md to a reference heading", (t) => {
  const skill = fixture(t, "## Start\n[next](#gone)");
  const file = path.join(skill, "SKILL.md");
  writeFileSync(file, "# Demo\n## Run\nSee [notes](references/notes.md#start).\n");
  assert.match(run(skill, "SKILL.md#Run").stderr, /Missing heading "gone" in references\/notes\.md/);
  writeFileSync(path.join(skill, "references/notes.md"), "## Start\n");
  assert.equal(run(skill, "SKILL.md#Run").status, 0);
  writeFileSync(file, "# Demo\n## Run\nSee [notes](references/notes.md#other).\n");
  const result = run(skill, "SKILL.md#Run");
  assert.equal(result.status, 3);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Missing heading "other" in references\/notes\.md/);
});

test("every selection the instructions write resolves, and so do the links in those skills", () => {
  const local = path.resolve(skillRoot, "..");
  const reviewers = ["change-review", "change-adversarial-review", "change-security-review"];
  const markdown = readdirSync(local, { recursive: true }).map(String)
    .filter((file) => file.endsWith(".md") && !file.split(path.sep).includes("evals"));
  const found = [];
  const users = new Set();
  for (const file of markdown) {
    const text = readFileSync(path.join(local, file), "utf8");
    const owner = file.split(path.sep)[0];
    if (text.includes("read-sections.mjs")) users.add(owner);
    for (const [, item] of text.matchAll(/"((?:SKILL|references\/[a-z0-9-]+)\.md#[^"\n]+)"/g)) {
      // The launch section belongs to each reviewer; other selections name the skill they are in.
      // agent-workflow reads only delivery-common this way.
      const skills = item === "SKILL.md#Run the Reviewer" ? reviewers : [owner === "agent-workflow" ? "delivery-common" : owner];
      for (const skill of skills) {
        found.push(`${skill}:${item}`);
        const { status: code, stdout, stderr } = run(path.join(local, skill), item);
        assert.equal(code, 0, `${file}: ${stderr}`);
        assert.ok(stdout.startsWith(`<!-- ${item} -->\n`), item);
      }
    }
    for (const [command, args] of text.matchAll(/^node "<reader>" --skill "<skill>" --part 1 -- (.+)$/gm)) {
      const items = args.match(/"[^"]+"|--after/g).map((item) => item.replaceAll('"', ""));
      const { status: code, stderr } = runPart(path.join(local, owner), 1, ...items);
      assert.equal(code, 0, `${command}: ${stderr}`);
    }
  }
  assert.deepEqual([...users].sort(), ["agent-workflow", "delivery-common", "evaluate-skill"]);
  for (const expected of [...reviewers.map((skill) => `${skill}:SKILL.md#Run the Reviewer`),
    "delivery-common:references/report-handoff.md#Review block", "evaluate-skill:references/execution.md#Prepare and run"]) {
    assert.ok(found.includes(expected), expected);
  }
  for (const skill of users) {
    const text = readFileSync(path.join(local, skill, "SKILL.md"), "utf8");
    for (const [, title] of text.matchAll(/^## (.+)$/gm)) {
      const { status: code, stderr } = run(path.join(local, skill), `SKILL.md#${title}`);
      assert.equal(code, 0, `${skill}: ${stderr}`);
    }
    // The introduction has no section of its own.
    for (const [, file, anchor] of text.split(/^## /m)[0].matchAll(/\]\((references\/[a-z0-9-]+\.md)#([a-z0-9_-]+)\)/g)) {
      const titles = [...readFileSync(path.join(local, skill, file), "utf8").matchAll(/^#{1,6} (.+)$/gm)]
        .map(([, title]) => title.toLowerCase().replace(/[^a-z0-9_ -]/g, "").replaceAll(" ", "-"));
      assert.equal(titles.filter((title) => title === anchor).length, 1, `${skill}: ${file}#${anchor}`);
    }
  }
});

test("evaluate-skill reads less per step without growing over the whole comparison", () => {
  const root = path.resolve(skillRoot, "../evaluate-skill");
  const size = (file) => [...readFileSync(path.join(root, file), "utf8")].length;
  // SKILL.md was 7,992 characters when each step also read all 20,996 of the reference.
  const before = 7992 + 20996;
  const skill = size("SKILL.md");
  assert.ok(skill - 7992 <= 1917, `added ${skill - 7992}`);
  const steps = ["Define the comparison", "Prepare and run", "Grade and retain evidence"].map((title) => {
    const { status: code, stdout, stderr } = run(root, `references/execution.md#${title}`);
    assert.equal(code, 0, stderr);
    return [...stdout].length;
  });
  // Every section fits in one part, so evaluate-skill needs no rule for a source that changes between parts.
  const text = readFileSync(path.join(root, "SKILL.md"), "utf8");
  const titles = [...readFileSync(path.join(root, "references/execution.md"), "utf8").matchAll(/^## (.+)$/gm)].map(([, title]) => title);
  assert.ok(titles.length > 3);
  for (const title of titles.filter((name) => name !== "Sources")) {
    assert.ok(text.includes(`"references/execution.md#${title}"`), `SKILL.md names no selection for ${title}`);
    assert.equal(readParts(root, `references/execution.md#${title}`).length, 1, title);
  }
  // The introduction of the reference cannot be selected, so its one rule is here.
  assert.match(text.replace(/\s+/g, " "), /Use the same task fixtures and assertions on both agents\./);
  for (const step of steps) assert.ok(skill + step < before, `one step: ${skill + step}`);
  const total = steps.reduce((sum, step) => sum + step, skill);
  assert.ok(total <= before, `all steps: ${total}`);
});

test("delivery-common names its references without whole reads", () => {
  const skill = readFileSync(path.join(skillRoot, "SKILL.md"), "utf8");
  const prose = skill.replace(/\s+/g, " ");
  assert.match(prose, /Do not open them whole: the links below only name them/);
  assert.match(prose, /read only `"SKILL\.md#Run the Reviewer"`/);
  assert.doesNotMatch(prose, /after-prepare/);
});
