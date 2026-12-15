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
const selector = "scripts/read-phase-sections.mjs";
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
    const tree = git("ls-tree", "--full-tree", "-r", `${commit}:skills/local/delivery-common`, "--", "SKILL.md", selector, "references");
    mkdirSync(join(root, "scripts"), { recursive: true });
    mkdirSync(join(root, "references"));
    let skill;
    let found = false;
    for (const line of tree.split("\n")) {
      const entry = line.match(/^100(?:644|755) blob ([a-f0-9]+)\t(SKILL\.md|scripts\/read-phase-sections\.mjs|references\/[a-z0-9-]+\.md)$/);
      if (!entry) continue;
      const [, id, file] = entry;
      const text = git("cat-file", "blob", id);
      writeFileSync(join(root, file), text);
      if (file === "SKILL.md") skill = text;
      if (file === selector) found = true;
    }
    if (!skill || !found) return { commit, error: "missing SKILL.md or selector" };
    return { root, commit, skill };
  } catch {
    return { commit, error: commit ? "cannot read delivery-common snapshot" : "cannot resolve local commit" };
  }
}

function read(snapshot, args) {
  if (snapshot.error) return snapshot.error;
  if (!args) return new Map([["delivery-common/SKILL.md", snapshot.skill]]);
  const { status, stdout, stderr, error } = spawnSync(process.execPath, [selector, "--", ...args],
    { ...options, cwd: snapshot.root });
  if (error || status !== 0) return error?.code ?? (stderr?.split("\n")[0] || "selector failed");

  // Use the selector's block labels. It owns nesting, overlaps and prior coverage.
  const sections = new Map();
  if (stdout === "\n" && (args.includes("--after") || args.includes("--after-prepare"))) return sections;
  const blocks = stdout.split(/\n\n(?=<!-- references\/)/);
  for (const block of blocks) {
    const match = block.match(/^<!-- (references\/[^\n]+) -->\n([\s\S]*)$/);
    if (!match || sections.has(match[1])) return "unrecognized selector output";
    sections.set(match[1], match[2].trimEnd());
  }
  return sections;
}

function counts(base, candidate) {
  const delta = candidate - base;
  return `${base} -> ${candidate} (${delta > 0 ? "+" : ""}${delta})`;
}

function compare(label, snapshots, args, cumulative = false) {
  const results = snapshots.map((snapshot) => read(snapshot, args));
  const totals = results.map((sections, i) => typeof sections === "string" ? `unavailable: ${sections}` :
    [...sections.values()].reduce((sum, text) => sum + chars(text), cumulative ? chars(snapshots[i].skill) : 0));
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
    if (i) compare("After reuse", snapshots, [phase, ...(i === 1 ? ["--after-prepare"] : ["--after", ...earlier])]);
    compare("Cumulative unique including SKILL.md", snapshots, [...earlier, phase], true);
  }
  console.log(`\n${resume.join(" + ")}`);
  compare("Fresh references", snapshots, resume);
  compare("Cumulative unique including SKILL.md", snapshots, resume, true);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
