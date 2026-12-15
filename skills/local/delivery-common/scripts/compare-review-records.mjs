#!/usr/bin/env node
// Local, read-only pilot. See "Compare review records" in completion.md.
import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function run(script, args, input) {
  const file = fileURLToPath(new URL(script, import.meta.url));
  return spawnSync(process.execPath, [file, ...args], { input, encoding: "utf8", timeout: 5000 });
}

function read(file) {
  if (!lstatSync(file).isFile()) throw new Error();
  return new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(file));
}

function one(values) {
  const distinct = new Set(values);
  return distinct.size === 1 ? [...distinct][0] : null;
}

// Each lookup is anchored to the task, never to a path supplied by log text.
function collect(root, tierFile) {
  const dir = realpathSync(root);
  const input = read(tierFile);
  const resolved = run("resolve-tier-procedure.mjs", ["--", "-"], input);
  if (resolved.status !== 0) throw new Error();
  const tier = JSON.parse(input);
  const accounting = JSON.parse(resolved.stdout);
  const state = read(path.join(dir, "state.md"));
  const log = read(path.join(dir, "log.md"));
  const base = one([...state.matchAll(/\bbase\b[^,\n]*?\b([a-f0-9]{40}|[a-f0-9]{64})\b/gi)].map(m => m[1]));
  const gaps = [];
  if (!base) gaps.push("state.md: missing or conflicting base");
  const attempts = new Map();
  const dispositions = new Map();
  for (const [i, line] of log.split(/\r?\n/).entries()) {
    const entry = /^\[([^ ]+) ([^\]]+)\]\s*(.*)$/.exec(line);
    if (!entry) {
      if (/^\[disposition\b/i.test(line)) gaps.push("log.md:" + (i + 1) + " missing disposition ID");
      if (line.trim()) gaps.push("log.md:" + (i + 1) + " unsupported continuation or entry");
      continue;
    }
    const [, type, id, body] = entry;
    if (type.toLowerCase() === "disposition") {
      // Only standalone decisions. Never infer a judgment from narrative.
      const status = /^(?:(R\d+ (?:CR|ADV|SEC)\d+)[: ]+)?(open|reopened|closed)\.?$/i.exec(body);
      const link = status?.[1]?.toUpperCase();
      const prior = dispositions.get(id);
      const conflict = prior?.conflict || (link && prior?.link && link !== prior.link);
      dispositions.set(id, { line: i + 1, status: status?.[2].toLowerCase() ?? null,
        link: link ?? prior?.link, conflict });
      continue;
    }
    const paths = [...body.matchAll(/\b([0-9a-f]{12}-[0-9a-f]{12}\/r([1-9]\d*)-(change-(?:adversarial-|security-)?review)-a([1-9]\d*)\.md)(?![\w-]|\.\w)/g)];
    const receipts = [...body.matchAll(/\bvalid sha256=[a-f0-9]{64} bytes=\d+\b/g)];
    for (const [, relative, round, reviewer, attempt] of paths) {
      if (!attempts.has(relative)) {
        attempts.set(relative, { relative, round: Number(round), reviewer, attempt: Number(attempt), receipts: [] });
      }
      if (paths.length === 1) attempts.get(relative).receipts.push(...receipts.map(m => m[0]));
    }
    if (paths.length > 1 && receipts.length) gaps.push("log.md:" + (i + 1) + " ambiguous receipt");
    if (!paths.length && /r\d+-change-(?:adversarial-|security-)?review-a\d+\.md/.test(body)) {
      gaps.push("log.md:" + (i + 1) + " incomplete report path");
    }
  }

  for (const item of attempts.values()) {
    const { relative, round, reviewer, receipts } = item;
    const record = tier.rounds[round - 1];
    const receipt = one(receipts);
    if (!receipt || !record || !base) {
      item.problem = !record ? "unknown round" : !base ? "unknown base"
        : receipts.length ? "conflicting receipts" : "no receipt";
      continue;
    }
    const focused = record.kind === "focused" && !record.fullReviews.includes(reviewer);
    const expected = focused && reviewer !== "change-security-review" ? tier.rounds[round - 2].head : base;
    const report = path.join(dir, relative);
    const result = run("check-report-handoff.mjs", [
      "--kind", "review", "--reviewer", reviewer, "--base", expected, "--head", record.head,
      "--round", String(round), "--report", report, "--sha256", /sha256=(\w+)/.exec(receipt)[1], "--show",
    ]);
    if (result.status !== 0 || !result.stdout.startsWith(receipt + "\n")) {
      item.problem = "receipt or assignment failed recheck";
      continue;
    }
    item.head = record.head;
    const section = result.stdout.split("\n- Deferred candidates:")[0];
    item.findings = [...section.matchAll(/^  - ((?:CR|ADV|SEC)\d+) \[/gm)].map(m => "R" + round + " " + m[1]);
  }
  return { tier, accounting, state, gaps, attempts: [...attempts.values()], dispositions: [...dispositions.values()] };
}

function compare(value, recorded) {
  return { value, recorded, result: value === null || recorded === null ? "unknown"
    : value === recorded ? "match" : "different" };
}

// Pure replay. Count an assignment once, keep the round and head it covered,
// and distinguish an interrupted handoff from an earlier unsuccessful retry.
export function project({ tier, accounting, state, gaps, attempts, dispositions }) {
  const issues = [...gaps];
  const assignments = new Map();
  for (const item of attempts) {
    const key = item.round + ":" + item.reviewer;
    if (!assignments.has(key)) assignments.set(key, []);
    assignments.get(key).push(item);
  }
  const completed = [];
  for (const [key, group] of assignments) {
    const last = group.toSorted((a, b) => b.attempt - a.attempt)[0];
    if (group.filter(a => !a.problem).length > 1) {
      issues.push(key + " conflicting completed attempts");
    } else if (last.problem) {
      issues.push(key + " " + last.problem);
    } else {
      const { round, head, reviewer, relative, findings } = last;
      completed.push({ round, head, reviewer, report: relative, findings });
    }
  }

  const reviewed = tier.rounds.map((record, index) => {
    const round = index + 1;
    const rows = completed.filter(item => item.round === round);
    const head = one(rows.map(item => item.head));
    if (!head) issues.push("R" + round + " missing or conflicting checked heads");
    for (const reviewer of record.fullReviews) {
      if (!rows.some(row => row.reviewer === reviewer)) issues.push("R" + round + " missing " + reviewer);
    }
    for (const row of rows) {
      if (record.kind === "full" && !record.fullReviews.includes(row.reviewer)) {
        issues.push("R" + round + " " + row.reviewer + " absent from tier fullReviews");
      }
    }
    return { round, kind: record.kind, head: compare(head, record.head) };
  });

  const { localRounds, hostedRounds } = accounting;
  if (hostedRounds.spent) issues.push("hosted output: check reviewed head and thread decisions manually");
  const findings = new Set(completed.flatMap(row => row.findings));
  const unknownLines = [];
  const openLines = [];
  for (const { line, link, status, conflict } of dispositions) {
    if (conflict || !findings.has(link) || dispositions.filter(d => d.link === link).length !== 1) {
      issues.push("log.md:" + line + " missing or conflicting finding reference");
      unknownLines.push(line);
    } else if (!status) {
      issues.push("log.md:" + line + " unclear disposition");
      unknownLines.push(line);
    } else if (status === "open" || status === "reopened") {
      openLines.push(line);
    }
  }
  if (findings.size !== dispositions.length) {
    issues.push("finding and disposition counts differ: check links and repeated findings");
  }
  const total = unknownLines.length || issues.length ? null : openLines.length;
  function count(label, regex) {
    const matches = [...state.matchAll(regex)].map(m => Number(m[1]));
    const value = one(matches);
    if (value === null) issues.push("state.md: " + label + (matches.length ? " conflicting" : " missing or unreadable"));
    return value;
  }
  const open = count("open dispositions", /\bopen (?:finding )?dispositions[ \t]*[:=]?[ \t]*(\d+)(?=[.,;]?(?:\s|$))/gi);
  const local = count("local rounds", /\blocal(?:\/hosted| review)? rounds[ \t]*[:=]?[ \t]*(\d+)(?=\/|[.,;]?(?:\s|$))/gi);
  return {
    reviewed, completed, completedCount: completed.length, issues,
    localRounds, hostedRounds,
    localVsState: compare(localRounds.spent, local),
    openVsState: { confirmedOpen: openLines.length, openLines, unknownLines,
      ...compare(total, open) },
  };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [marker, root, tierFile, ...extra] = process.argv.slice(2);
  if (marker !== "--" || !root || !tierFile || extra.length) {
    console.error("usage: compare-review-records.mjs -- <task-directory> <tier-input.json>");
    process.exitCode = 2;
  } else {
    try {
      console.log(JSON.stringify(project(collect(root, tierFile)), null, 2));
    } catch {
      // The files and tool diagnostics can contain private delivery evidence.
      console.error("Cannot compare: check state.md, log.md and the tier input with resolve-tier-procedure.mjs.");
      process.exitCode = 2;
    }
  }
}
