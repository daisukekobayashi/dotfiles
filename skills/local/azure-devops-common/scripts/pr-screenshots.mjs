#!/usr/bin/env node
// Work Item delivery only. See references/task-delivery.md for approval and resume requirements.
// node pr-screenshots.mjs -- <selection.json> <sha256> upload <zero-based index>
// node pr-screenshots.mjs -- <selection.json> <sha256> prepare
// node pr-screenshots.mjs -- <selection.json> <sha256> verify < original.txt
// Only upload may write to Azure. Never print provider responses or local paths.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { isatty } from "node:tty";

const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const guid = s => typeof s === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s);
const sha = s => typeof s === "string" && /^[a-f0-9]{40}$/.test(s);
class Stop extends Error {}
function check(ok, message) {
  if (!ok) throw new Stop(message);
}

function client(org) {
  const result = spawnSync("az", ["account", "get-access-token", "--resource",
    "499b84ac-1321-427f-aa17-267ca6975798", "--query", "accessToken", "-o", "tsv"],
    { encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "pipe"] });
  const token = result.stdout?.trim();
  check(result.status === 0 && token, "Azure DevOps Entra authentication unavailable");
  return async (route, body, binary = false) => {
    const headers = { Authorization: "Bearer " + token, Accept: binary ? "application/octet-stream" : "application/json" };
    if (body) headers["Content-Type"] = "application/octet-stream";
    const response = await fetch(org + route, { method: body ? "POST" : "GET", headers, body,
      redirect: "error", signal: AbortSignal.timeout(60_000) });
    check(response.status !== 401 && response.status !== 403, "permission denied, reconcile any intent");
    check(body ? [201, 202].includes(response.status) : response.status === 200, "unexpected Azure response");
    check(!response.headers.get("x-ms-continuationtoken"), "incomplete provider read");
    return binary ? Buffer.from(await response.arrayBuffer())
      : { data: await response.json(), date: response.headers.get("date") };
  };
}

function readSelection(file, pin) {
  const dir = lstatSync(dirname(file));
  check(realpathSync(file) === file && lstatSync(file).isFile() && dir.uid === process.getuid()
    && !(dir.mode & 0o077), "use private records");
  const bytes = readFileSync(file);
  check(hash(bytes) === pin, "selection changed");
  const input = JSON.parse(bytes);
  const { org, project, repo, actor, pr, source, target, head, workItems, descriptionHash, images } = input;
  check(typeof org === "string" && /^[a-zA-Z0-9][a-zA-Z0-9-]*$/.test(org)
    && [project, repo, actor].every(guid) && Number.isSafeInteger(pr) && pr > 0
    && [source, target].every(s => typeof s === "string" && /^refs\/heads\/[A-Za-z0-9._/-]+$/.test(s))
    && source !== target && sha(head) && typeof descriptionHash === "string" && /^[a-f0-9]{64}$/.test(descriptionHash)
    && Array.isArray(workItems) && workItems.length && workItems.every(id => typeof id === "string" && /^[1-9]\d*$/.test(id)),
    "invalid target");
  check(Array.isArray(images) && images.length && images.every(i => i.approved === true
    && typeof i.role === "string" && /^(Before|After|Screenshot) [1-9]\d*$/.test(i.role)
    && typeof i.optional === "boolean" && typeof i.sha256 === "string" && /^[a-f0-9]{64}$/.test(i.sha256)
    && typeof i.path === "string" && /\.(png|jpe?g)$/i.test(i.path)
    && (i.role.startsWith("Before ") ? sha(i.revision) : i.revision === head))
    && new Set(images.map(i => i.role)).size === images.length, "invalid or unapproved screenshot");
  return input;
}

// Build the same visible comparison for the capacity check and both readbacks.
// A declined side has no entry in the approved selection, even as a placeholder.
function comparison(heading, selected, unsent = new Set()) {
  const images = new Map(selected.map(i => [i.role, i]));
  const roles = new Set();
  for (const role of images.keys()) {
    const [kind, number] = role.split(" ");
    if (kind === "Screenshot") roles.add(role);
    else roles.add("Before " + number).add("After " + number);
  }
  const missing = [];
  const lines = [heading];
  for (const role of roles) {
    if (!images.has(role) || unsent.has(role)) {
      missing.push(role);
      lines.push(role + " unavailable.");
    } else {
      lines.push("**" + role + "**", images.get(role).markdown);
    }
  }
  return { markdown: lines.join("\n\n"), missing };
}

// Ignore only the line breaks at the insertion point, including any that
// were there in the original. Keep every other character for comparison.
function descriptionChanged(original, before, after) {
  const left = before.replace(/(?:\r?\n)+$/, "");
  const right = after.replace(/^(?:\r?\n)+/, "");
  return left.length + right.length > original.length ||
    !original.startsWith(left) || !original.endsWith(right) ||
    !/^(?:\r?\n)*$/.test(original.slice(left.length, original.length - right.length));
}

async function run([marker, file, pin, action, index, ...extra]) {
  const upload = action === "upload";
  check(marker === "--" && !extra.length && (upload ? /^(0|[1-9]\d*)$/.test(index)
    : ["prepare", "verify"].includes(action) && index === undefined), "invalid arguments");
  const { org, project, repo, actor, pr, source, target, head, workItems, descriptionHash, images } = readSelection(file, pin);
  check(!upload || Number(index) < images.length, "invalid screenshot index");
  let original;
  if (action === "verify") {
    check(!isatty(0), "supply the original description on stdin");
    const bytes = readFileSync(0);
    check(hash(bytes) === descriptionHash, "missing or changed original description");
    original = bytes.toString("utf8");
  }
  const host = "https://dev.azure.com/" + org;
  const root = "/" + project + "/_apis/git/repositories/" + repo;
  const pull = root + "/pullRequests/" + pr;
  const attachments = pull + "/attachments";
  const version = "?api-version=7.1";
  const request = client(host);
  const get = async path => (await request(path + version)).data;
  const connection = (await request("/_apis/connectionData")).data;
  check(connection.authenticatedUser?.id === actor && connection.authorizedUser?.id === actor, "unexpected acting identity");

  async function current() {
    const links = await get(pull + "/workitems");
    check(Array.isArray(links.value) && links.value.map(x => x.id).sort().join() === workItems.slice().sort().join(),
      "Work Item links changed");
    const p = await get(pull);
    check(p.pullRequestId === pr && p.repository?.id === repo && p.repository.project?.id === project
      && p.sourceRefName === source && p.targetRefName === target && !p.forkSource && !p.autoCompleteSetBy
      && p.status === "active" && typeof p.description === "string", "unexpected PR");
    const refs = (await request(root + "/refs" + version + "&filter=" + encodeURIComponent(source.slice(5)))).data;
    const matches = refs.value.filter(ref => ref.name === source);
    check(matches.length === 1 && matches[0].objectId === head, "stale head");
    return p.description;
  }

  const selected = images.map(i => {
    const name = "verification-" + hash(JSON.stringify([org, project, repo, pr, head, i.role, i.sha256]))
      + extname(i.path).toLowerCase();
    const route = attachments + "/" + name + version;
    const intent = join(dirname(file), name + ".intent");
    return { ...i, name, route, intent, receipt: intent + ".id",
      markdown: "![" + i.role + "](" + host + route + ")" };
  });
  const heading = "### Screenshots (" + head + ")";
  function uploadDescriptionChanged(body) {
    // Only verify has the checked original to distinguish placement from an edit.
    return body.includes(heading) ? undefined : hash(body) !== descriptionHash;
  }
  function checkNoReferences(body) {
    // Resolve Markdown spellings of filename characters before URL escapes.
    // Only the extra-reference check uses this text, never the required block.
    const text = body.replace(/\\([.%-])/g, "$1").replaceAll("&percnt;", "%").replaceAll("&period;", ".")
      .replace(/&#(?:([0-9]{1,7})|[xX]([0-9a-fA-F]{1,6}));/g, (ref, decimal, hex) => {
        const code = hex ? Number.parseInt(hex, 16) : Number(decimal);
        return code < 128 ? String.fromCharCode(code) : ref;
      })
      .replace(/%([0-9a-f]{2})/gi, (escape, hex) => {
        const char = String.fromCharCode(Number.parseInt(hex, 16));
        return /[a-z0-9._~-]/i.test(char) ? char : escape;
      }).toLowerCase();
    check(!body.includes(heading) && selected.every(i => !text.includes(i.name)), "duplicate screenshot references");
  }
  function checkPlacement(body, markdown) {
    check(body.length + 2 + markdown.length <= 4000, "overlong description");
    checkNoReferences(body);
  }
  const list = async () => {
    const { data, date } = await request(attachments + version);
    check(Array.isArray(data.value) && data.value.length === data.count && Number.isFinite(Date.parse(date)),
      "incomplete attachment list");
    return { entries: data.value, date };
  };
  const matches = (entries, image) => entries.filter(a => a.displayName.toLowerCase() === image.name);
  const exclusive = (path, data) => writeFileSync(path, JSON.stringify(data), { flag: "wx", mode: 0o600, flush: true });
  const read = path => JSON.parse(readFileSync(path, "utf8"));

  function snapshot(image) {
    check(realpathSync(image.path) === image.path && lstatSync(image.path).isFile(), "invalid image");
    const bytes = readFileSync(image.path);
    check(bytes.length && hash(bytes) === image.sha256, "stale screenshot");
    return bytes;
  }

  async function confirm(image, entries) {
    snapshot(image);
    const intent = read(image.intent);
    const found = matches(entries, image);
    const a = found[0];
    check(intent.pin === pin && found.length === 1 && a.displayName === image.name && a.author?.id === actor
      && Number.isSafeInteger(a.id) && a.id > 0 && !intent.ids.includes(a.id)
      && Date.parse(a.createdDate) >= Date.parse(intent.date), "missing or uncertain attachment, reconcile");
    check(hash(await request(image.route, undefined, true)) === image.sha256, "stale attachment bytes");
    if (!existsSync(image.receipt)) exclusive(image.receipt, a.id);
    check(read(image.receipt) === a.id, "attachment identity changed");
    return a.id;
  }

  await current();
  if (upload) {
    const image = selected[index];
    const { entries, date } = await list();
    if (existsSync(image.intent)) {
      const id = await confirm(image, entries);
      return { status: "reconciled", role: image.role, id,
        descriptionChanged: uploadDescriptionChanged(await current()) };
    }
    check(!existsSync(image.receipt) && !matches(entries, image).length, "name collision, reconcile without resending");
    for (const other of selected) {
      if (existsSync(other.intent)) await confirm(other, entries);
      else check(!existsSync(other.receipt) && !matches(entries, other).length, "unresolved attachment");
    }
    const bytes = snapshot(image);
    const body = await current();
    checkPlacement(body, comparison(heading, selected).markdown);
    // Exclusive even on a timeout. Keep this record for subsequent read-only reconciliation.
    exclusive(image.intent, { pin, date, ids: entries.map(a => a.id) });
    const { data } = await request(image.route, bytes);
    check(data.displayName === image.name && data.author?.id === actor && Number.isSafeInteger(data.id),
      "unverified upload response");
    exclusive(image.receipt, data.id);
    const id = await confirm(image, (await list()).entries);
    return { status: "uploaded", role: image.role, id,
      descriptionChanged: uploadDescriptionChanged(await current()) };
  }

  const { entries } = await list();
  const published = [], unsent = new Set();
  for (const image of selected) {
    if (!existsSync(image.intent)) {
      check(image.optional && !existsSync(image.receipt) && !matches(entries, image).length,
        "required proof missing or unexpected attachment");
      unsent.add(image.role);
      continue;
    }
    const id = await confirm(image, entries);
    check(!published.some(p => p.id === id), "duplicate attachment");
    published.push({ role: image.role, id });
  }
  check(published.length, "no verified uploads");
  const { markdown, missing } = comparison(heading, selected, unsent);
  const body = await current();
  if (action === "prepare") {
    checkPlacement(body, markdown);
    return { status: "pending manual append", published, missing, markdown,
      descriptionChanged: hash(body) !== descriptionHash };
  }
  const at = body.indexOf(markdown);
  check(at !== -1, "missing or changed screenshot references");
  const before = body.slice(0, at);
  const after = body.slice(at + markdown.length);
  checkNoReferences(before);
  checkNoReferences(after);
  // Exact Markdown can still be inside a code block or fail to load in Azure.
  return { status: "pending rendered confirmation", bodyHash: hash(body), published, missing,
    descriptionChanged: descriptionChanged(original, before, after) };
}

try {
  console.log(JSON.stringify(await run(process.argv.slice(2))));
} catch (error) {
  console.error(error instanceof Stop ? error.message : "Unable to confirm publication. Reconcile before proceeding.");
  process.exitCode = 1;
}
