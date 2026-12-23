// Study only. Canonical local observations and an in-memory service.
// Reports and receipts are normalized by the caller after verification.
import { isDeepStrictEqual as same } from "node:util";

// The study covers github.com forks and same-repository Azure publication.
function compatible(repo, headRepo) {
  return repo === headRepo || (repo.startsWith("github.com/") && headRepo.startsWith("github.com/"));
}

export function resolve(input, attempt) {
  const { request, remotes, inherited, defaults, available, pr, saved } = input;
  const candidates = new Set(remotes);
  if (!candidates.size) return "missing";
  if (request && !candidates.has(request)) return "conflict";
  if (!request && candidates.size > 1) return "ask";
  const repo = request ?? remotes[0];
  if ((inherited && inherited !== repo) || (defaults && defaults !== repo)) return "conflict";
  if (!available.includes(repo)) return "unavailable";

  if (input.call === "followUp") {
    // A focused normal review compares against the preceding reviewed head.
    const { previousHead, head, report } = input;
    if (!previousHead || !head || !report) return "missing";
    return same(report, { repo, base: previousHead, head }) ? "retain" : "conflict";
  }

  if (input.call === "review") {
    const current = attempt("read", { repo, pr });
    if (!current) return "missing";
    if (current.repo !== repo || current.pr !== pr) return "conflict";
    if (!current.head || !current.base || !current.headRepo || !current.source || !current.destination) return "missing";
    if (!compatible(repo, current.headRepo)) return "conflict";
    if (same(saved, current)) return "retain";
    attempt("diff", current);
    return saved ? "replace" : "fresh";
  }

  const { handoff, grant, branch } = input;
  const target = handoff?.target;
  if (input.call !== "create" || handoff?.prior !== "absent" || !target?.repo ||
    !target.headRepo || !target.head || !target.source || !target.destination) return "incomplete";
  // The push decision is a separate observation from the selected base.
  if (target.repo !== repo || target.source !== branch || target.headRepo !== input.pushedTo ||
    !candidates.has(target.headRepo) || !compatible(repo, target.headRepo)) return "conflict";
  const operation = { action: "create", target };
  if (!same(grant, operation)) return "no grant";
  const resuming = "intent" in input;
  if (resuming && !same(input.intent, operation)) return "conflict";
  const published = () => attempt("tip", { repo: target.headRepo, ref: branch });
  if (published() !== target.head) return "stale";
  if (resuming) {
    // An earlier absence cannot justify another create after a lost response.
    const receipt = attempt("receipt", operation);
    return Number.isSafeInteger(receipt?.pr) && receipt.pr > 0 && same(receipt.operation, operation)
      ? "recovered" : "reconcile";
  }
  if (attempt("lookup", { repo, headRepo: target.headRepo, source: branch }) !== "absent")
    return "reconcile";
  // Local target and grant are fixed inputs. The published ref can move during lookup.
  if (published() !== target.head) return "stale";
  attempt("create", target);
  return "attempted";
}
