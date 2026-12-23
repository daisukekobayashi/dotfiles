// #608, test only. Two independently authorized GitHub tasks in caller order.
// Input facts are checked readbacks (including actor, time, thread ownership,
// Prepare binding and approvals). One material finding, one thread, one fix.
// The caller retains each return value across turns, including uncertain writes.
import { isDeepStrictEqual as same } from "node:util";
import { resolve } from "../../../skills/local/delivery-common/scripts/resolve-tier-procedure.mjs";
import { run } from "./pr-composition.mjs";

export function resume({ first, second }, history, seen, attempt) {
  const state = structuredClone(history);
  const stop = status => ({ ...state, status });

  // The two explicit calls have to carry publication and enforce the same
  // stop as the combined workflow. Neither grants the second task's authority.
  const previous = state.requests;
  let request = first;
  if (first.request === "pr-publish") {
    state.publication = run({ ...first, previous: state.publication }, attempt);
    if (state.publication.result.status !== "reused") return stop("publication");
    // Pass the actual PR checked by publication. Re-entry checks the latest lookup.
    const pr = !previous && Object.hasOwn(first, "afterPush") ? first.afterPush : first.existing;
    request = { request: "github-pr-review-request", provider: "both", pr };
  }
  // The caller recovered the response to this exact send, independently of
  // any later reaction. A reaction alone cannot reconstruct a lost ID.
  const post = seen.originalPost;
  if (previous?.result.codex === "uncertain" && state.attempt?.id && post?.attempt === state.attempt.id &&
      same(post.pr, state.attempt.pr) && same(post.pr, first.existing) && post.comment) {
    previous.result = { ...previous.result, codex: "unacknowledged", comment: post.comment };
    if (previous.progress.reviews) previous.progress.reviews = { ...previous.result };
  }
  state.requests = run({ ...request, previous, receipt: seen.receipt }, (operation, target, data) => {
    if (operation === "codex") state.attempt = { id: first.attempt, pr: target };
    return attempt(operation, target, data);
  });
  if (state.requests.result.status || state.requests.result.pr !== state.attempt?.pr.number) return stop("requests");

  // Delivery has already verified publication and selected a Codex round.
  // Acknowledgement lets the first task finish but only starts this wait.
  const { target, handoff } = second;
  if (!state.trigger || state.trigger.result.status) {
    if (!same(seen.current, target)) return stop("target");
    const call = { request: "github-pr-review-request", provider: "codex", pr: target, handoff };
    state.trigger = run({ ...call, previous: state.trigger, receipt: seen.receipt }, attempt);
    if (state.trigger.result.status) return stop("trigger");
  }
  if (!same(state.trigger.scope.target.pr, target)) return stop("target");
  const result = seen.review;
  if (!state.review) {
    if (!same(seen.current, target) || !same(result?.pr, target) ||
        result.trigger !== state.trigger.result.comment || !result.id || !result.thread) return stop("review");
    state.review = result;
    state.spent = (state.spent ?? 0) + 1;
  }
  if (!same(state.review, result) || !same(result.pr, target)) return stop("evidence");
  if (!Object.hasOwn(state, "fix")) {
    if (!same(seen.current, target)) return stop("target");
    state.fix = attempt("repair", result) ?? null;
  }
  const fixed = { ...target, head: state.fix };
  if (!state.fix || !same(seen.verified, fixed)) return stop("verification");
  if (!state.publicationAttempted) {
    if (!same(seen.current, target)) return stop("target");
    state.publicationAttempted = true;
    attempt("publish", fixed);
    return stop("readback");
  }
  if (!same(seen.current, fixed)) return stop("readback");

  const item = { pr: fixed, thread: result.thread };
  if (!same(seen.thread?.item, item)) return stop("thread");
  // Supplied thread evidence: null clears this check, an ID identifies a
  // disputed decision. Only a new assessment could settle it, outside this replay.
  if (seen.thread.humanObjection === undefined) return stop("thread");
  state.humanObjection ??= seen.thread.humanObjection;
  if (state.humanObjection !== null) return stop("reassess");
  if (!state.reply && !seen.thread.replyId && seen.thread.open === true) {
    state.reply = attempt("reply", item) ?? "unknown";
    return stop("reply");
  }
  if (!state.reply || state.reply === "unknown" || state.reply !== seen.thread.replyId) return stop("reply");
  if (seen.thread.open !== false) {
    if (seen.thread.open !== true) return stop("thread");
    if (!state.resolution || (state.resolution === "failed" && seen.retry === true && !state.retried)) {
      state.retried = !!state.resolution;
      state.resolution = attempt("resolve", item) ?? "unknown";
    }
    return stop("resolution");
  }

  // The caller has checked local coverage again and requires another round.
  // Only the matching review consumed a round. No implicit new trigger.
  if (seen.localHead !== fixed.head) return stop("local review");
  const heads = [target.head, fixed.head];
  const { hostedRounds } = resolve({
    version: 1, head: fixed.head, hostedRoundsSpent: state.spent,
    tiers: heads.map(head => ({ stage: "final", head, tier: "medium", taskDiffSensitive: "none" })),
    rounds: heads.map(head => ({ kind: "full", head, fullReviews: ["change-review", "change-adversarial-review"] })),
    next: null, openMaterialSecurityFindings: 0, userLimits: seen.limits,
  });
  return stop(hostedRounds.remaining ? "request decision" : "round limit");
}
