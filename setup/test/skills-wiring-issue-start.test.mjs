import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  repoRoot,
  readText,
} from "./skills-helpers.mjs";

const flat = (text) => text?.replace(/\s+/g, " ");
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const scriptClause = "where `<script>` is [`check-branch-name.mjs`](../delivery-common/scripts/check-branch-name.mjs) resolved from this skill's directory";
const quoteRule = "Write a name into this or any command only when it uses solely ASCII letters, digits, `/`, `.`, `_`, and `-`; any other name is not safe, without running the check.";
// The one-line run of the shared safe branch name check, as each calling step states it.
const safeBranchRun = (subject, args) => new RegExp(escapeRegExp(
  `Stop and report ${subject} unless it is a **safe branch name** before running any command with it: run \`node <script> -- ${args}\`, ${scriptClause}, and continue only on exit 0. ${quoteRule}`,
));
// Drops the check's own command, which single-quotes names on purpose.
const withoutCheckRuns = (text) => text.replace(/`node <script> -- [^`]*`/g, "");
const upstreamRead = /`git config --get-all branch\.<branch>\.remote` and `git config --get-all branch\.<branch>\.merge`[^.]*?ref\. No output means no upstream\. With more than one value for either key, stop and report/;
const preparation = "../delivery-common/references/worktree-preparation.md";

test("isolated capability trials reuse installed rules and stop before the next operation", async () => {
  const trial = (name) => readText(path.join(repoRoot, "setup/test/fixtures", name, "SKILL.md")).then(flat);
  const readiness = await trial("task-readiness");
  assert.match(readiness, /Never contact a provider, change files, start work/);
  assert.match(readiness, /triage-common\/references\/readiness\.md/);
  const workspace = await trial("prepare-workspace");
  assert.match(workspace, /explicit request.*Recheck .*task-readiness\/SKILL\.md.*safe branch name check/);
  assert.ok(workspace.includes("safe branch name check from step 4 of [Task Start](../../../../skills/local/task-start/SKILL.md)"));
  assert.match(workspace, /worktree-preparation\.md.*upstream check.*Never run setup, tests, workers/);
  const guide = flat(await readText(path.join(repoRoot, "skills/local/triage-common/references/readiness.md")));
  assert.match(guide, /Stop and report a mismatch.*request, repository context and supplied evidence/);
  assert.match(guide, /union of text and native blockers.*repository and number.*project's completed states/);
  assert.match(guide, /identify the missing source.*unresolved.*Neither a tracker nor an unresolved item is ready/);
  assert.match(guide, /open GitHub child or incomplete Azure child makes its parent a tracker/);
  assert.match(guide, /child list is unavailable or incomplete.*child's state is unknown.*otherwise actionable item unresolved/);
  assert.match(guide, /recheck the target, dependency and child links, their states and active changes even at the same item revision/);
  assert.match(guide, /Keep a still-valid command.*new blocker.*give the reason and the applicable command for use after resolution/);
  assert.match(guide, /touched areas and project instructions.*revisit verification and review advice.*without running tests, launching reviews or invoking explicit-only workflows/);
  assert.match(guide, /parallel-work\.md#conflicts/);
});

test("task-start rechecks local context before any resumed read and selects one guide", async () => {
  const local = path.join(repoRoot, "skills/local");
  const skill = await readText(path.join(local, "task-start/SKILL.md"));
  const workflow = skill.split("## Workflow\n")[1].split("\n## ")[0];
  const steps = workflow.split(/^\d+\. /m).map(flat);
  const advice = steps[0];
  assert.match(advice, /All advice requires full readiness.*test command alone is insufficient/);
  assert.match(advice, /target and item, dependencies and children with their states, active PRs and worktrees/);
  assert.match(advice, /Only for requested test advice, also check repository test guidance and include the applicable test command/);
  assert.match(advice, /Attempt every required read.*missing only if the read fails or is prohibited/);
  assert.match(advice, /item ID, observed GitHub `updatedAt` or Azure revision, readiness verdict and reasons, and any gaps/);
  assert.match(advice, /After interruption, start at step 1 and refresh all this evidence before answering, even when resuming for test advice only/);
  assert.match(advice, /narrows the same uninterrupted task.*keep valid observations.*all required evidence is already current.*return the advice immediately/);
  assert.match(advice, /Do not propose or perform any further operations, including local checks.*complete the missing checks.*keep any still-valid advice/);
  assert.match(steps[1], /target changes, evidence is stale or fresh readiness is requested.*--guide start` from the task's checkout and wait/);
  assert.match(steps[1], /every new or resumed request.*after interruption.*before any provider operation run `node <target-script> --guide start`.*Never batch a service read/);
  assert.match(steps[1], /Continue only on a printed verdict `resolved`, with its target and guide alone\. Otherwise stop and report the reason.*prior context receipt.*cannot replace it.*Ask for a missing item\. Never guess it from the branch/);
  assert.match(steps[2], /Even for one .*git worktree list --porcelain.*fresh PR data/);
  assert.match(steps[2], /refresh the item, dependencies, children.*even at the same revision.*pending attempt is not a received result/);
  assert.doesNotMatch(workflow, /task-spec-review|`gh |`az /);
  for (const name of ["github-common", "azure-devops-common"]) {
    const evidence = flat(await readText(path.join(local, name, "references/start.md")));
    assert.match(evidence, /step 1 of task-start/, name);
    assert.doesNotMatch(evidence, /later request|narrow|resume/i, name);
    assert.match(evidence, /Stop before fetching if the requested target conflicts/, name);
    assert.doesNotMatch(evidence, /When multiple .*list (open|active) PRs/i, name);
    if (name === "github-common") {
      assert.match(evidence, /gh pr list .*--state open .*closingIssuesReferences.*report the gap/);
      for (const relation of ["dependencies/blocked_by", "sub_issues"]) {
        assert.ok(evidence.includes("gh api --hostname <host> --paginate repos/<owner>/<repo>/issues/<number>/" + relation), relation);
      }
      assert.match(evidence, /blocker API fails, use the body lines.*kind, repository, number and state.*Keep successful reads/);
      assert.match(evidence, /For both new and reused worktrees.*only a documented repository convention/);
    } else {
      assert.doesNotMatch(evidence, /documented repository convention/);
      assert.match(evidence, /local remotes, extension and defaults before any service operation/);
      assert.match(evidence, /System\.LinkTypes\.Hierarchy-Forward.*child and blocker.*--org <org-url> --expand none --fields System\.TeamProject,System\.State/);
      assert.match(evidence, /az repos pr list .*--repository <repo> --status active .*--skip .*artifact links/);
    }
  }
  assert.ok(steps[3].includes("[Readiness](../triage-common/references/readiness.md)"));
  assert.match(steps[3], /Stop before step 4.*even for one/i);
  assert.match(steps[3], /For readiness or advice only, return .*even when blocked\. Do not invoke triage or prepare a workspace/);
  assert.match(flat(skill), /Direct Start includes implementation unless the user sets an earlier stop/);
  assert.match(steps[4], /A \*\*safe branch name\*\* passes .*check-branch-name\.mjs/);
  assert.match(steps[5], /Worktree Preparation.*request includes implementation and the baseline passes, implement in that worktree.*worker handoff/);
  assert.match(steps[6], /entire requested set.*before creating.*worktree/i);
  assert.match(steps[6], /Continue only for implementation after all baselines pass.*Dispatch one worker per/);
});

test("task-start requires the same worktree checks before setup, including on reuse", async () => {
  const start = "task-start";
  const skill = await readText(path.join(repoRoot, "skills", "local", start, "SKILL.md"));
  const prep = flat(skill.match(/\n## Worktree Preparation\n[\s\S]*?(?=\n## )/)?.[0]);
  assert.ok(prep, `${start}: missing Worktree Preparation`);
  assert.ok(prep.includes(`follow [Worktree preparation](${preparation}) through the upstream check, including on reuse.`));
  assert.match(prep, /Stop before any worktree or branch change if the procedure is unavailable\..*safe branch name check from step 4 and its approval limits\..*1\. Read .*setup.*2\. Run the smallest relevant documented baseline check before editing/);
  assert.match(prep, /upstream check.*For workspace only, return the verified preparation result before setup.*1\. Read/, start);
  assert.match(prep, /If the baseline fails or is unavailable, stop without repair, implementation or worker dispatch/, start);
  assert.match(prep, /For baseline only, return even on success without edits or worker dispatch/, start);
  assert.match(prep, /selected guide.s additional base requirements/);
  assert.doesNotMatch(skill, /git worktree add|git config --get|git branch --unset-upstream|@\{upstream\}|%\(upstream/, start);
});

test("shared preparation checks the base, creates without tracking and checks configured upstreams", async () => {
  const prep = await readText(path.join(repoRoot, "skills/local/delivery-common/references/worktree-preparation.md"));
  const steps = prep.split(/^\d+\. /m).map(flat);
  assert.match(steps[1], /`git status --short` and `git worktree list --porcelain`.*ownership match the task and no other worker is using it/);
  assert.match(steps[1], /reused branch[^.]*safe branch name.*before running any command with it/);
  assert.match(steps[1], /For reuse, resolve its base as in step 2 and check its upstream as in step 5\./);
  assert.match(steps[2], /^Resolve the base from the user's request or repository convention\. Otherwise inspect the default branch and local branch state\./);
  assert.match(steps[2], /Ask only if the intended base remains ambiguous\..*Record the chosen base ref and commit\./);
  assert.match(steps[2], /Before any upstream change on reuse.*original base ref and commit.*preparation result or creation history/);
  assert.match(steps[2], /same ref.*original commit is an ancestor of both the worktree HEAD and the current base tip.*git merge-base --is-ancestor/);
  assert.match(steps[2], /pinned base commit must match the original.*stop without changing the workspace or upstream.*verified reuse go to step 5/);
  assert.match(steps[3], /Check for path and branch collisions/);
  assert.match(steps[4], /actual target path is ignored with `git check-ignore`/);
  const check = steps[5];
  assert.match(check, /For a new worktree, follow applicable approval rules.*`git worktree add --no-track -b <branch> <path> <base>`.*Never fall back.*Verify the resulting path and branch.*For both new and reused worktrees/);
  assert.doesNotMatch(prep, /git worktree add -b|@\{upstream\}|%\(upstream|git config --get branch/);
  assert.match(check, upstreamRead);
  assert.match(check, /no upstream or the same-named branch on the publication remote/);
  assert.match(check, /base or its local branch \(remote `\.`\).*`git branch --unset-upstream <branch>`/);
  assert.match(check, /Stop and report any other upstream/);
  assert.match(check, /Return the target, owner, actual path and branch, base ref and commit, upstream and whether the workspace was created or reused/);
  assert.match(check, /original base separately from the current tip/);
  assert.match(check, /workspace-only request, stop here before setup, tests, worker dispatch or implementation/);
  assert.match(check, /caller owns setup, baseline checks and worker dispatch/);
});

test("task-start restricts branch names to shell-safe characters", async () => {
  const start = "task-start";
  const skill = await readText(path.join(repoRoot, "skills", "local", start, "SKILL.md"));
  const workflow = flat(skill.match(/\n## Workflow\n[\s\S]*?(?=\n## )/)?.[0]);
  assert.ok(workflow, `${start}: missing Workflow`);
  assert.match(workflow, /Derive `<slug>` from the [^.]*title using only lowercase ASCII letters, digits, and hyphens \(`\[a-z0-9-\]`\); drop or replace every other character\./, `${start}: slug charset`);
  assert.match(workflow, /If no characters remain, write a short English slug from the [^.]* content in the same character set\./, `${start}: empty slug`);
  assert.match(workflow, new RegExp(escapeRegExp(`A **safe branch name** passes \`node <script> -- '<name>'\` with exit 0, ${scriptClause}. ${quoteRule}`)), `${start}: safe branch check`);
  assert.match(workflow, /Use a branch name supplied by the user or reused from an existing worktree as-is only when it is a safe branch name; otherwise, including when the check cannot run, stop and report it before running any command with it\./, `${start}: unsafe branch stops`);
  assert.doesNotMatch(withoutCheckRuns(skill), /["']<branch>["']/, `${start}: the charset rule replaces quoting <branch>`);
});

const pushScriptClause = "where `<push-script>` is [`check-push-target.mjs`](../delivery-common/scripts/check-push-target.mjs) resolved from this skill's directory";
const pushTargetRule = "push only to the remote the user names, or the single remote that names the repository, with an explicit `<branch>:refs/heads/<branch>` refspec; with more than one remote and none named, ask.";

test("publish skills check the upstream with the push target script around a visible push", async () => {
  for (const publish of ["pr-publish"]) {
    const skill = await readText(path.join(repoRoot, "skills", "local", publish, "SKILL.md"));
    const push = flat(skill.match(/^### Push the branch\n[\s\S]*?(?=\n##)/m)?.[0]);

    assert.ok(push, `${publish}: missing push step`);
    assert.match(push, /`<remote>` is the [^.]*remote resolved under \*\*Resolve the target\*\*\./, `${publish}: remote binding`);
    assert.match(push, /Use only the (base|target) selected during PR lookup/, `${publish}: base definition`);
    const pre = push.indexOf("`node <push-script> pre --branch '<branch>' --remote '<remote>' --base '<");
    const run = push.indexOf("`git push -u <remote> <branch>:refs/heads/<branch>`");
    const post = push.indexOf("`node <push-script> post --branch '<branch>' --remote '<remote>'`");
    assert.ok(pre >= 0 && run > pre && post > run, `${publish}: pre check, visible push, post check in order`);
    assert.ok(push.includes("`git push -u <remote> <branch>:refs/heads/<branch>`. Write the checked branch and remote names out in this command, and use no shell variable, with or without braces: zsh treats letters such as `:r`, `:a`, `:c` or `:e` after an unbraced variable as modifiers and changes the refspec."), `${publish}: literal push`);
    assert.match(push, /Continue only on exit 0, and report the note it prints when the push replaces a PR base upstream\. On exit 3, stop and report the upstream it names; it may back an existing PR\./, `${publish}: pre outcome`);
    assert.match(push, /stop and report unless it exits 0\./, `${publish}: post outcome`);
    assert.match(push, /stop and report an existing PR's (base|target) that does not use solely ASCII letters, digits, `\/`, `\.`, `_`, and `-`/, `${publish}: existing base written only when safe`);
    assert.doesNotMatch(push, /`git push -u <remote> <branch>`/, `${publish}: bare push follows push.default=upstream to the base`);
    assert.doesNotMatch(push, /normal push/, `${publish}: every push case uses the refspec`);
    assert.doesNotMatch(push, /git config --get-all|Re-read the upstream/, `${publish}: upstream prose moved into the script`);
  }
});

test("publish skills check the branch name and resolve the push remote with the push target script", async () => {
  for (const publish of ["github-common", "azure-devops-common"]) {
    const skill = await readText(path.join(repoRoot, "skills", "local", publish, "references/pr-publish.md"));
    const shared = await readText(path.join(repoRoot, "skills", "local", "pr-publish", "SKILL.md"));
    const context = flat(skill.match(/^### Resolve the target\n[\s\S]*?(?=\n##)/m)?.[0]) + " " + flat(shared.match(/^### Resolve the target\n[\s\S]*?(?=\n##)/m)?.[0]);

    assert.ok(context, `${publish}: missing Resolve the target`);
    assert.match(context, safeBranchRun("the branch", "'<branch>'"), `${publish}: safe branch name`);
    assert.match(context, /leading `\+`[^.]*force push/, `${publish}: + refspec refused`);
    assert.match(context, new RegExp(escapeRegExp(`by the **push target rule**: ${pushTargetRule}`)), `${publish}: push target rule`);
    assert.match(context, new RegExp(escapeRegExp(pushScriptClause)), `${publish}: script link`);
    assert.match(context, /adding `--remote '<name>'` when the user names a remote that uses solely ASCII letters, digits, `\/`, `\.`, `_`, and `-` \(ask again for any other name\)/, `${publish}: user-named remote written only when safe`);
    assert.match(context, /On exit 3, stop and ask the user to name the remote, listing the candidates it reports; stop and report any other status\./, `${publish}: exit handling`);
    assert.doesNotMatch(context, /git remote -v|ignoring the scheme|decoding percent-encoding|letter case/, `${publish}: URL normalization moved into the script`);
  }

  const github = flat(await readText(path.join(repoRoot, "skills", "local", "github-common", "references/pr-publish.md")));
  assert.match(github, /`node <push-script> resolve --github '<host>' '<owner>\/<repo>'` with the resolved repository's `url` host and `nameWithOwner`/, "github: resolve run");
  assert.match(github, /On exit 0, line 1 is `<remote>` and line 2 is the head repository `<owner>\/<repo>`\./, "github: resolve output");
  const azure = flat(await readText(path.join(repoRoot, "skills", "local", "azure-devops-common", "references/pr-publish.md")));
  assert.match(azure, /`node <push-script> resolve --azure '<org>' '<project>' '<repo>'` with the resolved organization, project, and repository/, "azure: resolve run");
  assert.match(azure, /accepted remote URL shapes from the common context/, "azure: URL shapes from the common context");
});

test("pr-publish writes the Azure DevOps names into the push target check only when safe", async () => {
  const skill = await readText(path.join(repoRoot, "skills", "local", "azure-devops-common", "references/pr-publish.md"));
  const context = flat(skill.match(/^### Resolve the target\n[\s\S]*?(?=\n##)/m)?.[0]);

  assert.ok(context, "missing Resolve the target");
  assert.match(context, /with the resolved organization, project, and repository, percent-decoded \(`My Project`, not `My%20Project`\), writing each into the command only when it uses solely ASCII letters, digits, space, `\.`, `_`, and `-` \(otherwise stop and report\)/, "org, project, and repo written only when safe");
});

test("GitHub skills write the host and repository into the push target check only when safe", async () => {
  const gate = "writing the host into the command only when it uses solely ASCII letters, digits, `.`, and `-`, optionally followed by `:` and digits, and `<owner>/<repo>` only when it uses solely ASCII letters, digits, `.`, `_`, `-`, and one `/` (otherwise stop and report)";
  for (const name of ["github-common/references/pr-publish.md", "github-common/references/pr-create.md", "github-pr-codex-review-cycle/SKILL.md"]) {
    const skill = flat(await readText(path.join(repoRoot, "skills", "local", name)));
    const run = skill.indexOf("`node <push-script> resolve --github '<");
    assert.ok(run >= 0, `${name}: missing resolve run`);
    const gated = skill.indexOf(gate, run);
    assert.ok(gated > run && gated - run < 400, `${name}: host and repository written only when safe`);
  }
});

test("publish skills drop the fork-layout lookups", async () => {
  for (const publish of ["github-common", "azure-devops-common"]) {
    const context = flat((await readText(path.join(repoRoot, "skills", "local", publish, "references/pr-publish.md"))).match(/^### Resolve the target\n[\s\S]*?(?=\n##)/m)?.[0]);

    assert.ok(context, `${publish}: missing Resolve the target`);
    assert.doesNotMatch(context, /parent,isFork|fork layout|has a parent|fork of a fork|set-default/, `${publish}: fork-layout check removed`);
    assert.match(context, /with more than one remote and none named, ask\./, `${publish}: several remotes ask instead`);
  }
});

test("PR create and cleanup skills check the branch name in step 1", async () => {
  const local = path.join(repoRoot, "skills", "local");
  const cleanup = await readText(path.join(local, "worktree-cleanup/SKILL.md"));
  assert.match(flat(cleanup), safeBranchRun("the branch", "'<branch>'"));
  assert.doesNotMatch(withoutCheckRuns(cleanup), /["']<(?:feature-)?branch>["']/);
  for (const name of ["pr-create/SKILL.md", "github-common/references/worktree-cleanup.md", "azure-devops-common/references/worktree-cleanup.md"]) {
    const skill = await readText(path.join(local, name));
    const step1 = flat(skill.match(/^1\. [\s\S]*?(?=\n\d\. )/m)?.[0]);
    assert.ok(step1, `${name}: missing step 1`);
    const check = name.startsWith("pr-create") ? safeBranchRun("the branch", "'<branch>'") :
      /Apply the entry's safe branch name check with `<script>` before any command with the branch\. Stop unless it passes\./;
    assert.match(step1, check, `${name}: branch checked in step 1`);
    assert.doesNotMatch(withoutCheckRuns(skill), /["']<(?:feature-)?branch>["']/, `${name}: the charset rule replaces quoting <branch>`);
  }
});

test("the Azure Start guide skips comparing an open PR with an unsafe branch name", async () => {
  const step2 = flat(await readText(path.join(repoRoot, "skills/local/azure-devops-common/references/start.md")));
  const guideClause = scriptClause.replace("../delivery", "../../delivery").replace("skill's", "guide's");
  const check = step2.search(new RegExp(escapeRegExp(
    `For each PR, check its source and target names as \`az repos pr list\` returns them before running any command with them. When either name uses any character other than ASCII letters, digits, \`/\`, \`.\`, \`_\`, and \`-\`, it is not a **safe branch name**: skip that PR's comparison without writing the names into any command, report the PR and its branch as not compared, and continue. Otherwise run \`node <script> -- '<target>' '<source>'\`, ${guideClause}. When it exits 3, or exits non-zero with stderr of one or more \`unsafe branch name: \` lines and nothing else, skip and report that PR the same way and continue. On any other non-zero exit, including when the check cannot run, stop and report it. On exit 0, compare`,
  )));
  assert.ok(check >= 0, "the ASCII gate precedes the check; only a name outside the ASCII set, exit 3, or unsafe-only stderr skips the PR, and other failures stop");
  assert.ok(step2.indexOf("any character other than ASCII letters") < step2.indexOf("`node <script> --"), "ASCII gate precedes writing the names into the check");
  assert.ok(check < step2.indexOf("available as local or remote-tracking refs"), "names checked before the ref availability check");
  assert.ok(check < step2.indexOf("git diff --name-only"), "names checked before git diff");
});

test("PR create and publish skills check base and target names with the same script", async () => {
  for (const [name, subject, arg] of [
    ["pr-create", "the base branch", "base"],
  ]) {
    const skill = await readText(path.join(repoRoot, "skills", "local", name, "SKILL.md"));
    const step1 = flat(skill.match(/^1\. [\s\S]*?(?=\n\d\. )/m)?.[0]);

    assert.ok(step1, `${name}: missing step 1`);
    assert.match(
      step1,
      new RegExp(escapeRegExp(
        `Stop and report ${subject} unless it is a **safe branch name** before running any command with it: run \`node <script> -- '<${arg}>'\` with the script above, and continue only on exit 0. ${quoteRule}`,
      )),
      `${name}: ${arg} checked in step 1`,
    );
  }

  for (const [name, target] of [["pr-publish", "base"]]) {
    const skill = await readText(path.join(repoRoot, "skills", "local", name, "SKILL.md"));
    const context = flat(skill.match(/^### Resolve the target\n[\s\S]*?(?=\n##)/m)?.[0]);

    assert.ok(context, `${name}: missing Resolve the target`);
    assert.match(
      context,
      new RegExp(escapeRegExp(
        `Stop and report the default branch, and a ${target} the user specifies, unless each is a **safe branch name** before running any command with it: run \`node <script> -- '<default branch>'\`, adding \`'<${target}>'\` when the user specifies one, with the script above, and continue only on exit 0. ${quoteRule}`,
      )),
      `${name}: default branch and ${target} checked in Resolve the target`,
    );
  }
});

test("skills state the safe branch name rule only through the shared script", async () => {
  const skillsDir = path.join(repoRoot, "skills", "local");
  const callers = [];
  for (const name of await readdir(skillsDir)) {
    const file = path.join(skillsDir, name, "SKILL.md");
    if (!existsSync(file)) continue;
    const skill = await readText(file);
    assert.doesNotMatch(skill, /\[A-Za-z0-9\/\._-\]/, `${name}: restates the safe branch name charset`);
    if (skill.includes("../delivery-common/scripts/check-branch-name.mjs")) callers.push(name);
  }

  assert.deepEqual(callers.sort(), [
    "github-pr-codex-review-cycle",
    "pr-create",
    "pr-publish",
    "task-delivery",
    "task-start",
    "worktree-cleanup",
  ]);
  assert.equal(existsSync(path.join(skillsDir, "delivery-common", "scripts", "check-branch-name.mjs")), true);
});
