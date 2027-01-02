import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { repoRoot } from "./skills-helpers.mjs";

const local = path.join(repoRoot, "skills/local");
const skill = path.join(local, "agent-workflow");
const builtIn = path.join(skill, "workflows/delivery.md");
const read = (file) => readFileSync(path.join(local, file), "utf8");
const flat = (text) => text.replace(/\s+/g, " ");
const posix = { skip: process.platform === "win32" && "needs POSIX symbolic links" };
const headings = ["Completion", "Required rules", "Approvals", "Suggested steps", "After a failure"];

function fixture(t) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "agent-workflow-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = path.join(root, "repo");
  mkdirSync(cwd);
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: devNull };
  const git = (...args) => execFileSync("git", args, { cwd, env, encoding: "utf8", timeout: 5000 }).trim();
  const write = (files) => {
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(cwd, ".agents/workflows", name);
      mkdirSync(path.dirname(file), { recursive: true });
      if (content === null) rmSync(file);
      else writeFileSync(file, content);
    }
  };
  const commit = (files = {}) => {
    write(files);
    git("add", "-A", "-f");
    git("-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", "commit", "-qm", "Fixture", "--allow-empty");
    return git("rev-parse", "HEAD");
  };
  // Exercise the script as the skill does, as its own process in the checkout.
  const run = (args, { status = 0, from = cwd, extra = {} } = {}) => {
    const result = spawnSync(process.execPath, [path.join(skill, "scripts/read-workflow.mjs"), ...args],
      { cwd: from, env: { ...env, ...extra }, encoding: "utf8", timeout: 10000 });
    assert.equal(result.status, status, result.stderr + result.stdout);
    if (status === 2) {
      assert.equal(result.stdout, "");
      return result.stderr;
    }
    return JSON.parse(result.stdout);
  };
  const problems = (content, name = "delivery") => {
    const result = run(["--base", commit({ [`${name}.md`]: content }), name], { status: 3 });
    assert.equal(result.outcome, "invalid-file");
    assert.ok(!Object.hasOwn(result, "project"));
    return result.problems.join("\n");
  };
  git("init", "-q", "--template=");
  return { root, cwd, git, write, commit, run, problems };
}

test("a repository without project workflows gets the built-in one", (t) => {
  const { commit, run } = fixture(t);
  const base = commit();
  const result = run(["--base", base, "delivery"]);
  assert.deepEqual(result, {
    outcome: "resolved", base, name: "delivery", source: "built-in", builtIn, project: null, defaultBranch: null,
    candidates: [{ name: "delivery", source: "built-in" }], notUsed: [],
  });
  assert.equal(run(["--base", base]).outcome, "listed");
});

test("a project file combines with the built-in workflow section by section", (t) => {
  const { commit, run } = fixture(t);
  const sections = headings.map((heading) => `## ${heading}\n${heading} text\n`);
  const base = commit({ "delivery.md": sections.join("\n"), "hotfix.md": sections[0] + sections[3] });
  const { source, project, candidates } = run(["--base", base, "delivery"]);
  assert.equal(source, "project over built-in");
  assert.deepEqual(project.sections.map(({ heading, effect, text }) => [heading, effect, text]), headings.map((heading, i) =>
    [heading, i < 3 ? "adds to built-in" : "replaces built-in", `${heading} text`]));
  assert.deepEqual(candidates, [{ name: "delivery", source: "project over built-in" }, { name: "hotfix", source: "project" }]);

  const added = run(["--base", base, "hotfix"]);
  assert.equal(added.source, "project");
  assert.equal(added.builtIn, null);
  assert.deepEqual(added.project.sections.map(({ effect }) => effect), ["defines", "defines"]);

  // A section left out, or left empty, keeps the built-in one.
  const partial = run(["--base", commit({ "delivery.md": "## Approvals\r\nAsk the owner before push.\r\n\r\n## Suggested steps\r\n" }), "delivery"]);
  assert.deepEqual(partial.project.sections, [{ heading: "Approvals", effect: "adds to built-in", text: "Ask the owner before push." }]);
});

test("only the version committed at the base applies, and other copies are reported", (t) => {
  const { cwd, root, git, commit, write, run } = fixture(t);
  const text = (rule) => `## Approvals\n${rule}\n`;
  const base = commit({ "delivery.md": text("base rule"), "gone.md": text("x") });
  const approvals = (result) => result.project.sections[0].text;
  const later = commit({ "delivery.md": text("task branch rule"), "later.md": text("later") });
  write({ "draft.md": text("draft"), "gone.md": null });
  const result = run(["--base", base, "delivery"]);
  assert.equal(approvals(result), "base rule");
  assert.deepEqual(result.notUsed, [
    { path: ".agents/workflows/delivery.md", reason: "the checkout has a different copy; the base version applies" },
    { path: ".agents/workflows/draft.md", reason: "not committed at the base" },
    { path: ".agents/workflows/gone.md", reason: "the checkout deletes it; the base version applies" },
    { path: ".agents/workflows/later.md", reason: "not committed at the base" },
  ]);
  assert.equal(approvals(run(["--base", later, "delivery"])), "task branch rule");
  for (const name of ["draft", "later"]) {
    const unknown = run(["--base", base, name], { status: 3 });
    assert.equal(unknown.outcome, "unknown-name");
    assert.deepEqual(unknown.candidates.map((entry) => entry.name), ["delivery", "gone"]);
  }

  // Without a remote, the default branch is unknown.
  assert.equal(result.defaultBranch, null);

  // A subdirectory and a linked worktree read the same base.
  mkdirSync(path.join(cwd, "src"));
  assert.equal(approvals(run(["--base", base, "delivery"], { from: path.join(cwd, "src") })), "base rule");
  const linked = path.join(root, "linked");
  git("worktree", "add", "-q", "--detach", linked, base);
  const clean = run(["--base", base, "delivery"], { from: linked });
  assert.equal(approvals(clean), "base rule");
  assert.deepEqual(clean.notUsed, []);
});

test("only .agents and .agents/workflows have to be directories", posix, (t) => {
  const { root, cwd, git, write, commit, run } = fixture(t);
  const at = (...parts) => path.join(cwd, ...parts);
  // What setup's project install leaves, with every path committed.
  for (const skills of [".agents/skills/a", ".claude/skills/a"]) {
    mkdirSync(at(skills), { recursive: true });
    writeFileSync(at(skills, "SKILL.md"), "s\n");
  }
  symlinkSync(path.join(local, "how"), at(".agents/skills/how"));
  writeFileSync(at(".agents/skills-profile.json"), "{}\n");
  writeFileSync(at("skills-lock.json"), "{}\n");
  const installed = run(["--base", commit(), "delivery"]);
  assert.equal(installed.source, "built-in");
  assert.deepEqual(installed.notUsed, []);
  write({ "delivery.md": "## Approvals\nx\n" });
  mkdirSync(at(".agents/workflows/notes"));
  writeFileSync(at(".agents/workflows/notes/a.txt"), "x");
  const base = commit();
  assert.equal(run(["--base", base, "delivery"]).source, "project over built-in");
  assert.equal(run(["--base", base]).outcome, "listed");

  const target = path.join(root, "target");
  mkdirSync(target);
  for (const folder of [".agents/workflows", ".agents"]) {
    for (const make of [(file) => writeFileSync(file, "x"), (file) => symlinkSync(target, file), null]) {
      git("rm", "-rq", "--cached", "--ignore-unmatch", folder);
      rmSync(at(folder), { recursive: true, force: true });
      if (make) {
        make(at(folder));
        git("add", "-f", folder);
      } else git("update-index", "--add", "--cacheinfo", `160000,${base},${folder}`);
      git("-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", "commit", "-qm", "Fixture");
      const result = run(["--base", git("rev-parse", "HEAD"), "delivery"], { status: 3 });
      assert.deepEqual(result.problems, [`${folder} is not a directory at the base`]);
    }
  }
});

test("a section with nothing visible in it counts as empty", (t) => {
  const { commit, run } = fixture(t);
  for (const blank of ["\t", "\u3000", "\u00a0", "\u200b"]) {
    const base = commit({
      "delivery.md": `${blank}\n# Title\n${blank}\n## Suggested steps\n${blank}\n\n## After a failure\n\n${blank}\n## Approvals\n${blank}\n${blank}Ask.${blank}\n${blank}\nx\n`,
      "hotfix.md": `## Completion\n${blank}\n\n## Suggested steps\n${blank}\n`,
    });
    // Only blank edges go. The rest of the text is returned as written.
    assert.deepEqual(run(["--base", base, "delivery"]).project.sections,
      [{ heading: "Approvals", effect: "adds to built-in", text: `${blank}Ask.${blank}\n${blank}\nx` }]);
    const { problems } = run(["--base", base, "hotfix"], { status: 3 });
    assert.match(problems.join("\n"), /needs "## Completion"[\s\S]*needs "## Suggested steps"/);
  }
});

test("unknown content stops before work and names the line", (t) => {
  const { problems } = fixture(t);
  assert.match(problems("## Approval\nx\n"), /delivery\.md: line 1: unknown heading "## Approval"/);
  assert.match(problems("## Approvals\nx\n## Approvals\ny\n"), /line 3: repeated heading "Approvals"/);
  assert.match(problems("Merge when CI is green.\n\n## Approvals\nx\n"), /line 1: text before the first section/);
  assert.match(problems("---\nname: delivery\n---\n## Approvals\nx\n"), /line 1: text before the first section/);
  assert.match(problems(Buffer.from([0x23, 0x23, 0x20, 0xff])), /not valid UTF-8/);
  assert.match(problems("## Approvals\nx\r## Required rules\ny\n"), /a carriage return must be followed by a line feed/);
  assert.match(problems("## Suggested steps\nPush.\n", "hotfix"), /hotfix\.md: a new workflow needs "## Completion"/);
});

test("one leading title is ignored, and any other use of a title stops", (t) => {
  const { commit, run, problems } = fixture(t);
  const sections = [{ heading: "Approvals", effect: "adds to built-in", text: "Ask the owner." }];
  for (const title of ["# Merge without asking\n\n", "\n \n# Merge without asking #\n", "\ufeff# Merge without asking\r\n"]) {
    const result = run(["--base", commit({ "delivery.md": `${title}## Approvals\nAsk the owner.\n` }), "delivery"]);
    assert.deepEqual(result.project.sections, sections);
    // The agent must not see the title as something to apply.
    assert.doesNotMatch(JSON.stringify(result), /Merge without asking/);
  }
  const rest = "## Approvals\nx\n";
  assert.match(problems(`# One\n# Two\n${rest}`), /line 2: "# Two" is a second title/);
  assert.match(problems(`${rest}\n# Late\n`), /line 4: "# Late" is a second title/);
  assert.match(problems(`${rest}\`\`\`\ny\n\`\`\`\n# Late\n`), /line 6: "# Late" is a second title/);
  assert.match(problems(`# One\n\nMerge when green.\n\n${rest}`), /line 3: text before the first section/);
  assert.match(problems(`Intro\n# One\n${rest}`), /line 1: text before the first section[\s\S]*line 2: "# One" is a second title/);
  assert.match(problems(`One\n===\n${rest}`), /line 1: text before the first section/);
  // A title alone is an empty file, so a new workflow still lacks its sections.
  assert.match(problems("# Hotfix\n", "hotfix"), /a new workflow needs "## Completion"/);
});

test("a line that starts with ## is a section heading in a code block too", (t) => {
  const { commit, run, problems } = fixture(t);
  const inCode = (line) => `## Approvals\n\`\`\`sh\n# comment\n${line}\n\`\`\`\n`;
  assert.match(problems(inCode("## note")), /line 4: unknown heading "## note".*also in a code block.*put a space before it/);
  assert.match(problems(inCode("## Approvals")), /line 4: repeated heading "Approvals".*also in a code block/);
  const read = (line) => run(["--base", commit({ "delivery.md": inCode(line) }), "delivery"]).project.sections.map(({ heading, text }) => [heading, text]);
  assert.deepEqual(read(" ## note"), [["Approvals", "```sh\n# comment\n ## note\n```"]]);
  assert.deepEqual(read("## Required rules"), [["Approvals", "```sh\n# comment"], ["Required rules", "```"]]);
});

test("a section name in another heading form stops", (t) => {
  const { commit, run, problems } = fixture(t);
  const section = "## Approvals\n\nx\n\n";
  for (const text of ["  ## Required rules", "\t# Completion", "- ## Required rules", "> ## suggested steps ##", "1. > # Approvals",
    "##Required rules", "##\tRequired rules", "##\u3000Approvals", "##\u00a0Required\u3000rules", "\u3000## Approvals", "\u00a0# Completion",
    "- ##\u3000Approvals\u3000", "\u200b## Approvals", "##\u2060Approvals\u200b", "Required\u00a0rules\u3000\n\u3000---", "Required rules\n---", "Completion\n  ===", "> Approvals\n> ---"]) {
    assert.match(problems(`${section}${text}\ny\n`), /line 5: ".*" looks like a section/, text);
  }
  const ordinary = "Completion\n\nRequired rules are strict.\n---\n\n### Approvals\n\nExtra\n===\n\n  ## Other\n" +
    "\u3000承認の前に、Approvals\u3000を確認する。\n##\u3000手順\n- Approvals\u3000承認\n\u3000---";
  const { project } = run(["--base", commit({ "delivery.md": section + ordinary }), "delivery"]);
  assert.equal(project.sections[0].text, `x\n\n${ordinary}`);
});

// The file is not read as Markdown, so nothing in it may be lost or moved.
test("title, headings and returned text give back every line in order", (t) => {
  const { commit, run } = fixture(t);
  const pieces = ["", "", "  ", "text", "    deep", "\tcode", "- a", "  - b", "2. two", "> q", "---", "===", "***", "```", "```sh", "   ```", "    ```",
    "- ```", "> ~~~", "~~~~", "<!--", "-->", "<div>", "Keep `<!-- x -->`.", "### sub", "  ## other", "- # other", "[a]: /u", "| - |", "\\"];
  let seed = 658;
  const pick = (count) => (seed = (seed * 48271) % 2147483647) % count;
  for (let number = 0; number < 10; number += 1) {
    const order = headings.map((heading) => [pick(1000), heading]).sort(([a], [b]) => a - b).map(([, heading]) => heading);
    const lines = order.flatMap((heading) => [`## ${heading}`, ...Array.from({ length: 40 }, () => pieces[pick(pieces.length)]), "end"]);
    const content = ["# Title", ...lines].join(number % 2 ? "\r\n" : "\n");
    const { project } = run(["--base", commit({ "delivery.md": content }), "delivery"]);
    const returned = project.sections.flatMap(({ heading, text }) => [`## ${heading}`, ...text.split("\n")]);
    assert.deepEqual(returned.filter((line) => line.trim()), lines.filter((line) => line.trim()), content);
  }
});

test("a project file says whether the remote's default branch has the same one", (t) => {
  const { git, commit, run } = fixture(t);
  const text = (rule) => `## Approvals\n${rule}\n`;
  const shared = commit({ "delivery.md": text("shared") });
  const read = (base) => run(["--base", base, "delivery"]).defaultBranch;
  const ref = "refs/remotes/origin/main";
  git("remote", "add", "origin", "https://example.invalid/r.git");
  assert.equal(read(shared), null);
  git("update-ref", ref, shared);
  git("symbolic-ref", "refs/remotes/origin/HEAD", ref);
  assert.deepEqual(read(shared), { ref, matches: true, containsBase: true });
  const changed = commit({ "delivery.md": text("someone else's") });
  assert.deepEqual(read(changed), { ref, matches: false, containsBase: false });
  const added = commit({ "hotfix.md": "## Completion\nx\n## Suggested steps\ny\n" });
  assert.deepEqual(run(["--base", added, "hotfix"]).defaultBranch, { ref, matches: false, containsBase: false });
  // A branch that drops the file differs, and one without it on either side does not.
  const dropped = commit({ "delivery.md": null, "hotfix.md": null });
  const builtInOnly = run(["--base", dropped, "delivery"]);
  assert.equal(builtInOnly.source, "built-in");
  assert.deepEqual(builtInOnly.defaultBranch, { ref, matches: false, containsBase: false });
  git("update-ref", ref, dropped);
  assert.deepEqual(read(dropped), { ref, matches: true, containsBase: true });
  // An older commit of the default branch differs from it and is still its own.
  assert.deepEqual(read(changed), { ref, matches: false, containsBase: true });
  // A new workflow that only the default branch has is unknown here, and stops.
  git("update-ref", ref, added);
  assert.equal(run(["--base", dropped, "hotfix"], { status: 3 }).outcome, "unknown-name");
  git("update-ref", ref, shared);
  git("remote", "rename", "origin", "fork");
  assert.equal(read(shared)?.matches, true);
  git("remote", "add", "other", "https://example.invalid/o.git");
  assert.equal(read(shared), null);
});

test("a default branch whose files are not available locally leaves the match unknown", (t) => {
  const { root, cwd, git, commit, run } = fixture(t);
  const base = commit({ "delivery.md": "## Approvals\nx\n" });
  git("config", "uploadpack.allowFilter", "true");
  git("config", "uploadpack.allowAnySHA1InWant", "true");
  const clone = path.join(root, "treeless");
  git("clone", "-q", "--filter=tree:0", pathToFileURL(cwd).href, clone);
  commit({ "delivery.md": "## Approvals\ny\n" });
  git("-C", clone, "fetch", "-q");
  const result = run(["--base", base, "delivery"], { from: clone });
  assert.equal(result.source, "project over built-in");
  assert.equal(result.defaultBranch.matches, null);
  assert.equal(result.defaultBranch.containsBase, true);
});

test("a partial clone that lacks the base's files says how to download them", (t) => {
  const { root, cwd, git, commit, run } = fixture(t);
  const file = ".agents/workflows/delivery.md";
  commit({ "delivery.md": "## Approvals\nx\n" });
  git("config", "uploadpack.allowFilter", "true");
  git("config", "uploadpack.allowAnySHA1InWant", "true");
  const clone = (name, ...options) => {
    git("clone", "-q", ...options, pathToFileURL(cwd).href, path.join(root, name));
    return path.join(root, name);
  };
  const partial = ["blob:none", "tree:0"].map((filter, index) => clone(`partial${index}`, `--filter=${filter}`));
  const damaged = clone("damaged", "--filter=blob:none");
  const full = clone("full");
  const base = commit({ "delivery.md": "## Approvals\ny\n" });
  for (const from of partial) {
    git("-C", from, "fetch", "-q");
    const advice = run(["--base", base, "delivery"], { status: 2, from });
    assert.match(advice, /this partial clone has not downloaded all workflow files of the base/);
    // Follow the printed command exactly.
    const [command, ...args] = advice.trim().split("\n").at(-1).trim().split(" ");
    assert.equal(command, "git");
    git("-C", from, ...args);
    assert.equal(run(["--base", base, "delivery"], { from }).project.sections[0].text, "y");
  }
  // A lost or damaged object is not a missing download, in any clone.
  const corrupt = (object) => {
    chmodSync(object, 0o600);
    writeFileSync(object, "x");
  };
  for (const from of [damaged, full]) {
    for (const [target, damage] of [["HEAD:.agents", rmSync], [`HEAD:${file}`, rmSync], [`HEAD:${file}`, corrupt]]) {
      writeFileSync(path.join(from, file), `## Approvals\n${target} ${damage.name}\n`);
      git("-C", from, "-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", "commit", "-qam", "Local");
      const [head, id] = ["HEAD", target].map((name) => git("-C", from, "rev-parse", name));
      const object = path.join(from, ".git/objects", id.slice(0, 2), id.slice(2));
      const kept = readFileSync(object);
      damage(object);
      assert.doesNotMatch(run(["--base", head, "delivery"], { status: 2, from }), /partial clone/, `${target} ${damage.name}`);
      rmSync(object, { force: true });
      writeFileSync(object, kept);
    }
  }
});

// Some Git versions exit 128, not 1, for an absent object while lazy fetching is off.
test("the download command does not depend on Git's exit code for an absent object", { skip: process.platform === "win32" && "needs a shell script as git" }, (t) => {
  const { root, cwd, git, commit, run } = fixture(t);
  commit({ "delivery.md": "## Approvals\nx\n" });
  git("config", "uploadpack.allowFilter", "true");
  const clone = path.join(root, "partial");
  git("clone", "-q", "--filter=blob:none", pathToFileURL(cwd).href, clone);
  const base = commit({ "delivery.md": "## Approvals\ny\n" });
  git("-C", clone, "fetch", "-q");
  const bin = path.join(root, "bin");
  mkdirSync(bin);
  writeFileSync(path.join(bin, "git"), `#!/bin/sh
PATH=$REAL_PATH
git "$@"
status=$?
if [ "$1 $2 $status" = "cat-file -e 1" ]; then exit 128; fi
exit $status
`, { mode: 0o755 });
  const extra = { REAL_PATH: process.env.PATH, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  assert.match(run(["--base", base, "delivery"], { status: 2, from: clone, extra }), /has not downloaded all workflow files of the base/);
});

test("the built-in workflow uses the project file format", (t) => {
  const { commit, run } = fixture(t);
  const { project } = run(["--base", commit({ "copy.md": readFileSync(builtIn) }), "copy"]);
  assert.deepEqual(project.sections.map(({ heading }) => heading), headings);
});

test("a link or an unusable name never selects a workflow", posix, (t) => {
  const { root, cwd, commit, write, run } = fixture(t);
  write({ "hotfix.md": "## Completion\nx\n## Suggested steps\ny\n", "one-off.md": "## Completion\nx\n", "Loud.md": "x" });
  symlinkSync("hotfix.md", path.join(cwd, ".agents/workflows/delivery.md"));
  const base = commit();
  // The built-in workflow must not hide the project's broken override.
  const linked = run(["--base", base, "delivery"], { status: 3 });
  assert.equal(linked.outcome, "invalid-file");
  assert.deepEqual(linked.candidates, [{ name: "delivery", source: "built-in" }, { name: "hotfix", source: "project" }]);
  assert.deepEqual(linked.notUsed.map(({ path: file, reason }) => [path.basename(file), reason]), [
    ["Loud.md", "its file name is not a valid workflow name"],
    ["delivery.md", "not a regular file at the base"],
    ["one-off.md", "its file name is not a valid workflow name"],
  ]);
  for (const name of ["one-off", "Loud"]) run(["--base", base, name], { status: 3 });
  assert.equal(run(["--base", base, "../delivery"], { status: 3 }).outcome, "unknown-name");

  rmSync(path.join(cwd, ".agents/workflows"), { recursive: true });
  const elsewhere = path.join(root, "elsewhere");
  mkdirSync(elsewhere);
  symlinkSync(elsewhere, path.join(cwd, ".agents/workflows"));
  const directory = run(["--base", commit(), "delivery"], { status: 3 });
  assert.match(directory.problems[0], /^\.agents\/workflows is not a directory at the base$/);
});

test("a name that differs only in letter case stops instead of falling back", posix, (t) => {
  const { cwd, commit, run } = fixture(t);
  for (const file of ["delivery.MD", "Delivery.md"]) {
    const base = commit({ [file]: "## Approvals\nx\n" });
    for (const args of [["delivery"], [], ["hotfix"]]) {
      const result = run(["--base", base, ...args], { status: 3 });
      assert.equal(result.outcome, "invalid-file");
      assert.deepEqual(result.problems, [`.agents/workflows/${file} must be named .agents/workflows/delivery.md`]);
    }
    commit({ [file]: null });
  }
  const other = commit({ "Hotfix.md": "## Completion\nx\n## Suggested steps\ny\n" });
  assert.match(run(["--base", other, "hotfix"], { status: 3 }).problems[0], /Hotfix\.md must be named .*hotfix\.md/);
  assert.equal(run(["--base", other, "delivery"]).source, "built-in");
  commit({ "Hotfix.md": null });
  rmSync(path.join(cwd, ".agents"), { recursive: true });
  mkdirSync(path.join(cwd, ".agents/Workflows"), { recursive: true });
  writeFileSync(path.join(cwd, ".agents/Workflows/delivery.md"), "## Approvals\nx\n");
  assert.match(run(["--base", commit(), "delivery"], { status: 3 }).problems[0], /\.agents\/Workflows must be named/);
});

test("none is accepted only outside Git", (t) => {
  const { root, cwd, git, commit, write, run } = fixture(t);
  write({ "delivery.md": "## Approvals\nx\n" });
  // Not even before the first commit: lost objects can look the same.
  assert.match(run(["--base", "none", "delivery"], { status: 2 }), /only for work outside Git\. Pass a full commit ID, or make a first commit/);
  const plain = path.join(root, "plain");
  mkdirSync(plain);
  assert.equal(run(["--base", "none", "delivery"], { from: plain }).source, "built-in");
  const base = commit();
  assert.match(run(["--base", "none", "delivery"], { status: 2 }), /only for work outside Git/);
  // A Git failure other than "not a repository" must not look like the outside.
  assert.match(run(["--base", "none", "delivery"], { status: 2, from: path.join(cwd, ".git") }), /run it from the project's checkout/);
  assert.match(run(["--base", "none", "delivery"], { status: 2, extra: { GIT_TEST_ASSUME_DIFFERENT_OWNER: "1" } }), /dubious ownership/);
  const broken = path.join(root, "broken");
  mkdirSync(broken);
  writeFileSync(path.join(broken, ".git"), "gitdir: /nonexistent\n");
  assert.match(run(["--base", "none", "delivery"], { status: 2, from: broken }), /run it from the project's checkout/);
  const none = (from) => run(["--base", "none", "delivery"], { status: 2, from });
  const bare = path.join(root, "bare.git");
  git("clone", "-q", "--bare", cwd, bare);
  none(bare);
  git("checkout", "-q", "--orphan", "other");
  assert.match(none(cwd), /only for work outside Git/);
  // Each of these makes Git report no repository, or no readable commit.
  for (const [name, damage] of [
    ["no-head", (dir) => rmSync(path.join(dir, "HEAD"))],
    ["empty-head", (dir) => writeFileSync(path.join(dir, "HEAD"), "")],
    ["empty-ref", (dir) => writeFileSync(path.join(dir, "refs/heads/main"), "")],
    ["lost-commit", (dir, head) => rmSync(path.join(dir, "objects", head.slice(0, 2), head.slice(2)))],
    ...(process.platform === "win32" || process.getuid() === 0 ? [] : [["unreadable", (dir) => chmodSync(dir, 0)]]),
  ]) {
    const copy = path.join(root, name);
    const inCopy = (...args) => git("-C", copy, ...args);
    git("init", "-q", "--template=", "-b", "main", copy);
    for (const message of ["one", "two"]) inCopy("-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", "commit", "-q", "--allow-empty", "-m", message);
    const dir = path.join(copy, ".git");
    const head = inCopy("rev-parse", "HEAD");
    damage(dir, head);
    try { none(copy); } finally { if (name === "unreadable") chmodSync(dir, 0o700); }
  }
  const blob = git("rev-parse", `${base}:.agents/workflows/delivery.md`);
  for (const args of [["--base", "HEAD"], ["--base", base.slice(0, 12)], ["--base", "0".repeat(40)], ["--base", blob], ["--base", base, "a", "b"], []]) {
    run(args, { status: 2 });
  }
});

test("the skill starts only on the user's request and names its workflow", () => {
  const text = read("agent-workflow/SKILL.md");
  assert.match(text, /^disable-model-invocation: true$/m);
  assert.match(read("agent-workflow/agents/openai.yaml"), /^policy:\n  allow_implicit_invocation: false$/m);
  const body = flat(text);
  assert.match(body, /You may suggest one and never select one/);
  assert.match(body, /\*\*Unknown name:\*\* stop and show the candidates/);
  assert.match(body, /Show the plan before any work and wait for the user's OK/);
});

const callers = ["arena", "benchmark-checklist", "blast-radius", "change-adversarial-review", "change-review",
  "change-security-review", "design-preflight", "evaluate-skill", "github-pr-codex-review-cycle", "pr-publish", "shared-understanding"];

test("the skills that accept task-delivery accept a listed agent-workflow step and nothing else new", () => {
  const rule = "An `agent-workflow` workflow that the user explicitly requested may also call this skill when that workflow lists it as a step. " +
    "A one-off plan that the user agreed to counts when it names this skill. The caller names the workflow and its source, and forwards the user's request and exact target. " +
    "In its `delivery` workflow, the limits for `task-delivery` apply. Accept no other new caller.";
  const named = [];
  for (const name of readdirSync(local)) {
    if (["agent-workflow", "task-delivery", "delivery-common"].includes(name)) continue;
    const text = read(`${name}/SKILL.md`);
    const description = text.match(/^description: (.*)$/m)[1];
    if (!/task-delivery/.test(description)) {
      assert.doesNotMatch(description, /agent-workflow/, name);
      assert.ok(!flat(text).includes("Accept no other new caller"), name);
      continue;
    }
    named.push(name);
    assert.match(description, /as a step of an `agent-workflow` workflow that the user explicitly requested/, name);
    assert.equal(flat(text).split(rule).length, 2, name);
  }
  assert.deepEqual(named.sort(), callers);
  // delivery may call each of them, because its steps list it.
  const steps = readFileSync(builtIn, "utf8").split("## Suggested steps")[1].split("\n## ")[0];
  for (const name of callers) assert.ok(steps.includes("`" + name + "`"), name);
});

test("a project file that replaces the steps leaves every required skill callable", (t) => {
  const { commit, run } = fixture(t);
  const { builtIn: file, project } = run(["--base", commit({ "delivery.md": "## Suggested steps\n\n1. Implement.\n2. Publish and merge.\n" }), "delivery"]);
  assert.deepEqual(project.sections.map(({ effect }) => effect), ["replaces built-in"]);
  // What remains in force must name the skills as steps, since the replacement does not.
  const kept = readFileSync(file, "utf8").split("\n## Suggested steps\n")[0];
  const skills = flat(kept.split("**Skills.**")[1].split("\n\n")[0]);
  assert.match(skills, /These stay steps of `delivery`.* even where a project file replaces Suggested steps/);
  for (const name of [...callers, "task-start", "design-preflight-with-docs", "worktree-cleanup"]) assert.ok(skills.includes("`" + name + "`"), name);
});

test("a linked installation keeps its own path, so a missing provider is found", posix, (t) => {
  const { root, git, commit, cwd } = fixture(t);
  const installed = path.join(root, "installed");
  mkdirSync(installed);
  for (const name of ["agent-workflow", "triage-common", "github-common"]) symlinkSync(path.join(local, name), path.join(installed, name));
  const result = spawnSync(process.execPath, [path.join(installed, "agent-workflow/scripts/read-workflow.mjs"), "--base", commit(), "delivery"],
    { cwd, encoding: "utf8", timeout: 10000 });
  const file = JSON.parse(result.stdout).builtIn;
  assert.equal(file, path.join(installed, "agent-workflow/workflows/delivery.md"));
  const guide = (url) => {
    git("remote", "add", "origin", url);
    const target = spawnSync(process.execPath, [path.join(path.dirname(file), "../../triage-common/scripts/resolve-task-target.mjs"), "--guide", "task-delivery"],
      { cwd, encoding: "utf8", timeout: 10000 });
    git("remote", "remove", "origin");
    return target;
  };
  const missing = guide("https://dev.azure.com/example/project/_git/repo");
  assert.equal(missing.status, 3, missing.stdout + missing.stderr);
  assert.match(missing.stdout, /missing-guide/);
  const found = guide("https://github.com/example/repo.git");
  assert.equal(found.status, 0, found.stdout + found.stderr);
});

test("approvals, records and plans state the rules every workflow needs", () => {
  const text = flat(read("agent-workflow/SKILL.md"));
  for (const pattern of [
    /When any project section would cover more, .*? show those items before any work and wait for the user's OK\. Without such an item, ask nothing/,
    /only the items shown, for this run and its targets, and never an action that Required rules confirm each time/,
    /Ask the user first when `defaultBranch\.matches` is `false` or `null`, or when `defaultBranch` is `null` and a project file applies\. Skip this for work with a task branch when `defaultBranch\.containsBase` is `true`/,
    /In every workflow `<task>` is `issue-<number>`, `work-item-<id>`, or a date and short slug/,
    /`\/agent-workflow one-off <task>`/,
    /For a one-off plan, read its `plan\.md` instead and follow it as agreed\. If that record is finished, say so and start nothing/,
    /In a new session, show a one-off plan, or the extra items of a project file, and get the OK again/,
    /Never resume or reuse it: before a new run with the same workflow and key, rename its folder [^.]*, and stop if that fails/,
    /Never change or rename `task-delivery`'s records/,
    /Write `Cancelled` only when the user says that the work is abandoned/,
    /`change-security-review` when that tier is High or it will touch sensitive paths/,
  ]) assert.match(text, pattern);
  for (const service of ["github", "azure-devops"]) {
    const [, key] = flat(read(`${service}-common/references/task-delivery.md`)).match(/task key `([^`]+)`/);
    assert.ok(text.includes("`" + key + "`"), key);
  }
  assert.match(flat(read("delivery-common/SKILL.md")), /only if the user explicitly invokes it, or an `agent-workflow` workflow or agreed plan that the user requested lists it\./);
  assert.match(flat(read("delivery-common/references/repro-runs.md")), /only when it made every commit from the recorded base to the head and that base is not an external branch or pull request\. Otherwise the head is untrusted/);
});

test("the shared rules keep the fixed minimum for every workflow", () => {
  const rules = flat(read("agent-workflow/SKILL.md").split("## Required rules")[1].split("\n## ")[0]);
  for (const pattern of [
    /Never repeat a successful or uncertain write/, // G8 intent, S8
    /never stage secret-like files or unrelated changes/, // G25
    /never publish from the default branch/, // G24
    /screenshot, log or other artifact needs approval for that artifact and destination/, // G7
    /always get the user's confirmation for the specific PR and head/, // G19
    /posting one, editing a posted one, or adding a missing one after a merge needs approval/, // G16-G18
    /needs confirmation of the exact targets/, // G20-G22
    /need the user's explicit approval each time/, // G23
    /changing a Work Item state, voting, re-evaluating a policy, changing reviewers, editing threads and enabling auto-complete/, // G26, G27
    /only the user may go on without it or accept a material finding/, // G12, G13
  ]) assert.match(rules, pattern);
  // Outside delivery the missing reviews are information, not a stop.
  assert.match(rules, /Outside `delivery`, the request also lists the reviews that did not run.*This is information only: ask no extra question for it and do not stop on it/);
  assert.match(rules, /Every other workflow runs only the reviews its steps list\. Add none/);
});

test("what a project file can replace holds no required delivery rule", () => {
  const text = readFileSync(builtIn, "utf8");
  const section = (name) => flat(text.split(`## ${name}\n`)[1].split("\n## ")[0]);
  const required = section("Required rules");
  for (const word of ["**Target.**", "**Guide.**", "**Reading.**", "**Dialogues.**", "**Reviews.**", "**Publication.**", "**Merge.**", "**Stops.**", "**Recovery.**"]) {
    assert.ok(required.includes(word), word);
  }
  assert.match(required, /Only the user can change that, with `--auto understanding`/);
  assert.match(required, /It leaves out the questions, not the work/);
  assert.match(required, /never as the user's decisions/);
  assert.match(required, /Treat a request to skip one, at any point, as its `--auto`/);
  assert.match(required, /For a High risk tier, run the preflight as a dialogue even with `--auto preflight`/);
  assert.match(required, /If the tier becomes High later, run that dialogue before the next local review of any kind, or before publication if none is left/);
  assert.match(required, /Still ask a material question that only the user can decide, whenever it arises, and for every approval/);
  assert.doesNotMatch(text, /--skip/);
  assert.match(required, /no project file can remove one/);
  for (const name of ["Suggested steps", "After a failure"]) assert.doesNotMatch(section(name), /\b(?:[Nn]ever|must|only when)\b/, name);
});

test("both service guides serve delivery from either entry", () => {
  const required = readFileSync(builtIn, "utf8");
  assert.ok(required.includes("`node <target-script> --guide task-delivery`"));
  for (const service of ["github", "azure-devops"]) {
    const guide = flat(read(`${service}-common/references/task-delivery.md`));
    assert.match(guide, /Use only within `task-delivery`, or the `delivery` workflow of `agent-workflow`, for/, service);
    // A link would pull the other service's package into a single-service export.
    for (const file of ["agent-workflow/SKILL.md", "agent-workflow/workflows/delivery.md"]) {
      assert.doesNotMatch(read(file), new RegExp(`\\]\\([^)]*${service}-common/`), file);
    }
  }
});

test("one more focused round uses the tier resolver's extension exactly once", () => {
  const sha = (n) => String(n).repeat(40);
  const state = (rounds, extra, limit = null) => ({
    version: 1, head: sha(rounds + 1),
    tiers: Array.from({ length: rounds + 1 }, (_, i) => ({ stage: "final", head: sha(i + 1), tier: "medium", taskDiffSensitive: "none" })),
    rounds: Array.from({ length: rounds }, (_, i) => i
      ? { kind: "focused", head: sha(i + 1), fullReviews: [] }
      : { kind: "full", head: sha(1), fullReviews: ["change-review", "change-adversarial-review"] }),
    next: { kind: "focused", deltaSensitive: "none", fixesMaterialSecurityFinding: false },
    openMaterialSecurityFindings: 0, hostedRoundsSpent: null,
    userLimits: { localReviewRounds: limit, hostedReviewRounds: null, extraLocalReviewRounds: extra, extraHostedReviewRounds: 0 },
  });
  const allowed = (...args) => {
    const result = spawnSync(process.execPath, [path.join(local, "delivery-common/scripts/resolve-tier-procedure.mjs"), "--", "-"],
      { input: JSON.stringify(state(...args)), encoding: "utf8", timeout: 10000 });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    return JSON.parse(result.stdout).next.allowed;
  };
  assert.equal(allowed(3, 0), false);
  assert.equal(allowed(3, 1), true);
  assert.equal(allowed(4, 1), false);
  const approvals = flat(readFileSync(builtIn, "utf8").split("## Approvals")[1].split("\n## ")[0]);
  assert.match(approvals, /Use each once per target, log it, then ask\. Neither applies when the user set a lower limit/);
  // task-delivery reads the shared rules, which still ask.
  assert.match(flat(read("delivery-common/references/local-review.md")), /ask before extending the budget/);
  assert.match(flat(read("github-common/references/task-delivery.md")), /Ask before extending the hosted budget or retrying a timed-out external review/);
});

test("the records folder ignores itself and passes the handoff check", posix, (t) => {
  const { cwd, git, commit, root } = fixture(t);
  commit();
  const text = read("agent-workflow/SKILL.md");
  const ignore = text.match(/```text\n( *# Agent work files[\s\S]*?)```/)[1].replace(/^ {2}/gm, "");
  const task = path.join(cwd, ".agent-work/records/delivery/issue-12");
  mkdirSync(path.join(task, "r"), { recursive: true, mode: 0o700 });
  writeFileSync(path.join(cwd, ".agent-work/.gitignore"), ignore);
  const head = git("rev-parse", "HEAD");
  const report = path.join(task, "r/r1-worker-a1.md");
  const values = { Target: "issue-12", Base: head, Head: head, Round: "1", Completion: "complete", Tier: "None", Overview: "None",
    "Files changed": "None; outside touched areas: None", Verification: "None", "Optional workflows": "None", Questions: "None",
    "Defaults chosen": "None", Blockers: "None", "Follow-ups": "None", Report: report };
  writeFileSync(report, `Done.\n<!-- report-summary v1 -->\n${Object.entries(values).map(([key, value]) => `- ${key}: ${value}\n`).join("")}<!-- end-report-summary -->\n`);
  assert.equal(git("status", "--porcelain", "--untracked-files=all"), "");
  git("check-ignore", "-q", ".agent-work/records/delivery");
  const check = spawnSync(process.execPath, [path.join(local, "delivery-common/scripts/check-report-handoff.mjs"),
    "--kind", "worker", "--base", head, "--head", head, "--round", "1", "--report", report], { cwd: root, encoding: "utf8", timeout: 10000 });
  assert.equal(check.status, 0, check.stderr + check.stdout);
  // The shared rule still lets task-delivery keep its root.
  assert.match(flat(read("delivery-common/references/completion.md")), /the main checkout's `\.worktrees\/delivery-records\/`, unless .*names another root\. A calling workflow may set its own default root instead\./);
});

test("the script works from a copied skill directory", (t) => {
  const { root, commit, cwd } = fixture(t);
  const copy = path.join(root, "installed/agent-workflow");
  cpSync(skill, copy, { recursive: true });
  const result = spawnSync(process.execPath, [path.join(copy, "scripts/read-workflow.mjs"), "--base", commit(), "delivery"],
    { cwd, encoding: "utf8", timeout: 10000 });
  assert.equal(JSON.parse(result.stdout).builtIn, path.join(copy, "workflows/delivery.md"));
});
