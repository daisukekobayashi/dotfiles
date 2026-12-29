// Both commits must be trusted. This runs each one's selector as the current user.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const phases = [
  "Prepare and dispatch", "Shared understanding and preflight", "Implementation",
  "Local reviews and focused follow-up", "Publication", "Merge", "Report and cleanup",
];
const resume = ["Resume, including after context compaction", "Publication", "Hosted review"];
// Commits before the shared section reader have the second one, which read only
// its own skill.
const readers = {
  "scripts/read-sections.mjs": ["--skill", ".", "--"],
  "scripts/read-phase-sections.mjs": ["--"],
};
const options = { encoding: "utf8", timeout: 10000, stdio: ["ignore", "pipe", "pipe"] };
const git = (...args) => execFileSync("git", ["--no-replace-objects", ...args], {
  ...options, env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "" },
});
const chars = (text) => [...text].length;

// Read regular Git blobs without checking out either revision or applying filters.
function snapshot(root, revision) {
  let commit;
  try {
    commit = git("rev-parse", "--verify", "--end-of-options", `${revision}^{commit}`).trim();
    const tree = git("ls-tree", "--full-tree", "-r", `${commit}:skills/local/delivery-common`, "--", "SKILL.md", ...Object.keys(readers), "references");
    mkdirSync(join(root, "scripts"), { recursive: true });
    mkdirSync(join(root, "references"));
    let skill;
    const found = new Set();
    const references = new Map();
    for (const line of tree.split("\n")) {
      const entry = line.match(/^100(?:644|755) blob ([a-f0-9]+)\t(SKILL\.md|scripts\/read-(?:phase-)?sections\.mjs|references\/[a-z0-9-]+\.md)$/);
      if (!entry) continue;
      const [, id, file] = entry;
      const text = git("cat-file", "blob", id);
      writeFileSync(join(root, file), text);
      if (file === "SKILL.md") skill = text;
      if (file in readers) found.add(file);
      if (file.startsWith("references/")) references.set(file, text.replaceAll("\r\n", "\n"));
    }
    const selector = Object.keys(readers).find((file) => found.has(file));
    if (!skill || !selector) return { commit, error: "missing SKILL.md or selector" };
    return { root, commit, skill, references, selector };
  } catch {
    return { commit, error: commit ? "cannot read delivery-common snapshot" : "cannot resolve local commit" };
  }
}

function read(snapshot, args) {
  if (snapshot.error) return snapshot.error;
  if (!args) return new Map([["delivery-common/SKILL.md", snapshot.skill]]);
  const { status, stdout, stderr, error } = spawnSync(process.execPath, [snapshot.selector, ...readers[snapshot.selector], ...args],
    { ...options, cwd: snapshot.root });
  if (error || status !== 0) return error?.code ?? (stderr?.split("\n")[0] || "selector failed");

  // A reference can itself contain an example of the selector's output.
  // Keep such lines in the body, including when --after removed a child.
  const sections = new Map();
  if (stdout === "\n" && args.includes("--after")) return sections;
  let previous;
  for (const block of stdout.split(/\n\n(?=<!-- references\/[^\n]+ -->\n)/)) {
    const match = block.match(/^<!-- (references\/[^\n]+) -->\n([\s\S]*)$/);
    if (!match) return "unrecognized selector output";
    const [, label, body] = match;
    const source = snapshot.references.get(label.split("#")[0]);
    if (previous && `\n${previous.source}\n`.includes(`\n<!-- ${label} -->\n`)) {
      if (source !== undefined) return "ambiguous selector label";
      sections.set(previous.label, sections.get(previous.label) + "\n\n" + block);
      continue;
    }
    if (source === undefined || sections.has(label)) return "unrecognized selector output";
    sections.set(label, body);
    previous = { label, source };
  }
  for (const [label, text] of sections) sections.set(label, text.trimEnd());
  return sections;
}

// Only the combined selection is contiguous per block. Older selectors
// could emit an enclosing section as well as one of its children.
function uniqueTotal(snapshot, sections) {
  const ranges = [];
  for (const [label, text] of sections) {
    const file = label.split("#")[0];
    const source = snapshot.references.get(file);
    const start = source.indexOf(text);
    if (start < 0 || start !== source.lastIndexOf(text)) return "unavailable: ambiguous source range";
    ranges.push({ file, start, end: start + text.length });
  }
  const covered = new Map();
  let total = chars(snapshot.skill);
  for (const { file, start, end } of ranges.sort((a, b) => a.start - b.start)) {
    const from = Math.max(start, covered.get(file) ?? 0);
    if (from >= end) continue;
    total += chars(snapshot.references.get(file).slice(from, end));
    covered.set(file, end);
  }
  return total;
}

function counts(base, candidate) {
  const delta = candidate - base;
  return `${base} -> ${candidate} (${delta > 0 ? "+" : ""}${delta})`;
}

function compare(label, snapshots, args, cumulative = false) {
  const results = snapshots.map((snapshot) => read(snapshot, args));
  const totals = results.map((sections, i) => {
    if (typeof sections === "string") return `unavailable: ${sections}`;
    if (cumulative) return uniqueTotal(snapshots[i], sections);
    return [...sections.values()].reduce((sum, text) => sum + chars(text), 0);
  });
  if (totals.some((total) => typeof total === "string")) {
    console.log(`${label}: ${totals.join(" -> ")}`);
    process.exitCode = 1;
    return;
  }
  console.log(`${label}: ${counts(...totals)}`);
  if (cumulative) return;
  const [before, after] = results;
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(name) === after.get(name)) continue;
    const change = !before.has(name) ? "added" : !after.has(name) ? "removed" : "changed";
    console.log(`  ${change} ${name}: ${counts(chars(before.get(name) ?? ""), chars(after.get(name) ?? ""))}`);
  }
}

const revisions = process.argv.slice(2);
if (revisions.length !== 2 || revisions.some((revision) => !revision || revision.startsWith("-"))) {
  console.error("usage: node scripts/compare-delivery-reading.mjs <trusted-local-base> <trusted-local-candidate>");
  process.exit(2);
}
const temp = mkdtempSync(join(tmpdir(), "delivery-reading-"));
try {
  const snapshots = revisions.map((revision, i) => snapshot(join(temp, String(i)), revision));
  console.log("Static required reading in characters (Unicode code points), not actual usage or price.");
  console.log(`Base -> candidate (delta): ${snapshots.map((s) => s.commit ?? "unresolved").join(" -> ")}`);
  compare("SKILL.md", snapshots);
  for (const [i, phase] of phases.entries()) {
    const earlier = phases.slice(0, i);
    console.log(`\n${phase}`);
    compare("Fresh references", snapshots, [phase]);
    if (i) compare("After reuse", snapshots, [phase, "--after", ...earlier]);
    compare("Cumulative unique including SKILL.md", snapshots, [...earlier, phase], true);
  }
  console.log(`\n${resume.join(" + ")}`);
  compare("Fresh references", snapshots, resume);
  compare("Cumulative unique including SKILL.md", snapshots, resume, true);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
