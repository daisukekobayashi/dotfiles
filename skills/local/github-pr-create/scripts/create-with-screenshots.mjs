#!/usr/bin/env node
// One new PR, only on github-issue-delivery's checked handoff. See SKILL.md.
// node create-with-screenshots.mjs -- <selection.json> <selection-sha256> <title> <body-file>
// Exit 0: all references observed. 2: pre-send limitation. 1: stop and reconcile.
// Never print the input, CLI diagnostics or private paths.
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";

const digest = bytes => createHash("sha256").update(bytes).digest("hex");
class PublicationError extends Error {}
function check(ok, reason) {
  if (!ok) throw new PublicationError(reason);
}

function unavailable(reason) {
  console.log(JSON.stringify({ status: "unavailable", reason }));
  return 2;
}

function gh(args, input) {
  return spawnSync("gh", args, { input, encoding: "utf8", timeout: 120_000,
    env: { ...process.env, GH_PROMPT_DISABLED: "1" } });
}

// Trust the initial asset IDs only from the original, unedited PR body.
// Reading edit history separately could miss a change between the reads.
function originalPR(result, host, baseRepo) {
  const url = result.stdout?.trim();
  const prefix = "https://" + host + "/" + baseRepo + "/pull/";
  const number = url?.slice(prefix.length);
  check(url?.startsWith(prefix) && /^[1-9]\d*$/.test(number), "PR outcome uncertain");
  const [owner, repo] = baseRepo.split("/");
  const query = `query($owner:String!, $repo:String!, $number:Int!) {
    repository(owner:$owner, name:$repo) {
      pullRequest(number:$number) {
        number url state viewerDidAuthor lastEditedAt body
        baseRepository { nameWithOwner } baseRefName
        headRepository { nameWithOwner } headRefName headRefOid
      }
    }
  }`;
  const response = gh(["api", "--hostname", host, "graphql", "-f", "query=" + query,
    "-f", "owner=" + owner, "-f", "repo=" + repo, "-F", "number=" + number]);
  check(response.status === 0, "PR read failed");
  const snapshot = JSON.parse(response.stdout);
  const pr = snapshot.data?.repository?.pullRequest;
  check(!snapshot.errors && pr?.url === url && pr.number === Number(number)
    && pr.state === "OPEN" && pr.viewerDidAuthor === true && pr.lastEditedAt === null,
    "cannot confirm original PR body");
  return pr;
}

function create([marker, file, pin, title, bodyFile, ...extra]) {
  check(marker === "--" && !extra.length && title?.trim() && bodyFile, "invalid arguments");
  const dir = dirname(file);
  const info = lstatSync(dir);
  check(realpathSync(file) === file && !file.includes("#")
    && info.uid === process.getuid() && !(info.mode & 0o077),
    "use a private selection");
  const attempt = file + ".attempt";
  check(!existsSync(attempt), "prior attempt: reconcile before any retry");
  const bytes = readFileSync(file);
  check(digest(bytes) === pin, "selection changed");
  const { host, baseRepo, baseRef, headRepo, headRef, head, images } = JSON.parse(bytes);
  check(typeof host === "string" && /^[a-zA-Z0-9][a-zA-Z0-9.-]*(:[0-9]+)?$/.test(host)
    && [baseRepo, headRepo].every(r => typeof r === "string"
      && /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/.test(r) && !/\/\.{1,2}$/.test(r))
    && [baseRef, headRef].every(r => typeof r === "string" && /^[A-Za-z0-9/._][A-Za-z0-9/._-]*$/.test(r)
      && !r.includes("..")) && /^[a-f0-9]{40}$/.test(head), "invalid destination");
  check(Array.isArray(images) && images.length
    && images.every(i => i.approved === true && typeof i.role === "string"
      && /^(Before|After|Screenshot) [1-9]\d*$/.test(i.role))
    && new Set(images.map(i => i.role)).size === images.length, "invalid or unapproved selection");
  if (images.length > 50) return unavailable("more than 50 attachments");
  // gh's attachment endpoint is unavailable on GitHub Enterprise Server.
  if (!/^(github\.com|[a-z0-9-]+\.ghe\.com)$/i.test(host)) return unavailable("unsupported attachment host");

  const get = path => {
    const res = gh(["api", "--hostname", host, "--method", "GET", "repos/" + path]);
    check(res.status === 0, "provider read failed");
    return JSON.parse(res.stdout);
  };
  const owner = headRepo.split("/")[0];
  const before = get(baseRepo + "/pulls?state=open&head=" + encodeURIComponent(owner + ":" + headRef));
  check(Array.isArray(before) && !before.length, "check existing PR before creating");
  const help = gh(["pr", "create", "--help"]);
  if (help.status !== 0 || !help.stdout.includes("--attach")) return unavailable("missing --attach");
  if (get(baseRepo).permissions?.push !== true) return unavailable("unverified push access");

  // Snapshot the exact approved bytes. Random public-safe basenames prevent
  // template links from matching a local path. Never insert local placeholders.
  const body = readFileSync(bodyFile, "utf8");
  check(body.trim() && !body.includes("\0"), "invalid body");
  const roles = images.map(i => i.role);
  const draft = body + "\n\nScreenshots in order (if uploaded): " + roles.join(" → ");
  const copies = [];
  for (const { path, sha256, role } of images) {
    const ext = extname(path).toLowerCase();
    if (!existsSync(path)) return unavailable("missing " + role);
    check(realpathSync(path) === path && lstatSync(path).isFile(), "invalid screenshot path");
    if (![".png", ".jpg", ".jpeg", ".webp"].includes(ext) || lstatSync(path).size > 10 * 1024 * 1024)
      return unavailable("unsupported format or size: " + role);
    const data = readFileSync(path);
    if (digest(data) !== sha256) return unavailable("stale " + role);
    copies.push({ data, role, name: randomUUID() + ext });
  }
  const ref = get(headRepo + "/git/ref/heads/" + headRef);
  check(ref.ref === "refs/heads/" + headRef && ref.object?.sha === head, "stale head");
  // Exclusive, permanent even on a timeout or a crash. A missing reference
  // cannot prove an upload was never sent.
  mkdirSync(attempt, { mode: 0o700 });
  const args = ["pr", "create", "--repo", host + "/" + baseRepo, "--base", baseRef,
    "--head", headRepo === baseRepo ? headRef : owner + ":" + headRef, "--title", title, "--body-file", "-"];
  let result;
  const files = [];
  try {
    for (const { data, name, role } of copies) {
      const path = join(attempt, name);
      writeFileSync(path, data, { flag: "wx", mode: 0o600 });
      files.push(path);
      args.push("--attach", path + "#" + role);
    }
    result = gh(args, draft);
  } finally {
    for (const path of files) unlinkSync(path);
  }

  // A nonzero exit can still mean a PR was created. Reconcile actual state
  // without following URLs in command output or user-editable Markdown.
  const pr = originalPR(result, host, baseRepo);
  check(pr.baseRepository?.nameWithOwner === baseRepo && pr.baseRefName === baseRef
    && pr.headRepository?.nameWithOwner === headRepo && pr.headRefName === headRef && pr.headRefOid === head,
    "unexpected PR or stale head");
  check(pr.body.startsWith(draft + "\n\n"), "missing screenshots or changed PR body");
  const refs = pr.body.slice(draft.length + 2).split("\n\n");
  const seen = new Set();
  const published = refs.map((line, index) => {
    const prefix = "![" + roles[index] + "](https://" + host + "/user-attachments/assets/";
    const id = line.slice(prefix.length, -1);
    check(index < roles.length && line.startsWith(prefix) && line.endsWith(")")
      && /^[A-Za-z0-9-]+$/.test(id) && !seen.has(id) && !body.includes("/user-attachments/assets/" + id),
      "unexpected or duplicate screenshot reference");
    seen.add(id);
    return { role: roles[index], id };
  });
  const complete = result.status === 0 && published.length === images.length;
  console.log(JSON.stringify({ status: complete ? "complete" : "reconcile", url: pr.url, head, published,
    missing: roles.slice(published.length) }));
  return complete ? 0 : 1;
}

try {
  process.exitCode = create(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof PublicationError ? error.message
    : "Unable to confirm publication. Check records and PR before retry.");
  process.exitCode = 1;
}
