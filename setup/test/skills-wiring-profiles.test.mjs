import assert from "node:assert/strict";
import { cp, mkdtemp, mkdir, readdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { parse } from "yaml";
import { requireSourcePath, resolveProfiles } from "../skill-profiles.js";
import {
  repoRoot,
  skillsRuntime,
  readText,
  readRepoProfile,
  skillsForSource,
} from "./skills-helpers.mjs";

const githubLocalSkills = [
  "task-create",
  "github-common",
  "task-spec-review",
  "task-triage",
  "triage-common",
  "task-start",
  "task-delivery",
  "agent-workflow",
  "worktree-cleanup",
  "pr-create",
  "github-pr-ai-review-followup",
  "github-pr-review-request",
  "github-pr-codex-review-cycle",
  "pr-publish",
  "github-pr-publish-and-ai-review-request",
  "pr-review",
];
const azureDevOpsLocalSkills = [
  "azure-devops-common",
  "task-create",
  "task-spec-review",
  "task-triage",
  "triage-common",
  "task-start",
  "task-delivery",
  "agent-workflow",
  "pr-create",
  "pr-publish",
  "pr-review",
  "worktree-cleanup",
];
const baseLocalSkills = [
  "change-adversarial-review",
  "change-review",
  "change-security-review",
  "delivery-common",
  "design-preflight",
  "design-preflight-with-docs",
  "repo-execution-context",
  "find-unknowns",
  "shared-understanding",
  "learning-partner",
  "local-runtime-port-isolation",
  "worktree-runtime-cleanup",
  "worktree-build-warmup",
  "architect",
  "arena",
  "benchmark-checklist",
  "blast-radius",
  "create-formal-verification-skill",
  "create-verification-skill",
  "evaluate-skill",
  "how",
  "interrogate",
  "maintain-formal-verification-skill",
  "maintain-verification-skill",
  "principle-attack-the-premise",
  "principle-boundary-discipline",
  "principle-build-the-lever",
  "principle-encode-lessons-in-structure",
  "principle-experience-first",
  "principle-explain-the-number",
  "principle-fix-root-causes",
  "principle-laziness-protocol",
  "principle-make-operations-idempotent",
  "principle-minimize-reader-load",
  "principle-model-the-domain",
  "principle-prove-it-works",
  "principle-redesign-from-first-principles",
  "principle-subtract-before-you-add",
  "principle-type-system-discipline",
  "principles",
  "statechart",
  "verification-audit",
  "why",
];

test("repository profiles keep provider workflow skills separated", async () => {
  for (const profileName of ["base", "github", "azure", "azure-devops", "docs"]) {
    assert.equal(existsSync(path.join(repoRoot, "skills", "profiles", `${profileName}.json`)), true);
  }

  const base = await readRepoProfile("base");
  const github = await readRepoProfile("github");
  const azure = await readRepoProfile("azure");
  const azureDevOps = await readRepoProfile("azure-devops");
  const docs = await readRepoProfile("docs");

  assert.equal(base.description, "Provider-neutral baseline workflow skills for repository work.");
  assert.deepEqual(skillsForSource(base, "obra/superpowers"), []);
  assert.deepEqual(skillsForSource(base, "github/awesome-copilot"), ["git-commit"]);
  assert.deepEqual(skillsForSource(base, "mattpocock/skills"), [
    "code-review",
    "codebase-design",
    "diagnosing-bugs",
    "domain-modeling",
    "grilling",
    "handoff",
    "improve-codebase-architecture",
    "prototype",
    "research",
    "setup-matt-pocock-skills",
    "tdd",
    "teach",
    "writing-for-agents",
  ]);
  assert.deepEqual(base.local, baseLocalSkills);
  for (const skillName of ["code-review-expert", "find-skills", "web-design-guidelines", "writing-partner"]) {
    assert.equal(base.external.some((entry) => entry.skills.includes(skillName)) || base.local.includes(skillName), false, `${skillName} should not be in base`);
  }
  assert.deepEqual(docs.external, []);
  assert.deepEqual(docs.local, ["writing-partner"]);
  for (const skillName of githubLocalSkills) {
    assert.equal(base.local.includes(skillName), false, `${skillName} should not be in base`);
  }

  assert.deepEqual(skillsForSource(github, "github/awesome-copilot"), []);
  assert.deepEqual(github.local, githubLocalSkills);

  assert.deepEqual(skillsForSource(azure, "github/awesome-copilot"), []);
  assert.deepEqual(skillsForSource(azureDevOps, "github/awesome-copilot"), ["azure-devops-cli"]);
  assert.deepEqual(azureDevOps.local, azureDevOpsLocalSkills);

  for (const skillName of azureDevOpsLocalSkills) {
    assert.equal(existsSync(path.join(repoRoot, "skills", "local", skillName, "SKILL.md")), true);
  }
  for (const skillName of baseLocalSkills) {
    assert.equal(existsSync(path.join(repoRoot, "skills", "local", skillName, "SKILL.md")), true);
  }

  const result = spawnSync(
    process.execPath,
    [skillsRuntime, "profile", "validate", "--profile", "base,github,azure,azure-devops"],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        SETUP_DOTFILES_ROOT: repoRoot,
      },
      encoding: "utf8",
    },
  );

  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test("base and github local skill descriptions fit both per-entry budgets", async () => {
  const plan = resolveProfiles(repoRoot, ["base", "github"], ["codex", "claude-code"], "validate");
  for (const { name } of plan.local) {
    const relative = `skills/local/${name}/SKILL.md`;
    const source = await readText(requireSourcePath(repoRoot, relative, "file"));
    const frontmatter = source.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
    assert.ok(frontmatter, `${relative}: missing YAML frontmatter`);
    const metadata = parse(frontmatter[1]);
    assert.equal(typeof metadata?.description, "string", `${relative}: description must be a string`);
    const description = metadata.description.trim();

    // Budget the authored value, including internal whitespace.
    const codePoints = [...description].length;
    assert.ok(codePoints <= 1024, `${relative}: description has ${codePoints} code points, above Codex's 1,024 limit`);

    const whenToUse = typeof metadata.when_to_use === "string" ? metadata.when_to_use.trim() : "";
    const claudeEntry = whenToUse ? `${description} - ${whenToUse}` : description;
    assert.ok(claudeEntry.length <= 1536, `${relative}: description and when_to_use use ${claudeEntry.length} UTF-16 units, above Claude Code's default 1,536 limit`);
  }
});

test("delivery references resolve in copied profiles without the other provider", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "delivery-profile-test."));
  try {
    const base = await readRepoProfile("base");
    for (const [provider, delivery] of [
      ["github", "task-delivery"],
      ["azure-devops", "task-delivery"],
    ]) {
      const profile = await readRepoProfile(provider);
      const skillsDir = path.join(root, provider, "skills");
      await mkdir(skillsDir, { recursive: true });
      for (const name of new Set([...base.local, ...profile.local])) {
        await cp(path.join(repoRoot, "skills", "local", name), path.join(skillsDir, name), {
          recursive: true,
        });
      }

      const pending = [path.join(skillsDir, delivery, "SKILL.md"),
        path.join(skillsDir, "agent-workflow/SKILL.md"), path.join(skillsDir, "agent-workflow/workflows/delivery.md"),
        path.join(skillsDir, provider + "-common/references/task-delivery.md")];
      assert.equal(existsSync(path.join(skillsDir, provider === "github" ? "azure-devops-common" : "github-common")), false);
      const visited = new Set();
      while (pending.length > 0) {
        const file = pending.pop();
        if (visited.has(file)) continue;
        visited.add(file);
        const content = await readText(file);
        for (const [, target] of content.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
          if (/^[a-z][a-z\d+.-]*:/i.test(target)) continue;
          const relative = target.split("#")[0];
          if (!relative) continue;
          const resolved = path.resolve(path.dirname(file), relative);
          assert.equal(resolved.startsWith(skillsDir + path.sep), true, `${file}: ${target}`);
          assert.equal(existsSync(resolved), true, `${file}: missing copied reference ${target}`);
          if (resolved.endsWith(".md")) pending.push(resolved);
        }
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("the shared safe branch name check resolves and runs in copied base and provider profiles", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "branch-check-profile-test."));
  const link = "../delivery-common/scripts/check-branch-name.mjs";
  try {
    const base = await readRepoProfile("base");
    for (const provider of ["github", "azure-devops"]) {
      const profile = await readRepoProfile(provider);
      const skillsDir = path.join(root, provider, "skills");
      await mkdir(skillsDir, { recursive: true });
      for (const name of new Set([...base.local, ...profile.local])) {
        await cp(path.join(repoRoot, "skills", "local", name), path.join(skillsDir, name), {
          recursive: true,
        });
      }

      const callers = [];
      for (const name of profile.local) {
        const content = await readText(path.join(skillsDir, name, "SKILL.md"));
        if (!content.includes(`](${link})`)) continue;
        callers.push(name);
        const script = path.resolve(skillsDir, name, link);
        assert.equal(existsSync(script), true, `${provider}/${name}: missing ${link}`);
        const safe = spawnSync(process.execPath, [script, "--", "main", "feat/1-x"], { encoding: "utf8" });
        assert.equal(safe.status, 0, `${provider}/${name}: ${safe.stderr}`);
        const unsafe = spawnSync(process.execPath, [script, "--", "main", "-x"], { encoding: "utf8" });
        assert.equal(unsafe.status, 3, `${provider}/${name}: leading - accepted`);
        assert.equal(unsafe.stderr, 'unsafe branch name: "-x"\n');
      }
      assert.notEqual(callers.length, 0, `${provider}: no skill runs the shared check`);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("every shared delivery-common script link resolves and runs in copied base and provider profiles", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "shared-script-profile-test."));
  const linkPattern = /\]\(((?:\.\.\/)+delivery-common\/scripts\/[A-Za-z0-9-]+\.mjs)\)/g;
  try {
    const base = await readRepoProfile("base");
    const linked = new Set();
    for (const provider of ["github", "azure-devops"]) {
      const profile = await readRepoProfile(provider);
      const skillsDir = path.join(root, provider, "skills");
      await mkdir(skillsDir, { recursive: true });
      const installed = [...new Set([...base.local, ...profile.local])];
      for (const name of installed) {
        await cp(path.join(repoRoot, "skills", "local", name), path.join(skillsDir, name), {
          recursive: true,
        });
      }

      for (const name of installed) {
        const docs = [path.join(skillsDir, name, "SKILL.md")];
        const references = path.join(skillsDir, name, "references");
        if (existsSync(references)) {
          for (const entry of await readdir(references)) {
            if (entry.endsWith(".md")) docs.push(path.join(references, entry));
          }
        }
        for (const doc of docs) {
          if (!existsSync(doc)) continue;
          for (const [, link] of (await readText(doc)).matchAll(linkPattern)) {
            const script = path.resolve(path.dirname(doc), link);
            assert.equal(existsSync(script), true, `${provider}/${path.relative(skillsDir, doc)}: missing ${link}`);
            const usage = spawnSync(process.execPath, [script], { encoding: "utf8" });
            assert.equal(usage.status, 2, `${provider}/${path.relative(skillsDir, doc)}: ${link} did not run`);
            linked.add(path.basename(script));
            if (path.basename(script) === "check-cleanup-targets.mjs") {
              // The cleanup target check runs the push target check and the
              // read-only runtime listings from the same installed tree.
              for (const dependency of [
                "check-push-target.mjs",
                "../../worktree-runtime-cleanup/scripts/list-processes.sh",
                "../../worktree-runtime-cleanup/scripts/list-stacks.sh",
              ]) {
                assert.equal(existsSync(path.resolve(path.dirname(script), dependency)), true, `${provider}: ${link} needs ${dependency}`);
              }
            }
          }
        }
      }
    }
    assert.ok(linked.has("check-push-target.mjs"), "no skill links the shared push target check");
    assert.ok(linked.has("check-cleanup-targets.mjs"), "no skill links the shared cleanup target check");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

const triageSkills = [
  ["github", "github-common"],
  ["azure-devops", "azure-devops-common"],
];
const recommendation = "../triage-common/references/recommendation.md";
async function readRecommendation(triage) {
  const dir = path.join(repoRoot, "skills", "local", "task-triage");
  const entry = await readText(path.join(dir, "SKILL.md"));
  assert.ok(entry.includes("[Recommendation](" + recommendation + ")"), triage);
  assert.ok(entry.includes("`node <target-script> --guide triage`"), triage);
  return readText(path.join(dir, recommendation));
}

function markdownAnchors(content) {
  return new Set(
    [...content.matchAll(/^#{1,6} (.+)$/gm)].map(([, heading]) =>
      heading.trim().toLowerCase().replace(/[^a-z0-9 -]/g, "").replace(/ /g, "-"),
    ),
  );
}

// Read-only skills (no push, no PR) must work from their provider profile
// alone. Follow every Markdown link and every backtick `../<skill>/...`
// reference: each target must exist, with its anchor. Recurse into the
// starting skill's own files and other skills' references, but only check that
// another workflow skill's SKILL.md exists: that link names where a rule
// lives, not something the read-only skill reads.
const taskSkills = [
  ["github", ["task-triage", "task-create", "task-spec-review"]],
  ["azure-devops", ["task-triage", "task-create", "task-spec-review"]],
];

function skillReferences(content) {
  const targets = [];
  for (const [, target] of content.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    if (!/^[a-z][a-z\d+.-]*:/i.test(target)) targets.push(target);
  }
  for (const [, target] of content.matchAll(/`((?:\.\.\/)+[a-z0-9-]+\/[A-Za-z0-9._\/#-]*)`/g)) {
    targets.push(target);
  }
  return targets;
}

test("task skills resolve in each copied provider profile without base", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "read-only-profile-test."));
  try {
    for (const [provider, skills] of taskSkills) {
      const profile = await readRepoProfile(provider);
      assert.equal(profile.local.includes("triage-common"), true, `${provider}: triage-common missing`);
      const skillsDir = path.join(root, provider, "skills");
      await mkdir(skillsDir, { recursive: true });
      for (const name of profile.local) {
        await cp(path.join(repoRoot, "skills", "local", name), path.join(skillsDir, name), {
          recursive: true,
        });
      }

      for (const skill of skills) {
        assert.equal(profile.local.includes(skill), true, `${provider}: ${skill} missing`);
        const skillDir = path.join(skillsDir, skill);
        const pending = [path.join(skillDir, "SKILL.md")];
        {
          const owner = provider + "-common";
          const name = skill.split("-").at(-1);
          const guide = "references/" + name + ".md";
          const entry = await readText(pending[0]);
          assert.ok(entry.includes("`node <target-script> --guide " + name + "`"), skill);
          const [, link] = entry.match(/\]\((\.\.\/[a-z-]+\/scripts\/resolve-task-target\.mjs)\)/);
          const usage = spawnSync(process.execPath, [path.resolve(skillDir, link)], { encoding: "utf8" });
          assert.equal(usage.status, 2, `${provider}/${skill}: the target check did not run without base`);
          pending.push(path.join(skillsDir, owner, guide));
        }
        const visited = new Set();
        while (pending.length > 0) {
          const file = pending.pop();
          if (visited.has(file)) continue;
          visited.add(file);
          const content = await readText(file);
          for (const target of skillReferences(content)) {
            const [relative, anchor] = target.split("#");
            const resolved = relative ? path.resolve(path.dirname(file), relative) : file;
            const where = `${provider}/${path.relative(skillsDir, file)}: ${target}`;
            assert.equal(resolved.startsWith(skillsDir + path.sep), true, where);
            assert.equal(existsSync(resolved), true, `${where}: missing in ${provider} alone`);
            if (!resolved.endsWith(".md")) continue;
            if (anchor) {
              assert.equal(markdownAnchors(await readText(resolved)).has(anchor), true, `${where}: missing anchor`);
            }
            const otherSkillEntry = path.basename(resolved) === "SKILL.md" && path.dirname(resolved) !== skillDir;
            if (!otherSkillEntry) pending.push(resolved);
          }
        }
        if (skill.endsWith("-triage")) {
          assert.equal(visited.has(path.join(skillsDir, "triage-common", "references", "lenses.md")), true, `${skill}: lenses not linked`);
        }
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("task-create uses the same task planning rules exactly once", async () => {
  const root = path.join(repoRoot, "skills/local");
  const link = "../triage-common/references/task-planning.md";
  const guide = (await readText(path.join(root, "triage-common/references/task-planning.md"))).replace(/\s+/g, " ");
  assert.doesNotMatch(guide, /GitHub|Azure DevOps|\.\.\//);
  assert.match(guide, /workstreams make implementation and review easier/i);
  // Check distinctive phrases in the shared rules and their former inline versions.
  const rules = [
    /separate deliverables/i, /otherwise parallel/i, /shared resources such as/i,
    /verification result is a prerequisite/i, /in earlier waves/i, /overlapping touched areas/i,
    /lightest means/i, /verification cost affects no plan/i, /duration alone/i,
    /only a person can/i, /split (?:that reduces|to reduce) expensive verification/i,
  ];
  for (const rule of rules) assert.equal(guide.match(new RegExp(rule, "ig"))?.length, 1, rule.source);
  const text = await readText(path.join(root, "task-create", "SKILL.md"));
  const steps = text.split(/^\d+\. /m);
  assert.ok(steps[3].includes(`Read and apply [task planning](${link})`));
  assert.equal(skillReferences(text).filter(target => target === link).length, 1);
  assert.match(steps[4], /Show a preview/);
  assert.match(steps[5], /Wait for explicit user confirmation/);
  assert.match(steps[6].replace(/\s+/g, " "), /keep the body text as the source of truth, continue, and report/);
  const create = async owner => (await readText(path.join(root, owner, "references/create.md"))).replace(/\s+/g, " ");
  const github = await create("github-common");
  const azure = await create("azure-devops-common");
  for (const file of [text.replace(/\s+/g, " "), github, azure]) {
    for (const rule of rules) assert.doesNotMatch(file, rule);
  }
  assert.match(github, /Prefer one issue for one clear outcome and implementation path/i);
  assert.match(github, /Always split issues for independent deliverables, different owners or subsystems, meaningful sequencing, or parts that can be implemented in parallel\./i);
  assert.match(github, /only when there are 3 or more child issues, or when dependencies\/order/i);
  for (const file of [text, azure]) assert.doesNotMatch(file, /always split|3 or more child/i);
});

test("triage skills rank through the shared lenses without restating them", async () => {
  const lenses = await readText(path.join(repoRoot, "skills", "local", "triage-common", "references", "lenses.md"));
  const valid = lenses.match(/Valid lenses: (.+), matched exactly/)[1].match(/`([a-z]+)`/g).map((name) => name.slice(1, -1));
  assert.deepEqual(valid, ["deliver", "stabilize"]);
  assert.match(lenses, /- No `lens=` argument: use `deliver`\./);
  assert.match(lenses, /`Unknown lens: <value>\. Valid lenses: deliver, stabilize\.`/);
  assert.match(lenses, /\*\*Prefers wins:\*\* an item a Prefers rule places keeps that place even when\s+it also matches the lens's Defers/);
  assert.match(lenses, /4\. Place last the Defers items that no Prefers rule places\./);
  for (const name of valid) {
    const section = lenses.split(`\n## Lens: ${name}\n`)[1]?.split("\n## ")[0];
    assert.ok(section, `missing lens section ${name}`);
    for (const field of ["**Basis.**", "**Prefers**", "**Defers:**", "**Report basis:**"]) {
      assert.equal(section.includes(field), true, `${name}: missing ${field}`);
    }
  }

  for (const [, triage] of triageSkills) {
    const skill = await readText(path.join(repoRoot, "skills", "local", triage, "references/triage.md"));
    const procedure = await readRecommendation(triage);
    assert.ok(procedure.includes("[lens](lenses.md#choose-the-lens)"), triage);
    assert.ok(procedure.includes("under the lens, following [Rank](lenses.md#rank)"), triage);
    assert.match(skill, /\*\*Current State\*\*\n- Lens: <lens>\n- Basis: <the lens's report basis>\n/, triage);
    assert.match(procedure, /If product intent or the lens basis is\s+unclear/, triage);
    assert.match(procedure, /classify every item\s+under \[Readiness\]\(readiness\.md\) before ranking/, triage);
    assert.doesNotMatch(
      skill + procedure,
      /unblock later work|Prefer unblocking work|moderate blast radius|thin vertical|Deferred foundation|Valid lenses|policy-setting/,
      `${triage} restates ranking rules owned by triage-common`,
    );
  }
});

test("both triage workflows check dirty worktrees and apply the shared parallel rules", async () => {
  const root = path.join(repoRoot, "skills", "local");
  const rules = (await readText(path.join(root, "triage-common/references/parallel-work.md"))).replace(/\s+/g, " ");
  assert.match(rules, /every actionable item with no outstanding blockers in the current wave, including provisional placements/);
  assert.match(rules, /Mark list-only items and items whose areas remain unchecked as unverified/);
  assert.match(rules, /Group only verified items in both the current wave and the \[detail band\]/);
  assert.match(rules, /open PRs and other worktrees, including uncommitted changes\. Leave affected items out/);
  assert.match(rules, /comparison is unavailable, mark the item unverified/);
  assert.match(rules, /Require disjoint touched areas\..*shared resources/);
  assert.match(rules, /Exclude ordering dependencies/);
  for (const [, triage] of triageSkills) {
    const skill = await readText(path.join(root, triage, "references/triage.md"));
    const procedure = await readRecommendation(triage);
    assert.ok(procedure.includes("[active work](readiness.md#active-work)"), triage);
    assert.ok(procedure.includes("[Readiness](readiness.md#group)"), triage);
    assert.ok(procedure.includes("[Parallel Work](parallel-work.md)"), triage);
    assert.doesNotMatch(skill + procedure, /Build the current wave|Within the current wave, group/, triage);
  }
});

test("triage skills read item text only for the shared detail band", async () => {
  const detailReads = await readText(path.join(repoRoot, "skills", "local", "triage-common", "references", "detail-reads.md"));
  assert.match(detailReads, /Before reading any item description, place every open item from:/);
  assert.match(detailReads, /native blocking and parent-child relationships, each reduced to the related\s+item's ID and state/);
  assert.match(detailReads, /Read the full text, description and comments, of every item in the \*\*detail\s+band\*\*/);
  assert.match(detailReads, /- any open item natively blocked by a band item, because a lens can rank a\s+blocker by the work it unblocks;/);
  assert.match(detailReads, /The band is\s+complete when a pass adds no item\./);
  assert.match(detailReads, /Whenever a read changes an item's\s+class, severity, or core-path standing, re-place it together with the items\s+that block it/);
  assert.match(detailReads, /never on how\s+a project writes its item descriptions/);

  const reportLine = /- Local branch\/state: <short note>\n- Detail reads: <[^>]+ read in full>; list only: <[^>]+ placed from list data, or "none">\n/;
  for (const [, triage] of triageSkills) {
    const skill = await readText(path.join(repoRoot, "skills", "local", triage, "references/triage.md"));
    assert.ok((await readRecommendation(triage)).includes("[Detail Reads](detail-reads.md)"), triage);
    assert.match(skill, reportLine, `${triage} lost the detail reads report line`);
    assert.doesNotMatch(skill, /plausible candidates|each plausible|detail band|adds no item/, `${triage} restates or bypasses the detail-read rules`);
  }

  const github = await readText(path.join(repoRoot, "skills", "local", "github-common", "references/triage.md"));
  assert.match(github, /`gh issue view <number> --json number,state,body,comments --jq '\{number, state, body, comments: \[\.comments\[\] \| \{author: \.author\.login, createdAt, body\}\]\}' --repo <host>\/<owner>\/<repo>`/);
  for (const api of ["dependencies/blocked_by", "sub_issues"]) {
    assert.match(
      github,
      new RegExp(`\`gh api --hostname <host> --paginate repos/<owner>/<repo>/issues/<number>/${api} --jq '\\.\\[\\] \\| \\{repository: \\(\\.repository_url \\| sub\\("\\^\\.\\*/repos/"; ""\\)\\), number, state\\}'\``),
      `${api} is not bound to the host, paginated, and reduced to number and state`,
    );
  }
  const azure = await readText(path.join(repoRoot, "skills", "local", "azure-devops-common", "references/triage.md"));
  assert.match(azure, /--expand relations --query "relations\[\?rel=='System\.LinkTypes\.Dependency-Reverse'/);
  assert.match(azure, /`az boards work-item show --id <id> --org <org-url> --expand none --fields System\.State,System\.Description,Microsoft\.VSTS\.TCM\.ReproSteps,Microsoft\.VSTS\.Common\.AcceptanceCriteria,System\.CommentCount`,/);
  assert.doesNotMatch(azure, /work-item show --id <[a-z-]+> --fields/, "azure --fields without --expand none conflicts with the default expansion");
  assert.match(azure, /rel=='System\.LinkTypes\.Hierarchy-Forward' \|\| rel=='System\.LinkTypes\.Hierarchy-Reverse' \|\| rel=='ArtifactLink'/);
  assert.match(azure, /--id <linked-id> --org <org-url> --expand none --fields System\.TeamProject,System\.State/);
  assert.match(azure, /az devops invoke --org <org-url> --area wit --resource comments [^`]*--api-version 7\.1-preview --query/);
  assert.doesNotMatch(azure, /--api-version \d+\.\d+-preview\.\d/, "az devops invoke cannot parse a resource version");
  assert.match(
    azure,
    /`\[System\.TeamProject\] = '<project>'` and the resolved project name, never\s+`@project`/,
    "az boards query leaves @project unresolved and returns no rows",
  );
  assert.match(
    azure,
    /fails with `TF51535: Cannot find field`[^.]*;\s+repeat the read without the field it\s+names\./,
    "a process without ReproSteps or AcceptanceCriteria fails the whole detail read",
  );
});

test("Azure triage reports an incomplete overview before relying on returned candidates", async () => {
  const skill = await readText(path.join(repoRoot, "skills", "local", "azure-devops-common", "references/triage.md"));
  const overviewStep = skill.match(/\n## Overview\n([\s\S]*?)\n## Details/)?.[1];
  assert.ok(overviewStep, "missing overview step");
  const overview = overviewStep.replace(/\s+/g, " ");
  assert.match(overview, /Prefer repository or project guidance when it defines the query\. Require the same organization and project\. Keep any CLI output options it specifies, including a `--query` filter, and triage the candidates it returns\. - Otherwise use `az boards query --org <org-url> --wiql <wiql>`/);
  const select = overview.match(/`SELECT ([^`]+)`/)?.[1];
  assert.ok(select, "the default overview must name its full projection");
  const fields = [...select.matchAll(/\[([^\]]+)\]/g)].map(([, field]) => field);
  assert.deepEqual(fields, [
    "System.Id", "System.Title", "System.State", "System.WorkItemType", "System.Tags",
    "System.IterationPath", "Microsoft.VSTS.Common.Severity", "Microsoft.VSTS.Common.Priority",
  ]);
  const encodedLength = fields.map(encodeURIComponent).join("%2C").length;
  assert.match(overview, new RegExp(`${encodedLength} URL-encoded characters[^.]+800-character field budget`));
  assert.match(overview, /If a known project-defined projection exceeds that budget, report possible\s+omission of trailing fields/);
  assert.match(overview, /Treat unavailable fields needed for triage as\s+unknown and report the limitation/);
  assert.match(overview, /When guidance leaves CLI output options open for `az boards query`, use `--output json` without a `--query` filter/);
  assert.match(overview, /When the original JSON array from a successful query is available, count its rows before filtering, sorting, or reading relations/);
  assert.match(overview, /At 1,000 or more rows, flag the overview as potentially\s+incomplete in \*\*Current State\*\*/);
  assert.match(overview, /If the unfiltered array is unavailable, report that completeness could\s+not be checked in \*\*Current State\*\*/);
  assert.match(overview, /In either case, label the ranking, blocker assessment, and\s+parallel recommendations as provisional for the retrieved candidates/);
  assert.match(skill, /^- Candidate Work Items: <count with a completeness warning when applicable>$/m);
});

// Upstream pstack's 24 principle skills at the pinned commit (pstack/skills/principle-<name>/).
const pstackPrinciples = [
  "attack-the-premise", "boundary-discipline", "build-the-lever", "encode-lessons-in-structure",
  "exhaust-the-design-space", "experience-first", "explain-the-number", "fix-root-causes",
  "foundational-thinking", "guard-the-context-window", "laziness-protocol",
  "make-operations-idempotent", "migrate-callers-then-delete-legacy-apis", "minimize-reader-load",
  "model-the-domain", "never-block-on-the-human", "outcome-oriented-execution", "prove-it-works",
  "redesign-from-first-principles", "separate-before-serializing-shared-state",
  "sequence-verifiable-units", "subtract-before-you-add", "test-behavior-not-implementation",
  "type-system-discipline",
];
const principleDispositions = ["Leaf:", "Covered:", "Not adopted:", "Deferred:"];

test("the principles index gives every pstack principle one disposition with its evidence", async () => {
  const index = await readText(path.join(repoRoot, "skills", "local", "principles", "SKILL.md"));
  const description = index.match(/^description: (.*)$/m)[1];
  assert.match(description, /or when a pstack principle is named, by its title or its upstream skill name\.$/);
  const source = index.slice(index.indexOf("\n## Source\n"));
  assert.match(source, /0b46ec399d55f2829e88822998f53b84944837d3[^\n]*\n[^\n]*`Upstream:` quote is from that commit's\s+`pstack\/skills\/principle-<title>\/SKILL\.md`, with the title in kebab case,/);
  // A title whose kebab case is not its upstream name is named once in Source.
  const renamed = new Map([...source.replace(/\s+/g, " ").matchAll(/except ([^,]+?), whose upstream skill is `principle-([a-z0-9-]+)`/g)]
    .map(([, title, name]) => [title, name]));

  const rows = new Map();
  for (const [, title, body] of index.matchAll(/^- \*\*(.+?)\.\*\* ([\s\S]*?)(?=\n- \*\*|\n\n)/gm)) {
    assert.equal(rows.has(title), false, `${title} is listed twice`);
    rows.set(title, body.replace(/\s+/g, " "));
  }
  const upstreamName = (title) => renamed.get(title) ?? title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  assert.deepEqual([...rows.keys()].map(upstreamName).sort(), [...pstackPrinciples].sort());

  for (const [title, row] of rows) {
    const found = principleDispositions.filter((label) => row.includes(label));
    assert.equal(found.length, 1, `${title}: expected one disposition, found ${found.join(", ") || "none"}`);
    const [label] = found;
    assert.match(row.slice(row.indexOf(label) + label.length), /^ \S/, `${title}: ${label} names no target or reason`);
    const kebab = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    if (label === "Leaf:") {
      assert.equal(row.includes(`(../principle-${kebab}/SKILL.md)`), true, `${title}: leaf link`);
      assert.equal(existsSync(path.join(repoRoot, "skills", "local", `principle-${kebab}`, "SKILL.md")), true, `${title}: leaf skill`);
    } else {
      assert.match(row, /Upstream: "[^"]+"/, `${title}: no upstream quote`);
      assert.equal(row.includes("Delta:") && label !== "Covered:", false, `${title}: a Delta belongs to a Covered row`);
    }
  }
});
