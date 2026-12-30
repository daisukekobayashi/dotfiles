#!/usr/bin/env node
// Run in the verified worktree:
// node compare-pr-diff.mjs -- <host> <base-owner/repo> <number> <base-ref> <head-owner/repo> <head-ref> <reviewed-merge-base> <published-head>
// Exit 0 prints one JSON evidence record. Any failure leaves the comparison
// unconfirmed, with no evidence on stdout. The caller owns the review decision.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

const sha = /^[0-9a-f]{40}$/;
const repository = /^[A-Za-z0-9][A-Za-z0-9_-]*\/[A-Za-z0-9_.-]+$/;
const branch = /^[A-Za-z0-9/._][A-Za-z0-9/._-]*$/;

function check(condition, reason) {
  if (!condition) throw new Error(reason);
}

function target(args) {
  const [marker, host, baseRepo, number, baseRef, headRepo, headRef, mergeBase, head] = args;
  check(args.length === 9 && marker === "--" && /^[a-zA-Z0-9][a-zA-Z0-9.-]*(:[0-9]+)?$/.test(host)
    && [baseRepo, headRepo].every((r) => repository.test(r) && !/\/\.{1,2}$/.test(r))
    && /^[1-9][0-9]*$/.test(number) && Number.isSafeInteger(Number(number))
    && [baseRef, headRef].every((ref) => branch.test(ref))
    && sha.test(mergeBase) && sha.test(head), "invalid comparison target");
  return { host, baseRepo, number: Number(number), baseRef, headRepo, headRef, mergeBase, head };
}

function read(command, args, options = {}) {
  const result = spawnSync(command, args, {
    timeout: 30_000, maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1", GIT_OPTIONAL_LOCKS: "0" },
    ...options,
  });
  check(!result.error && result.status === 0, `${command} ${args[0]} failed`);
  return result.stdout;
}

// Project just the fields that must stay fixed across both reads. The base
// tip may already have moved since review, but must be stable during the check.
function snapshot(bytes, expected) {
  let pr;
  try {
    pr = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new Error("invalid PR metadata");
  }
  const { id, number, base, head, changed_files, additions, deletions } = pr ?? {};
  check(number === expected.number && base?.repo?.full_name === expected.baseRepo
    && base.ref === expected.baseRef && typeof base.sha === "string" && sha.test(base.sha)
    && head?.repo?.full_name === expected.headRepo && head.ref === expected.headRef && head.sha === expected.head
    && [id, base.repo.id, head.repo.id].every((n) => Number.isSafeInteger(n) && n > 0),
    "unexpected PR identity or revision");
  check([changed_files, additions, deletions].every((n) => Number.isSafeInteger(n) && n >= 0),
    "invalid PR totals");
  return { id, baseRepoId: base.repo.id, headRepoId: head.repo.id, baseTip: base.sha,
    changed_files, additions, deletions };
}

// Both commands emit NUL-delimited numstat. A local rename has an empty
// path field followed by two paths. Never split a path at a tab or newline.
function totals(bytes) {
  const fields = bytes.toString("latin1").split("\0");
  check(fields.pop() === "", "incomplete numstat");
  let files = 0, added = 0, deleted = 0;
  for (let i = 0; i < fields.length; i++) {
    const row = /^(\d+)\t(\d+)\t/.exec(fields[i]);
    check(row, "binary or invalid numstat");
    if (row[0] === fields[i]) {
      check(fields[i + 1] && fields[i + 2], "incomplete rename");
      i += 2;
    }
    files++;
    added += Number(row[1]);
    deleted += Number(row[2]);
  }
  return [files, added, deleted];
}

function collect(expected) {
  const { host, baseRepo, number, mergeBase, head } = expected;
  const root = read("git", ["rev-parse", "--show-toplevel"]).toString().replace(/\r?\n$/, "");
  read("git", ["merge-base", "--is-ancestor", mergeBase, head]);
  const output = read("git", ["diff", "--numstat", "-z", "--patch", "--full-index", "--no-color",
    "--src-prefix=a/", "--dst-prefix=b/", "--unified=3", "--no-relative", "--no-ext-diff",
    "--no-textconv", "--ignore-submodules=none", "--find-renames", mergeBase, head, "--"]);
  // Git separates the NUL-terminated numstat records from the patch with an extra NUL.
  const end = output.indexOf("\0\0");
  check(end >= 0, "missing local patch");
  const local = output.subarray(0, end + 1);
  const localPatch = output.subarray(end + 2).toString("latin1");
  const get = (endpoint, format) => read("gh", ["api", "--hostname", host, "--method", "GET",
    "-H", `Accept: application/vnd.github${format}`, `repos/${baseRepo}/${endpoint}`]);
  const pull = `pulls/${number}`;
  const metadata = () => snapshot(get(pull, "+json"), expected);
  const before = metadata();
  const diff = get(pull, ".diff");
  const reviewed = get(`compare/${mergeBase}...${head}`, ".diff");
  const after = metadata();
  // git apply skips paths outside its current subdirectory, even in stats mode.
  const stats = (input) => read("git", ["apply", "--numstat", "-z"], { cwd: root, input });
  return { before, after, diff, reviewed, local, localPatch, raw: stats(diff), reviewedRaw: stats(reviewed) };
}

// numstat cannot prove that mode changes or no-newline markers survived.
// In the local unified diff, only headers start with unprefixed "index "
// immediately after LF. Hunk lines carry a space, + or - even for such text.
// Expanding the IDs must recover the entire local patch, including each mode,
// except the text after the second @@ of a hunk header. Git picks that text by
// language settings that GitHub and this repository may not share. Only LF ends
// a line here: content can hold a CR before text like a hunk header.
function matchesLocalPatch(patch, localPatch) {
  const index = /\nindex ([a-f0-9]{4,40})\.\.([a-f0-9]{4,40})(?= |\n)/g;
  const ids = localPatch.matchAll(/\nindex ([a-f0-9]{40})\.\.([a-f0-9]{40})(?= |\n)/g);
  const expanded = patch.replace(index, (_, oldId, newId) => {
    const full = ids.next().value;
    check(full && full[1].startsWith(oldId) && full[2].startsWith(newId), "index differs from local patch");
    return full[0];
  });
  const comparable = (text) => text.replace(/\n(@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@) [^\n]*/g, "\n$1");
  return comparable(expanded) === comparable(localPatch);
}

function verifyPatch(bytes, localPatch) {
  const patch = bytes.toString("latin1");
  check(patch.startsWith("diff --git ") && patch.endsWith("\n")
    && !patch.includes("\0") && !/^(Binary files |GIT binary patch)/m.test(patch),
    "binary or incomplete diff");
  check(matchesLocalPatch(patch, localPatch), "diff does not match the complete local patch");
  return createHash("sha256").update(bytes).digest("hex");
}

function compare({ before, after, diff, reviewed, local, localPatch, raw, reviewedRaw }) {
  check(isDeepStrictEqual(before, after), "PR changed during comparison");
  const expected = [before.changed_files, before.additions, before.deletions];
  for (const stats of [raw, reviewedRaw, local]) {
    check(totals(stats).every((n, i) => n === expected[i]), "diff totals differ");
  }
  return { ...before, sha256: verifyPatch(diff, localPatch), compareSha256: verifyPatch(reviewed, localPatch) };
}

try {
  const expected = target(process.argv.slice(2));
  console.log(JSON.stringify({ ...expected, ...compare(collect(expected)) }));
} catch (error) {
  console.error(`Comparison unconfirmed: ${error.message}`);
  process.exitCode = 1;
}
