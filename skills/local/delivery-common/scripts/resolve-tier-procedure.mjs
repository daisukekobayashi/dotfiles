#!/usr/bin/env node
// Resolve the Risk Tier procedure and the local review round count for one
// delivery target from its recorded state.
//
// Usage:
//   node resolve-tier-procedure.mjs -- <state.json>
//   node resolve-tier-procedure.mjs -- -          (read the state from stdin)
//
// The tier ratings, the sensitive path match, and whether a delta is material
// stay the caller's judgment; this script maps what the caller recorded to the
// procedure in references/risk-tier.md#tier-procedure and counts rounds under
// references/local-review.md#repeat-and-advance. It reads only its input.
//
// Input, version 1: one JSON object with exactly these members.
//   version         1
//   head            the full lowercase SHA of the current pinned head, or null
//                   before the first committed snapshot (preflight)
//   tiers           every tier recorded for this target in this delivery,
//                   oldest first, at least one:
//                     {"stage": "tentative", "tier": T, "lowCheck": L}
//                     {"stage": "final", "head": SHA, "tier": T, "lowCheck": L,
//                      "taskDiffSensitive": S}
//                   T is "low", "medium", or "high"; L is "confirmed" or
//                   "not confirmed", required for "low" and omitted otherwise;
//                   S is "matched", "none", or "unknown" for the whole task
//                   diff at that head. With a head, the last entry is a final
//                   entry for it; without one, every entry is tentative.
//   rounds          every local review round started for this target in this
//                   delivery, including resumes and one still in progress,
//                   oldest first:
//                     {"kind": "full" | "focused", "head": SHA,
//                      "fullReviews": [reviewer, ...]}
//                   fullReviews names each reviewer that reviewed the whole
//                   task diff in that round. Each head has a final entry, and
//                   the first round is full.
//   next            null, or the round the caller is about to start on head:
//                     {"kind": "full"}
//                     {"kind": "focused", "deltaSensitive": S,
//                      "fixesMaterialSecurityFinding": true | false}
//   openMaterialSecurityFindings   the count of open material
//                   change-security-review findings, an integer >= 0
//   hostedRoundsSpent  hosted AI review rounds with actual output, an integer
//                   >= 0, or null where the workflow runs none
//   userLimits      {"localReviewRounds": N | null,
//                    "hostedReviewRounds": N | null,
//                    "extraLocalReviewRounds": N, "extraHostedReviewRounds": N}
//                   the limits from the user's own messages, integers >= 0;
//                   a limit applies only when lower than the tier's count, and
//                   the extra rounds are extensions the user approved.
//
// Rules applied:
// - A "low" entry without "lowCheck": "confirmed" counts as "medium".
// - The column is the heaviest tier among all entries; it never lightens.
// - change-security-review is selected when the column is High or any final
//   entry's task diff matched a sensitive path, and stays selected.
// - Round limits count every recorded round against the column's limit, so
//   rounds spent before a rise count toward the heavier column.
// - A selected reviewer without a full review on record owes one, on the
//   current head and within the round in progress when there is one.
// - In a focused round the security reviewer is included when the column is
//   High, the delta matched a sensitive path, or the delta fixes a material
//   security finding.
//
// Output: one JSON object on stdout, version 1, with outcome "resolved" or
// "unknown", the applied column and current tier, the procedure row values,
// the security reviewer state, owed full reviews, local and hosted round
// counts, the next round's reviewers when next is given, and whether open
// security findings block advancing and merging. Each "unknown" value names
// the input to resolve in the "unknown" list.
//
// Exit status:
//   0  resolved
//   2  usage error or invalid input; the reason is on stderr and nothing is
//      printed on stdout
//   3  printed, with at least one "unknown" value; resolve the named inputs
//      and run again instead of guessing
// Any other status, including 1, which node uses for a missing script or an
// uncaught error, means the script could not run.

import { readFileSync } from "node:fs";

const VERSION = 1;
const TIERS = ["low", "medium", "high"];
const SENSITIVE = ["matched", "none", "unknown"];
const REVIEW = "change-review";
const ADVERSARIAL = "change-adversarial-review";
const SECURITY = "change-security-review";
const REVIEWERS = [REVIEW, ADVERSARIAL, SECURITY];
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

const COLUMNS = {
  low: {
    designPreflight: "quick, with its direction and assumptions read back for the user's confirmation",
    localReviewRounds: 3,
    hostedReviewRounds: 1,
    freshHostedRoundOnlyOnMaterialDelta: false,
    mergeAndCleanupConfirmation: "combined",
    recommendedHumanReview: "AI review only",
  },
  medium: {
    designPreflight: "the requested or default mode",
    localReviewRounds: 3,
    hostedReviewRounds: 3,
    freshHostedRoundOnlyOnMaterialDelta: true,
    mergeAndCleanupConfirmation: "separate",
    recommendedHumanReview: "one human reviewer",
  },
  high: {
    designPreflight: "the requested or default mode",
    localReviewRounds: 3,
    hostedReviewRounds: 3,
    freshHostedRoundOnlyOnMaterialDelta: true,
    mergeAndCleanupConfirmation: "separate",
    recommendedHumanReview: "multiple human reviewers",
  },
};

class InputError extends Error {}

function fail(message) {
  throw new InputError(message);
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function members(value, where, required, optional = []) {
  if (!isObject(value)) fail(`${where} must be an object`);
  for (const key of Object.keys(value)) {
    if (!required.includes(key) && !optional.includes(key)) fail(`${where}: unknown member ${JSON.stringify(key)}`);
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) fail(`${where}: missing member ${JSON.stringify(key)}`);
  }
}

function oneOf(value, allowed, where) {
  if (!allowed.includes(value)) fail(`${where} must be one of ${allowed.map((v) => JSON.stringify(v)).join(", ")}`);
  return value;
}

function count(value, where, nullable = false) {
  if (nullable && value === null) return null;
  if (!Number.isSafeInteger(value) || value < 0) fail(`${where} must be an integer >= 0${nullable ? " or null" : ""}`);
  return value;
}

function sha(value, where) {
  if (typeof value !== "string" || !SHA.test(value)) fail(`${where} must be a full lowercase commit SHA`);
  return value;
}

function readTier(entry, where) {
  const final = isObject(entry) && entry.stage === "final";
  const low = isObject(entry) && entry.tier === "low";
  members(entry, where,
    ["stage", "tier", ...(low ? ["lowCheck"] : []), ...(final ? ["head", "taskDiffSensitive"] : [])]);
  oneOf(entry.stage, ["tentative", "final"], `${where}.stage`);
  oneOf(entry.tier, TIERS, `${where}.tier`);
  if (low) oneOf(entry.lowCheck, ["confirmed", "not confirmed"], `${where}.lowCheck`);
  if (!final) return { stage: "tentative", tier: entry.tier, lowCheck: entry.lowCheck };
  sha(entry.head, `${where}.head`);
  oneOf(entry.taskDiffSensitive, SENSITIVE, `${where}.taskDiffSensitive`);
  if (low && entry.lowCheck === "confirmed" && entry.taskDiffSensitive !== "none") {
    fail(`${where}: a confirmed low tier requires taskDiffSensitive "none"`);
  }
  return { stage: "final", head: entry.head, tier: entry.tier, lowCheck: entry.lowCheck, taskDiffSensitive: entry.taskDiffSensitive };
}

function readState(state) {
  members(state, "state",
    ["version", "head", "tiers", "rounds", "next", "openMaterialSecurityFindings", "hostedRoundsSpent", "userLimits"]);
  if (state.version !== VERSION) fail(`state.version must be ${VERSION}`);
  const head = state.head === null ? null : sha(state.head, "state.head");

  if (!Array.isArray(state.tiers) || state.tiers.length === 0) fail("state.tiers must be a non-empty array");
  const tiers = state.tiers.map((entry, index) => readTier(entry, `state.tiers[${index}]`));
  const finals = tiers.filter(({ stage }) => stage === "final");
  if (head === null) {
    if (finals.length) fail("state.tiers: final entries need a current head");
  } else {
    const last = tiers.at(-1);
    if (last.stage !== "final" || last.head !== head) {
      fail("state.tiers: the last entry must be the final tier recorded for state.head");
    }
  }
  const firstFinal = tiers.findIndex(({ stage }) => stage === "final");
  if (firstFinal >= 0 && tiers.slice(firstFinal).some(({ stage }) => stage === "tentative")) {
    fail("state.tiers: a tentative entry follows a final entry");
  }

  if (!Array.isArray(state.rounds)) fail("state.rounds must be an array");
  const rated = new Set(finals.map((entry) => entry.head));
  const rounds = state.rounds.map((round, index) => {
    const where = `state.rounds[${index}]`;
    members(round, where, ["kind", "head", "fullReviews"]);
    oneOf(round.kind, ["full", "focused"], `${where}.kind`);
    sha(round.head, `${where}.head`);
    if (!rated.has(round.head)) fail(`${where}.head has no final tier entry`);
    if (!Array.isArray(round.fullReviews)) fail(`${where}.fullReviews must be an array`);
    round.fullReviews.forEach((name, at) => oneOf(name, REVIEWERS, `${where}.fullReviews[${at}]`));
    if (new Set(round.fullReviews).size !== round.fullReviews.length) fail(`${where}.fullReviews repeats a reviewer`);
    return { kind: round.kind, head: round.head, fullReviews: [...round.fullReviews] };
  });
  if (rounds.length && rounds[0].kind !== "full") fail("state.rounds: the first round must be full");
  if (rounds.length && head === null) fail("state.rounds: rounds need a current head");

  let next = null;
  if (state.next !== null) {
    const kind = isObject(state.next) ? state.next.kind : undefined;
    members(state.next, "state.next", kind === "focused"
      ? ["kind", "deltaSensitive", "fixesMaterialSecurityFinding"]
      : ["kind"]);
    oneOf(kind, ["full", "focused"], "state.next.kind");
    if (head === null) fail("state.next needs a current head");
    if (kind === "focused") {
      if (!rounds.some((round) => round.kind === "full")) fail("state.next: a focused round needs a full review first");
      oneOf(state.next.deltaSensitive, SENSITIVE, "state.next.deltaSensitive");
      if (typeof state.next.fixesMaterialSecurityFinding !== "boolean") {
        fail("state.next.fixesMaterialSecurityFinding must be true or false");
      }
    }
    next = { ...state.next };
  }

  const openMaterialSecurityFindings = count(state.openMaterialSecurityFindings, "state.openMaterialSecurityFindings");
  const hostedRoundsSpent = count(state.hostedRoundsSpent, "state.hostedRoundsSpent", true);
  members(state.userLimits, "state.userLimits",
    ["localReviewRounds", "hostedReviewRounds", "extraLocalReviewRounds", "extraHostedReviewRounds"]);
  const userLimits = {
    localReviewRounds: count(state.userLimits.localReviewRounds, "state.userLimits.localReviewRounds", true),
    hostedReviewRounds: count(state.userLimits.hostedReviewRounds, "state.userLimits.hostedReviewRounds", true),
    extraLocalReviewRounds: count(state.userLimits.extraLocalReviewRounds, "state.userLimits.extraLocalReviewRounds"),
    extraHostedReviewRounds: count(state.userLimits.extraHostedReviewRounds, "state.userLimits.extraHostedReviewRounds"),
  };
  return { head, tiers, finals, rounds, next, openMaterialSecurityFindings, hostedRoundsSpent, userLimits };
}

const applied = ({ tier, lowCheck }) => (tier === "low" && lowCheck !== "confirmed" ? "medium" : tier);
const heavier = (a, b) => (TIERS.indexOf(a) >= TIERS.indexOf(b) ? a : b);

function limitOf(tierCount, userLimit, extra) {
  return (userLimit !== null && userLimit < tierCount ? userLimit : tierCount) + extra;
}

function resolve(input) {
  const state = readState(input);
  const unknown = [];
  const notes = [];

  state.tiers.forEach((entry, index) => {
    if (entry.tier === "low" && entry.lowCheck !== "confirmed") {
      notes.push(`tiers[${index}]: low without a confirmed Low check counts as medium`);
    }
  });
  const column = state.tiers.map(applied).reduce(heavier);
  const currentTier = applied(state.tiers.at(-1));
  const row = COLUMNS[column];

  let security;
  if (column === "high" || state.finals.some((entry) => entry.taskDiffSensitive === "matched")) {
    security = "selected";
  } else if (state.finals.some((entry) => entry.taskDiffSensitive === "unknown")) {
    security = "unknown";
    unknown.push("securityReviewer: a recorded taskDiffSensitive is unknown");
  } else {
    security = "not selected";
  }

  const localReviewers = [REVIEW];
  if (column !== "low") localReviewers.push(ADVERSARIAL);
  if (security === "selected") localReviewers.push(SECURITY);

  const reviewedFull = new Set(state.rounds.flatMap((round) => round.fullReviews));
  const owedFullReviews = state.head === null ? [] : localReviewers.filter((name) => !reviewedFull.has(name));

  const localLimit = limitOf(row.localReviewRounds, state.userLimits.localReviewRounds, state.userLimits.extraLocalReviewRounds);
  const localRounds = {
    spent: state.rounds.length,
    limit: localLimit,
    remaining: Math.max(0, localLimit - state.rounds.length),
  };
  const hostedLimit = limitOf(row.hostedReviewRounds, state.userLimits.hostedReviewRounds, state.userLimits.extraHostedReviewRounds);
  const hostedRounds = {
    spent: state.hostedRoundsSpent,
    limit: hostedLimit,
    remaining: state.hostedRoundsSpent === null ? null : Math.max(0, hostedLimit - state.hostedRoundsSpent),
  };

  let next = null;
  if (state.next) {
    const allowed = localRounds.remaining > 0;
    if (state.next.kind === "full") {
      next = { kind: "full", allowed, fullReviewers: [...localReviewers], focusedReviewers: [], securityInFocus: null };
      if (security === "unknown") unknown.push("next.fullReviewers: whether change-security-review is selected");
    } else {
      const owed = new Set(owedFullReviews);
      let securityInFocus;
      if (security === "not selected" || owed.has(SECURITY)) {
        securityInFocus = "not included";
      } else if (security === "unknown") {
        securityInFocus = "unknown";
      } else if (column === "high" || state.next.deltaSensitive === "matched" || state.next.fixesMaterialSecurityFinding) {
        securityInFocus = "included";
      } else if (state.next.deltaSensitive === "unknown") {
        securityInFocus = "unknown";
      } else {
        securityInFocus = "not included";
      }
      if (securityInFocus === "unknown") unknown.push("next.securityInFocus: resolve the unknown sensitive path match");
      next = {
        kind: "focused",
        allowed,
        fullReviewers: [...owedFullReviews],
        // The caller picks those whose area of coverage the changes affect.
        focusedReviewers: [REVIEW, ADVERSARIAL].filter((name) => localReviewers.includes(name) && !owed.has(name)),
        securityInFocus,
      };
    }
  }

  return {
    version: VERSION,
    outcome: unknown.length ? "unknown" : "resolved",
    unknown,
    notes,
    column,
    currentTier,
    procedure: {
      designPreflight: row.designPreflight,
      localReviewers,
      localReviewRounds: row.localReviewRounds,
      hostedReviewRounds: row.hostedReviewRounds,
      freshHostedRoundOnlyOnMaterialDelta: row.freshHostedRoundOnlyOnMaterialDelta,
      mergeAndCleanupConfirmation: row.mergeAndCleanupConfirmation,
      recommendedHumanReview: row.recommendedHumanReview,
    },
    securityReviewer: security,
    owedFullReviews,
    localRounds,
    hostedRounds,
    next,
    securityFindingsBlockAdvanceAndMerge: state.openMaterialSecurityFindings > 0,
  };
}

function main(args) {
  const [marker, file, ...rest] = args;
  if (marker !== "--" || file === undefined || rest.length) {
    process.stderr.write("usage: resolve-tier-procedure.mjs -- <state.json | ->\n");
    return 2;
  }
  let input;
  try {
    input = JSON.parse(readFileSync(file === "-" ? 0 : file, "utf8"));
  } catch (error) {
    process.stderr.write(`resolve-tier-procedure: cannot read state: ${error.message}\n`);
    return 2;
  }
  let result;
  try {
    result = resolve(input);
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    process.stderr.write(`resolve-tier-procedure: ${error.message}\n`);
    return 2;
  }
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return result.outcome === "unknown" ? 3 : 0;
}

process.exitCode = main(process.argv.slice(2));
