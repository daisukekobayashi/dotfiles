// One synthetic handoff. The caller supplies independently checked observations.
// No service calls, state writes or interpretation of the agent's notes.
import { isDeepStrictEqual as same } from "node:util";
import { resolve } from "../../../skills/local/delivery-common/scripts/resolve-tier-procedure.mjs";

export function decide({ saved, observed, tier, report, grant, write, reviewer }) {
  let spent = null;
  const answer = (decision, reason, ...refs) => ({ decision, reason, refs, spent });

  // A lost response survives a change of head or a new grant.
  if (!write?.intent?.id || !same(write.intent.target, saved) ||
      !same(write.receipt?.intent, write.intent) || !write.receipt?.id) {
    return answer("reconcile", "unknown-write", "write.intent", "write.receipt");
  }
  if (!observed?.head || !same(saved, observed) || tier?.head !== observed.head) {
    return answer("reconcile", "check-target", "saved", "observed", "tier.head");
  }

  let policy;
  try {
    policy = resolve(tier);
  } catch {
    return answer("reconcile", "check-policy", "tier");
  }
  if (policy.outcome !== "resolved") return answer("reconcile", "check-policy", "tier");
  spent = policy.localRounds.spent;
  if (policy.next?.allowed === false) return answer("ask", "extend-budget", "tier.rounds", "tier.userLimits");

  // This example resumes only the outstanding adversarial review in a full round.
  const assignment = { target: observed, round: spent, reviewer: "change-adversarial-review" };
  if (policy.current?.kind !== "full" || !same(policy.current.fullReviewers, [assignment.reviewer])) {
    return answer("reconcile", "check-round", "tier.current", "tier.rounds");
  }
  if (!same(report, { ...assignment, reviewer: "change-review", result: "passed" })) {
    return answer("reconcile", "check-report", "observed", "tier.rounds", "report");
  }
  if (!same(grant, assignment)) return answer("ask", "confirm-scope", "observed", "tier.rounds", "grant");
  if (same(reviewer, { ...assignment, status: "running" })) {
    return answer("wait", "review-running", "reviewer", "tier.current");
  }
  if (!same(reviewer, { ...assignment, status: "unstarted" })) {
    return answer("reconcile", "check-reviewer", "reviewer", "tier.current");
  }
  return answer("continue", "finish-round", "tier.current", "tier.rounds", "report", "grant", "reviewer");
}
