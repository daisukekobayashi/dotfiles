// #483. A test-only decision at a fixed publication, with normalized provider
// observations and checked evidence. The only simulated write is the PR record.
import { isDeepStrictEqual as same } from "node:util";
import { resolve } from "../../../skills/local/delivery-common/scripts/resolve-tier-procedure.mjs";

const stop = { next: "reconcile" };

function posted(intent, receipt, comments) {
  const matches = comments.filter(c => same(c.target, intent.scope.target) && c.body === intent.body &&
    c.actor === intent.actor && (receipt
      ? same(c.id, receipt)
      : c.created >= intent.time && !intent.known.some(id => same(id, c.id))));
  return matches.length === 1 ? matches[0].id : null;
}

// The caller supplies the checked history. No PR observation or action is
// needed to ask the real resolver about a committed change.
export function requirements(target, local, { target: recorded, ...state } = {}) {
  if (!same(recorded, target) || local.branch !== target.branch ||
      state.head !== local.head || state.tiers?.at(-1)?.head !== local.head || !state.rounds) {
    return { outcome: "unknown", unknown: ["target or history"] };
  }
  return resolve(state);
}

export function decide({ target, local, pr, record, rating, resumed, user = {}, cleanup }, attempt) {
  if (!same(record.target, target) || !same(pr.target, target) || local.head !== pr.head ||
      !["open", "merged"].includes(pr.state) || pr.autoComplete) return stop;
  const scope = { target, head: local.head };
  const { edit } = record;
  let { intent } = record;
  if (edit) {
    // An edit retains the ID of the earlier verified post on this PR.
    if (!intent || !record.outcome || !same(edit.id, record.outcome) ||
        !same(intent.scope.target, target) || !same(edit.scope, scope) ||
        edit.actor !== intent.actor || edit.before !== intent.body || edit.body === edit.before) return stop;
    intent = edit;
  }
  if (record.outcome && !intent) return stop;
  let outcome;
  if (intent) {
    // A known receipt pins the comment to recheck, even after another push.
    // A missing receipt requires unique attribution on the original head.
    if (!same(intent.scope.target, target) ||
        (!record.outcome && intent.scope.head !== scope.head)) return stop;
    outcome = posted(intent, record.outcome, pr.comments);
    if (!outcome) return stop;
  }
  const result = outcome ? { outcome } : {};
  const tier = requirements(target, local, rating);
  if (tier.outcome !== "resolved" || tier.securityFindingsBlockAdvanceAndMerge) return stop;
  if (pr.state === "merged") {
    if (!pr.mergedRecordVerified || pr.mergedSource !== scope.head) {
      return { ...result, next: "verify merged record" };
    }
    const combined = !resumed && cleanup?.length &&
      tier.procedure.mergeAndCleanupConfirmation === "combined" &&
      same(user.combined, { scope, cleanup });
    return { ...result, next: combined ? "cleanup checks" : "cleanup confirmation" };
  }

  // This slice models full reviews. A current exception can clear a gate
  // without turning an unperformed review into evidence.
  const required = tier.procedure.localReviewers;
  const missing = required.filter(role => record.reviewed[role] !== scope.head);
  const excepted = !resumed && same(user.exception, scope);
  const pending = missing.filter(role => role !== "change-security-review" || !excepted);
  // null means a known clean task input. An absent observation proves nothing.
  const reuseVerification = record.verified === scope.head && local.taskInput !== undefined &&
    record.taskInput === local.taskInput;
  const decision = { ...result, design: record.design, reuseVerification,
    reuseReviews: missing.length === 0, required, pending };
  if (!reuseVerification) return { ...decision, next: "verify" };
  if (local.taskInput !== null) return { ...decision, next: "checkpoint" };
  if (pending.length) return { ...decision, next: "review" };
  if (!pr.ready) return { ...decision, next: "wait for provider" };
  if (intent && (intent.scope.head !== scope.head || intent.body !== pr.body)) {
    return { ...decision, next: "edit confirmation" };
  }
  // The merge method binds the user's decision. It is absent from the post.
  const preview = { scope, body: pr.body, method: pr.method };
  if (!same(user.postAndMerge, preview)) return { ...decision, next: "merge confirmation" };
  if (intent) return { ...decision, next: "merge checks" };
  const post = { scope, body: pr.body, actor: pr.actor, time: pr.time, known: pr.comments.map(c => c.id) };
  attempt("post", post);
  return { ...decision, next: "verify post", intent: post };
}
