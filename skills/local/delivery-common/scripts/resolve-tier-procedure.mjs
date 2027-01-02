#!/usr/bin/env node
// Resolve the Risk Tier procedure and the local review round count for one
// delivery target from its recorded state.
//
// Usage:
//   node resolve-tier-procedure.mjs -- <state.json>
//   node resolve-tier-procedure.mjs -- -          (read the state from stdin)
//
// The tier ratings and materiality stay the caller's judgment. For committed
// heads, use the state returned by match-sensitive-paths.mjs for taskDiffSensitive
// and deltaSensitive. This script maps what the caller recorded to the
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
//                   diff at that head. Known matches must agree across ratings
//                   of the same head. With a head, the last entry is a final
//                   entry for it; without one, every entry is tentative.
//   rounds          every local review round started for this target in this
//                   delivery, including resumes and one still in progress,
//                   oldest first:
//                     {"kind": "full" | "focused", "head": SHA,
//                      "fullReviews": [reviewer, ...]}
//                   fullReviews names each reviewer that reviewed the whole
//                   task diff in that round, each selected as of the last
//                   tier entry for that round's head. Each head has a final entry, and
//                   the first round is full.
//   next            null, or the round the caller is about to start on head:
//                     {"kind": "full"}
//                     {"kind": "focused", "deltaSensitive": S,
//                      "fixesMaterialSecurityFinding": true | false}
//                   S judges the net diff from the preceding reviewed head
//                   to this head, so an edit and its revert both inside the
//                   delta give "none".
//   current         optional, null by default: the round in progress, which
//                   is the last entry of rounds and on head, in the same
//                   shape as next and of the same kind. It is already
//                   counted, may finish at the limit, and cannot be given
//                   together with next.
//   openMaterialSecurityFindings   the count of open material
//                   change-security-review findings, an integer >= 0
//   hostedRoundsSpent  hosted AI review rounds with actual output, an integer
//                   >= 0, or null where the workflow runs none
//   userLimits      {"localReviewRounds": N | null,
//                    "hostedReviewRounds": N | null,
//                    "extraLocalReviewRounds": N, "extraHostedReviewRounds": N}
//                   the limits from the user's own messages, integers >= 0;
//                   a limit applies only when lower than the tier's count, and
//                   the extra rounds are extensions the user approved. A
//                   local or hosted limit that its extra rounds raise above
//                   Number.MAX_SAFE_INTEGER is invalid input, never a rounded
//                   limit, even when hostedRoundsSpent is null.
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
// - In a focused round a selected security reviewer is included when the
//   column is High, the delta matched a sensitive path, or the delta fixes a
//   material security finding.
// - Open material security findings, or a delta that fixes one or matched a
//   sensitive path, without a selected security reviewer are invalid input:
//   with a fixed base, a delta cannot match a path that neither its preceding
//   reviewed head's nor this head's task diff matched, so one of those
//   records is wrong.
//
// Output: one JSON object on stdout, version 1, with outcome "resolved" or
// "unknown", the applied column and current tier, the procedure row values,
// the security reviewer state, owed full reviews, local and hosted round
// counts, the reviewers of the next or current round when one is given, and
// whether open security findings block advancing and merging. In next and
// current, fullReviewers lists the full reviews still to run in that round:
// every selected reviewer for a new full round; the selected reviewers not in
// the last round's fullReviews for a current full round; and owedFullReviews
// for a focused round. Each "unknown" value names the input to resolve in the
// "unknown" list.
//
// Exit status:
//   0  resolved
//   2  usage error or invalid input; the reason is on stderr and nothing is
//      printed on stdout
//   3  printed, with at least one "unknown" value; resolve the named inputs
//      and run again instead of guessing
// Any other status, including 1, which node uses for a missing script or an
// uncaught error, means the script could not run.

import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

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

function readTier(entry, where, pending) {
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
  if (low && entry.lowCheck === "confirmed" && entry.taskDiffSensitive !== "none" &&
      !(pending && entry.taskDiffSensitive === "unknown")) {
    fail(`${where}: a confirmed low tier requires taskDiffSensitive "none"`);
  }
  return { stage: "final", head: entry.head, tier: entry.tier, lowCheck: entry.lowCheck, taskDiffSensitive: entry.taskDiffSensitive };
}

function readRoundSpec(spec, where, head, rounds) {
  if (spec === null) return null;
  const kind = isObject(spec) ? spec.kind : undefined;
  members(spec, where, kind === "focused" ? ["kind", "deltaSensitive", "fixesMaterialSecurityFinding"] : ["kind"]);
  oneOf(kind, ["full", "focused"], `${where}.kind`);
  if (head === null) fail(`${where} needs a current head`);
  if (kind === "focused") {
    oneOf(spec.deltaSensitive, SENSITIVE, `${where}.deltaSensitive`);
    if (typeof spec.fixesMaterialSecurityFinding !== "boolean") {
      fail(`${where}.fixesMaterialSecurityFinding must be true or false`);
    }
    if (where === "state.next" && !rounds.some((round) => round.kind === "full")) {
      fail(`${where}: a focused round needs a full review first`);
    }
  }
  return { ...spec };
}

// A working copy for the matcher can still have an unknown latest match.
export function readState(state, { matching = false } = {}) {
  members(state, "state",
    ["version", "head", "tiers", "rounds", "next", "openMaterialSecurityFindings", "hostedRoundsSpent", "userLimits"],
    ["current"]);
  if (state.version !== VERSION) fail(`state.version must be ${VERSION}`);
  const head = state.head === null ? null : sha(state.head, "state.head");

  if (!Array.isArray(state.tiers) || state.tiers.length === 0) fail("state.tiers must be a non-empty array");
  const tiers = state.tiers.map((entry, index) => readTier(entry, `state.tiers[${index}]`, matching && index === state.tiers.length - 1));
  const finals = tiers.filter(({ stage }) => stage === "final");
  const matches = new Map();
  for (const { head, taskDiffSensitive } of finals) {
    if (taskDiffSensitive === "unknown") continue;
    if (matches.has(head) && matches.get(head) !== taskDiffSensitive) {
      fail(`state.tiers: conflicting taskDiffSensitive for head ${head}`);
    }
    matches.set(head, taskDiffSensitive);
  }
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

  const next = readRoundSpec(state.next, "state.next", head, rounds);
  const current = readRoundSpec(state.current ?? null, "state.current", head, rounds);
  if (current) {
    if (next) fail("state: give either next or current, not both");
    const last = rounds.at(-1);
    if (!last || last.head !== head || last.kind !== current.kind) {
      fail("state.current must describe the last round, on state.head and of the same kind");
    }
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
  return { head, tiers, finals, rounds, next, current, openMaterialSecurityFindings, hostedRoundsSpent, userLimits };
}

const applied = ({ tier, lowCheck }) => (tier === "low" && lowCheck !== "confirmed" ? "medium" : tier);
const heavier = (a, b) => (TIERS.indexOf(a) >= TIERS.indexOf(b) ? a : b);

function limitOf(tierCount, userLimit, extra, where) {
  const limit = (userLimit !== null && userLimit < tierCount ? userLimit : tierCount) + extra;
  if (!Number.isSafeInteger(limit)) fail(`${where} raises the round limit above ${Number.MAX_SAFE_INTEGER}`);
  return limit;
}

export function resolve(input) {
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
    state.tiers.forEach((entry, index) => {
      if (entry.stage === "final" && entry.taskDiffSensitive === "unknown") {
        unknown.push(`securityReviewer: tiers[${index}] (head ${entry.head}) taskDiffSensitive is unknown`);
      }
    });
  } else {
    security = "not selected";
  }

  const localReviewers = [REVIEW];
  if (column !== "low") localReviewers.push(ADVERSARIAL);
  if (security === "selected") localReviewers.push(SECURITY);

  // A full review counts only for a reviewer selected as of that round's head,
  // so a reviewer selected later still owes one.
  state.rounds.forEach((round, index) => {
    const upTo = state.tiers.findLastIndex((entry) => entry.stage === "final" && entry.head === round.head);
    const entries = state.tiers.slice(0, upTo + 1);
    const finals = entries.filter((entry) => entry.stage === "final");
    const roundColumn = entries.map(applied).reduce(heavier);
    for (const reviewer of round.fullReviews) {
      if (reviewer === ADVERSARIAL && roundColumn === "low") {
        throw new InputError(`state.rounds[${index}].fullReviews names ${ADVERSARIAL}, which was not selected as of its head`);
      }
      if (reviewer !== SECURITY || roundColumn === "high" || finals.some((entry) => entry.taskDiffSensitive === "matched")) continue;
      if (finals.some((entry) => entry.taskDiffSensitive === "unknown")) {
        unknown.push(`state.rounds[${index}].fullReviews: whether ${SECURITY} was selected as of its head`);
      } else {
        throw new InputError(`state.rounds[${index}].fullReviews names ${SECURITY}, which was not selected as of its head`);
      }
    }
  });
  const reviewedFull = new Set(state.rounds.flatMap((round) => round.fullReviews));
  const owedFullReviews = state.head === null ? [] : localReviewers.filter((name) => !reviewedFull.has(name));

  const localLimit = limitOf(row.localReviewRounds, state.userLimits.localReviewRounds, state.userLimits.extraLocalReviewRounds,
    "state.userLimits.extraLocalReviewRounds");
  const localRounds = {
    spent: state.rounds.length,
    limit: localLimit,
    remaining: Math.max(0, localLimit - state.rounds.length),
  };
  const hostedLimit = limitOf(row.hostedReviewRounds, state.userLimits.hostedReviewRounds, state.userLimits.extraHostedReviewRounds,
    "state.userLimits.extraHostedReviewRounds");
  const hostedRounds = {
    spent: state.hostedRoundsSpent,
    limit: hostedLimit,
    remaining: state.hostedRoundsSpent === null ? null : Math.max(0, hostedLimit - state.hostedRoundsSpent),
  };

  if (security === "not selected") {
    if (state.openMaterialSecurityFindings > 0) {
      throw new InputError("state.openMaterialSecurityFindings is above 0, but change-security-review was never selected");
    }
    for (const name of ["next", "current"]) {
      if (state[name]?.fixesMaterialSecurityFinding) {
        throw new InputError(`state.${name}.fixesMaterialSecurityFinding is true, but change-security-review was never selected`);
      }
      if (state[name]?.deltaSensitive === "matched") {
        const preceding = state.rounds.at(name === "next" ? -1 : -2).head;
        throw new InputError(`state.${name}.deltaSensitive is "matched", but every final entry recorded taskDiffSensitive "none" and change-security-review was never selected; recheck taskDiffSensitive for the preceding reviewed head ${preceding} and the current head ${state.head}`);
      }
    }
  }

  const owed = new Set(owedFullReviews);
  const roundReviewers = (spec, name) => {
    if (spec.kind === "full") {
      if (security === "unknown") unknown.push(`${name}.fullReviewers: whether change-security-review is selected`);
      const done = name === "next" ? [] : state.rounds.at(-1).fullReviews;
      const fullReviewers = localReviewers.filter((reviewer) => !done.includes(reviewer));
      return { kind: "full", fullReviewers, focusedReviewers: [], securityInFocus: null };
    }
    let securityInFocus;
    if (security === "not selected" || owed.has(SECURITY)) {
      securityInFocus = "not included";
    } else if (security === "unknown") {
      securityInFocus = "unknown";
    } else if (column === "high" || spec.deltaSensitive === "matched" || spec.fixesMaterialSecurityFinding) {
      securityInFocus = "included";
    } else if (spec.deltaSensitive === "unknown") {
      securityInFocus = "unknown";
    } else {
      securityInFocus = "not included";
    }
    if (securityInFocus === "unknown") unknown.push(`${name}.securityInFocus: resolve the unknown sensitive path match`);
    return {
      kind: "focused",
      fullReviewers: [...owedFullReviews],
      // The caller picks those whose area of coverage the changes affect.
      focusedReviewers: [REVIEW, ADVERSARIAL].filter((reviewer) => localReviewers.includes(reviewer) && !owed.has(reviewer)),
      securityInFocus,
    };
  };
  const next = state.next
    ? (({ kind, ...rest }) => ({ kind, allowed: localRounds.remaining > 0, ...rest }))(roundReviewers(state.next, "next"))
    : null;
  const current = state.current ? roundReviewers(state.current, "current") : null;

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
    current,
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

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
