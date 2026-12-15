import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const skillRoot = realpathSync(fileURLToPath(new URL("../", import.meta.url)));
const resume = "Resume, including after context compaction";

// The phase table and its references use ATX headings and inline links.
// Preserve the original lines for output and ignore Markdown inside code fences.
function readDocument(file) {
  const filename = path.join(skillRoot, file);
  if (realpathSync(filename) !== filename) throw new Error(`Unexpected path for ${file}`);

  const text = readFileSync(filename, "utf8");
  const lines = text.split(/\r?\n/);
  let fence;
  const prose = lines.map((line) => {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) {
        fence = undefined;
      }
      return "";
    }
    if (marker) {
      fence = marker[1];
      return "";
    }
    return line;
  });
  const headings = prose.flatMap((line, start) => {
    const match = line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/);
    return match ? [{ start, level: match[1].length, title: match[2].replace(/[ \t]+#+$/, "") }] : [];
  });
  const sections = headings.map((heading, index) => ({
    ...heading,
    end: headings.slice(index + 1).find(({ level }) => level <= heading.level)?.start ?? lines.length,
  }));
  return { file, lines, prose, sections };
}

function findSection(document, name, byAnchor = false) {
  const matches = document.sections.filter(({ title }) => {
    const label = byAnchor ? title.toLowerCase().replace(/[^a-z0-9_ -]/g, "").replaceAll(" ", "-") : title;
    return label === name;
  });
  if (matches.length !== 1) {
    const problem = matches.length ? "Ambiguous" : "Missing";
    throw new Error(`${problem} heading ${JSON.stringify(name)} in ${document.file}`);
  }
  return { document, ...matches[0] };
}

function covers(section, target) {
  return section.document === target.document && section.start <= target.start && section.end >= target.end;
}

function selectSections(phases, reference) {
  const skill = reference("SKILL.md");
  const table = findSection(skill, "Phase sections");
  const rows = skill.prose.slice(table.start, table.end)
    .map((line) => line.match(/^\| ([^|]+?) \| (.+) \|$/))
    .filter((row) => row && row[1] !== "Phase" && row[1] !== "---");
  const groups = phases.flatMap((phase) => {
    const matches = rows.filter((row) => row[1] === phase);
    if (matches.length !== 1) throw new Error(`Expected one phase row for ${JSON.stringify(phase)}`);
    return matches[0][2].split("; ");
  });

  const referenceLinks = [...skill.prose.slice(0, table.start).join("\n")
    .matchAll(/\[([^\]\n]+)\]\((references\/[a-z0-9-]+\.md)\)/g)];
  const selected = groups.flatMap((group) => {
    const [, label, selection] = group.match(/^([^:]+): (.+)$/) ?? [];
    const files = new Set(referenceLinks.filter((link) => link[1] === label).map((link) => link[2]));
    if (files.size !== 1) throw new Error(`Expected one reference link for ${JSON.stringify(label ?? group)}`);
    const document = reference([...files][0]);
    if (selection === "all") return [{ document, start: 0, end: document.lines.length }];
    return selection.split(", ").map((title) => findSection(document, title));
  });

  // Heading ranges are nested or disjoint. Let a later parent replace
  // earlier children, without reordering unrelated surviving sections.
  const required = selected.filter((section, i) => !selected.some((other, j) =>
    covers(other, section) && (j < i || !covers(section, other))));

  // Validate navigation too, without promoting links to prerequisites.
  const linked = [...required];
  for (const { document, start, end } of linked) {
    const prose = document.prose.slice(start, end).join("\n").replace(/(`+)[^\n]*?\1/g, "");
    for (const [, file, anchor] of prose.matchAll(/\]\((?:([a-z0-9-]+\.md))?#([a-z0-9_-]+)\)/g)) {
      const target = findSection(file ? reference(`references/${file}`) : document, anchor, true);
      if (!linked.some((section) => covers(section, target))) linked.push(target);
    }
  }
  return required;
}

function renderSections(sections, earlier) {
  return sections.filter((section) => !earlier.some((item) => covers(item, section)))
    .map(({ document, title, start, end }) => {
      const label = title ? `${document.file}#${title}` : document.file;
      // A previous phase may have covered only a child of this section.
      const body = document.lines.slice(start, end).filter((_, offset) =>
        !earlier.some((item) => item.document === document && item.start <= start + offset && start + offset < item.end));
      return `<!-- ${label} -->\n${body.join("\n").trimEnd()}`;
    }).join("\n\n");
}

const [marker, ...args] = process.argv.slice(2);
if (args.length === 2 && args[0] === "Shared understanding and preflight" && args[1] === "--after-prepare") {
  args.splice(1, 1, "--after", "Prepare and dispatch");
}
const split = args.indexOf("--after");
const phases = split < 0 ? args : args.slice(0, split);
const earlier = split < 0 ? [] : args.slice(split + 1);
if (marker !== "--" || !phases.length || (split >= 0 && (!earlier.length || phases.includes(resume)))
    || [...phases, ...earlier].some((phase) => phase.startsWith("-"))) {
  process.stderr.write("usage: read-phase-sections.mjs -- <phase>... [--after <earlier-phase>... | --after-prepare]\n");
  process.exit(2);
}

try {
  const documents = new Map();
  const reference = (file) => {
    if (!documents.has(file)) documents.set(file, readDocument(file));
    return documents.get(file);
  };
  const required = selectSections(phases, reference);
  const covered = earlier.length ? selectSections(earlier, reference) : [];
  process.stdout.write(`${renderSections(required, covered)}\n`);
} catch (error) {
  process.stderr.write(`read-phase-sections: ${error.message}\n`);
  process.exitCode = 3;
}
