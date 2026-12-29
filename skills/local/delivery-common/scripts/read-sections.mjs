import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";

// Prints named sections of one skill's instruction files, never a whole file by
// direct selection.
//
//   node read-sections.mjs --skill <dir> [--part <n>] -- <row | file#heading>...
//     [--after <row | file#heading>...]
//
// A row is a name in the first column of the only SKILL.md table whose second
// header is `Sections`. Its cell holds `Label: Title, Title` groups separated by
// `; `, where Label is a link to a reference above the table and `all` means the
// whole file. A leading `no reuse` group refuses that row together with --after.
// `file` is SKILL.md or references/<name>.md. --after leaves out what those
// earlier selections already printed.
//
// Hosts cut or divert long tool output, so --part prints one piece that fits. The
// last line says whether another part follows and gives an id of the whole unsplit
// output. Each run reads the files again, so parts with different ids do not belong
// together: start again at part 1. Without --part nothing is split.
//
// Exit 0 on success, 2 for usage or refused reuse, 3 for any other error. Errors
// print nothing on stdout.
const partSize = 25000;
const usage = "usage: read-sections.mjs --skill <dir> [--part <n>] -- <row | file#heading>... [--after <row | file#heading>...]";

class UsageError extends Error {}

// The table and the references use ATX headings and inline links.
// Preserve the original lines for output and ignore Markdown inside code fences.
function readDocument(skillRoot, file) {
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

function findTable(skill) {
  const headers = skill.prose.flatMap((line, i) => (/^\| [^|]+ \| Sections \|$/.test(line) ? [i] : []));
  if (headers.length !== 1) throw new Error(`Expected one table with a Sections column in SKILL.md, found ${headers.length}`);
  const [start] = headers;
  const rows = [];
  for (const line of skill.prose.slice(start + 2)) {
    const row = line.match(/^\| ([^|]+?) \| (.+) \|$/);
    if (!row) break;
    rows.push({ name: row[1], groups: row[2].split("; ") });
  }
  const links = [...skill.prose.slice(0, start).join("\n")
    .matchAll(/\[([^\]\n]+)\]\((references\/[a-z0-9-]+\.md)\)/g)];
  return { rows, links };
}

function selectRow(name, { rows, links }, reference, reusing) {
  const matches = rows.filter((row) => row.name === name);
  if (matches.length !== 1) throw new Error(`Expected one row for ${JSON.stringify(name)}`);
  const [{ groups }] = matches;
  const noReuse = groups[0] === "no reuse";
  if (noReuse && reusing) throw new UsageError(`${JSON.stringify(name)} cannot be combined with --after`);
  return groups.slice(noReuse ? 1 : 0).flatMap((group) => {
    const [, label, selection] = group.match(/^([^:]+): (.+)$/) ?? [];
    const files = new Set(links.filter((link) => link[1] === label).map((link) => link[2]));
    if (files.size !== 1) throw new Error(`Expected one reference link for ${JSON.stringify(label ?? group)}`);
    const document = reference([...files][0]);
    if (selection === "all") return [{ document, start: 0, end: document.lines.length }];
    return selection.split(", ").map((title) => findSection(document, title));
  });
}

function selectDirect(file, title, reference) {
  if (!/^(?:SKILL|references\/[a-z0-9-]+)\.md$/.test(file)) throw new Error(`Unexpected file ${JSON.stringify(file)}`);
  const section = findSection(reference(file), title);
  // A title heading spans the whole file.
  if (section.level === 1) throw new Error(`${JSON.stringify(title)} selects all of ${file}; name a section`);
  return section;
}

function selectSections(items, reference, reusing = false) {
  let table;
  const selected = items.flatMap((item) => {
    const [, file, title] = item.match(/^([^#]+\.md)#(.+)$/) ?? [];
    if (file) return [selectDirect(file, title, reference)];
    table ??= findTable(reference("SKILL.md"));
    return selectRow(item, table, reference, reusing);
  });

  // Heading ranges are nested or disjoint. Let a later parent replace
  // earlier children, without reordering unrelated surviving sections.
  const required = selected.filter((section, i) => !selected.some((other, j) =>
    covers(other, section) && (j < i || !covers(section, other))));

  // Validate navigation too, without promoting links to prerequisites.
  const linked = [...required];
  for (const { document, start, end } of linked) {
    const prose = document.prose.slice(start, end).join("\n").replace(/(`+)[^\n]*?\1/g, "");
    for (const [, file, anchor] of prose.matchAll(/\]\((?:((?:references\/)?[a-z0-9-]+\.md))?#([a-z0-9_-]+)\)/g)) {
      const target = findSection(file ? reference(path.posix.join(path.posix.dirname(document.file), file)) : document, anchor, true);
      if (!linked.some((section) => covers(section, target))) linked.push(target);
    }
  }
  return required;
}

function renderSections(sections, earlier) {
  return sections.filter((section) => !earlier.some((item) => covers(item, section)))
    .map(({ document, title, start, end }) => {
      const label = title ? `${document.file}#${title}` : document.file;
      // An earlier selection may have covered only a child of this section.
      const body = document.lines.slice(start, end).filter((_, offset) =>
        !earlier.some((item) => item.document === document && item.start <= start + offset && start + offset < item.end));
      return { label, text: `<!-- ${label} -->\n${body.join("\n").trimEnd()}` };
    });
}

// Joining the parts without the repeated labels and last lines restores the
// unsplit output.
function splitParts(blocks) {
  const parts = [[]];
  let size = 0;
  for (const [i, { label, text }] of blocks.entries()) {
    const lines = text.split("\n");
    if (i < blocks.length - 1) lines.push("");
    for (const [offset, line] of lines.entries()) {
      if (line.length >= partSize) throw new Error(`A line of ${label} is too long for one part`);
      if (size + line.length + 1 > partSize) {
        parts.push(offset ? [`<!-- ${label} (continued) -->`] : []);
        size = 0;
      }
      parts.at(-1).push(line);
      size += line.length + 1;
    }
  }
  return parts.map((lines) => lines.join("\n"));
}

function parseArguments(argv) {
  const separator = argv.indexOf("--");
  const [skillFlag, skill, partFlag, part, ...extra] = argv.slice(0, Math.max(separator, 0));
  const args = argv.slice(separator + 1);
  const split = args.indexOf("--after");
  const items = split < 0 ? args : args.slice(0, split);
  const earlier = split < 0 ? [] : args.slice(split + 1);
  if (skillFlag !== "--skill" || !skill || extra.length
      || (partFlag !== undefined && (partFlag !== "--part" || !/^[1-9]\d{0,3}$/.test(part ?? "")))
      || !items.length || (split >= 0 && !earlier.length)
      || [...items, ...earlier].some((item) => item.startsWith("-"))) throw new UsageError(usage);
  return { skill, part: part && Number(part), items, earlier };
}

try {
  const { skill, part, items, earlier } = parseArguments(process.argv.slice(2));
  const skillRoot = realpathSync(skill);
  const documents = new Map();
  const reference = (file) => {
    if (!documents.has(file)) documents.set(file, readDocument(skillRoot, file));
    return documents.get(file);
  };
  const required = selectSections(items, reference, earlier.length > 0);
  const covered = selectSections(earlier, reference);
  const blocks = renderSections(required, covered);
  let output = `${blocks.map(({ text }) => text).join("\n\n")}\n`;
  if (part) {
    const parts = splitParts(blocks);
    if (part > parts.length) throw new Error(`Part ${part} does not exist; the last part is ${parts.length}`);
    const next = part < parts.length ? `not finished, run again with --part ${part + 1}` : "complete";
    const id = createHash("sha256").update(output).digest("hex").slice(0, 12);
    output = `${parts[part - 1]}\n\n<!-- part ${part} of ${parts.length}, id ${id}; ${next} -->\n`;
  }
  process.stdout.write(output);
} catch (error) {
  process.stderr.write(`${error.message === usage ? "" : "read-sections: "}${error.message}\n`);
  process.exitCode = error instanceof UsageError ? 2 : 3;
}
