// Test-only candidate for #482. Inputs are resolved facts. An absent handoff
// denotes a direct, explicit request. No service, filesystem or delivery state.
//
// Compare with: node --test --test-name-pattern="PR pilot" setup/test/skills-wiring-pr.test.mjs
// All eight #478 traces match, including ordered attempts and stop results.
// Share the exact grant check, verification before publication and preservation
// of prior outcomes. Keep GitHub fork identity, approved image selection and
// review acknowledgements separate from Azure's missing Work Item links.
// The extra cases have independent expectations, not historical traces.
// The pilot takes review responses and image metadata as simulated inputs.
// It cannot show how an agent interprets instructions, verify actual uploads
// or test persistence across crashes. To roll back, remove this fixture, its
// imports and the PR pilot cases in skills-wiring-pr.test.mjs and publication
// cases using publish in skills-wiring-delivery-recovery.test.mjs.
// No profiles or shared replay cases change.
import { createHash } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";

const combined = "github-pr-publish-and-ai-review-request";
const cycle = "github-pr-codex-review-cycle";
const delivery = "task-delivery";
const review = "github-pr-review-request";
const blocked = { status: "blocked" };
const uncertain = operation => ({ status: "uncertain", operation });

export const callers = {
  "pr-create": ["pr-publish"],
  "pr-publish": [cycle, combined, delivery],
  [combined]: [],
  [review]: [cycle, combined],
};

function matchesSource(pr, target) {
  // The baseline uses a compact same-repository target. A failed explicit
  // lookup (null) must not fall back to the base repository.
  const source = pr && Object.hasOwn(pr, "headRepo") ? pr.headRepo : pr?.repo;
  return pr?.number > 0 && pr.repo === target.repo && pr.branch === target.branch &&
    pr.base === target.base &&
    source?.toLowerCase() === (target.headRepo ?? target.repo).toLowerCase();
}

function matches(pr, target) {
  return matchesSource(pr, target) && pr.head === target.head;
}

function approved(selection, digest, approvals, target) {
  return selection?.images?.length > 0 && same(selection.target, target) &&
    new Set(selection.images.map(image => image.role)).size === selection.images.length &&
    createHash("sha256").update(JSON.stringify(selection)).digest("hex") === digest &&
    selection.images.every(image => typeof image.role === "string" && /^(Before|After|Screenshot) [1-9]\d*$/.test(image.role) &&
      approvals?.some(a => a.approved === true && same(a.image, image) && same(a.target, target)));
}

function authorizedLinks({ workItems = [], allowedLinks = [] }) {
  return [...new Set(workItems)].filter(id => allowedLinks.includes(id));
}

// A missing reply to one link leaves later calls unattempted. Links supplied
// with creation, in contrast, were all sent together. Never credit a link
// supplied elsewhere to a call this invocation did not make. Keep the last
// PR snapshot separate from prior confirmations and successful responses.
function linkProgress(pr, progress) {
  const { links: ids, confirmed = [], unattempted = [] } = progress;
  const observed = ids.filter(id => pr.links?.includes(id));
  const sentOrPresent = ids.filter(id => !unattempted.includes(id));
  const known = sentOrPresent.filter(id => confirmed.includes(id) || observed.includes(id));
  progress.confirmed = known;
  const unknown = sentOrPresent.filter(id => !known.includes(id));
  if (unattempted.length || observed.length !== ids.length) {
    return { ...uncertain("link"), pr: pr.number, confirmed: known, unknown, unattempted, observed };
  }
  return pr;
}

function imageProgress(pr, progress) {
  // Until creation is attempted or images appear, an empty PR is plain
  // reuse. An empty history after either event means no confirmed images yet.
  if (progress.images === undefined && !pr.images?.length) return pr;
  const { expected, images: prior = [] } = progress;
  const observed = expected.filter(image => pr.images?.some(found => same(found, image)));
  const images = expected.filter(image => observed.includes(image) || prior.some(found => same(found, image)));
  progress.images = images;
  if (same(pr.images, expected)) return pr;
  const unknownRoles = expected.filter(image => !images.includes(image)).map(image => image.role);
  const missingRoles = images.filter(image => !observed.includes(image)).map(image => image.role);
  return { ...uncertain("create"), pr: pr.number, images, unknownRoles,
    ...(missingRoles.length ? { missingRoles } : {}) };
}

function create(input, target, attempt, azure, progress) {
  const { existing, selection, digest, approvals } = input;
  const links = azure ? authorizedLinks(input) : [];
  const attaching = input.handoff?.caller === delivery && (selection || digest || approvals);
  if (attaching && (azure || !approved(selection, digest, approvals, target))) return blocked;
  if (attaching) progress.expected = selection.images;
  if (links.length) progress.links = links;
  if (existing) {
    if (!matches(existing, target)) return blocked;
    if (progress.expected) return imageProgress(existing, progress);
    if (azure) {
      if (!Array.isArray(existing.links)) return blocked;
      const missing = links.filter(id => !existing.links.includes(id));
      for (const [index, id] of missing.entries()) {
        if (attempt("link", { pr: existing.number, target, id }) !== true) {
          progress.confirmed = missing.slice(0, index);
          progress.unattempted = missing.slice(index + 1);
          return linkProgress(existing, progress);
        }
      }
      progress.confirmed = links;
    }
    return existing;
  }

  let destination = target;
  if (azure && links.length) destination = { ...target, links };
  if (attaching) {
    progress.images = [];
    destination = { ...target, images: selection.images };
  }
  const pr = attempt("create", destination);
  if (!matches(pr, target)) return uncertain("create");
  if (progress.expected) return imageProgress(pr, progress);
  if (progress.links) return linkProgress(pr, progress);
  return pr;
}

function confirmedReviews(result, provider = "both") {
  return result.pr && (provider === "codex" || result.copilot === "requested") &&
    (provider === "copilot" || (result.comment && result.codex === "acknowledged"));
}

function requestReviews(pr, provider, attempt) {
  if (!pr?.number || !["copilot", "codex", "both"].includes(provider)) return blocked;
  const result = { pr: pr.number };
  if (provider !== "codex") {
    result.copilot = attempt("copilot", pr) ?? "uncertain";
  }
  if (provider !== "copilot") {
    const reply = attempt("codex", pr);
    if (reply?.comment) {
      result.comment = reply.comment;
      result.codex = reply.acknowledged === true ? "acknowledged" : "unacknowledged";
    } else {
      result.codex = reply === "failed" ? "failed" : "uncertain";
    }
  }
  if (!confirmedReviews(result, provider)) result.status = "stop";
  return result;
}

// Reconcile an earlier invocation against fresh observations without posting.
// An unanswered creation can be located again, but a PR alone cannot prove
// that its attachments arrived or that subsequent requests were sent.
function reconcile(input, scope, previous, progress) {
  const { result } = previous;
  if (result.status === "blocked") return blocked;
  const { target } = scope;
  const { existing, receipt } = input;
  const current = input.request === review ? input.pr : existing;
  if (result.pr && (!current || result.pr !== current.number ||
      (input.request !== review && !matches(current, target)))) return blocked;
  if ((progress.expected || progress.links || result.operation === "create") && matches(existing, target)) {
    if (input.request === combined) return { ...result, pr: existing.number };
    const observed = progress.expected ? imageProgress(existing, progress)
      : progress.links ? linkProgress(existing, progress) : existing;
    if (!observed.number) return observed;
    return result.status === "uncertain" ? { status: "reused", pr: observed.number } : result;
  }
  if (result.codex === "unacknowledged" && result.comment && same(receipt?.pr, current) &&
      receipt?.comment === result.comment && receipt.acknowledged === true) {
    const confirmed = { ...result, codex: "acknowledged" };
    if (confirmedReviews(confirmed, target.provider)) delete confirmed.status;
    if (input.request === combined) progress.reviews = confirmed;
    return confirmed;
  }
  return result;
}

function publishes(request) {
  return Object.hasOwn(callers, request) && request !== review && !request.endsWith("-create");
}

function verified(input) {
  return input.verified === true && same(input.checkedInput, input.taskInput);
}

function scopeOf(input) {
  const { request, repo, branch, head, headRepo, pr, provider } = input;
  const fallback = input.existing ? input.existing.base : input.defaultBase;
  const base = publishes(request) && input.base === undefined ? fallback : input.base;
  const target = request === review ? { pr, provider } : { repo, base, branch, head };
  if (headRepo) target.headRepo = headRepo;
  // Preserve scope equality after a JSON round trip through a progress record.
  const scope = { request, target };
  if (request === "pr-create" || request === "pr-publish") scope.service = input.service;
  for (const key of ["handoff", "digest", "selection", "workItems", "allowedLinks"]) {
    if (input[key] !== undefined) scope[key] = input[key];
  }
  return scope;
}

function tipOf({ repo, headRepo, branch, head }) {
  return { repo: headRepo ?? repo, branch, head };
}

function runTarget(input, attempt, next, prefixVerified = true) {
  const { request, head, headRepo, pr, provider, handoff, previous } = input;
  const publishing = publishes(request);
  const scope = scopeOf(input);
  const { target } = scope;
  const { base } = target;
  // Detect conflicts before a temporary hold can hide the disagreement.
  const prior = previous && receiptRecord(previous);
  if (previous && !prior) {
    const number = previous.result?.pr;
    const known = next && same(previous.scope, scope) && number && number === previous.progress?.reviews?.pr;
    return structuredClone({ scope: previous.scope, progress: previous.progress ?? {},
      result: known ? { pr: number } : blocked, conflict: true });
  }
  const progress = structuredClone(previous?.progress ?? {});
  const finish = result => {
    // A hold reports no new outcome. Preserve the original operation unless
    // progress already carries a review receipt or a newly confirmed push.
    if (result === blocked && prior && !progress.reviews && !progress.awaitingPR) {
      return structuredClone({ ...prior, progress, heldResult: prior.result ?? null, result });
    }
    return structuredClone({ scope: prior ? prior.scope : scope, result, progress });
  };
  if (prior && !same(prior.scope, scope)) return finish(blocked);
  if (!Object.hasOwn(callers, request)) return finish(blocked);
  if (request === "pr-create" || request === "pr-publish") {
    if (!["github", "azure-devops"].includes(input.service)) return finish(blocked);
    if (handoff && request === "pr-publish" &&
        (handoff.caller === delivery ? handoff.service !== input.service : !handoff.caller?.startsWith(input.service + "-"))) return finish(blocked);
    if (request === "pr-create" && handoff && (handoff.caller !== "pr-publish" || handoff.service !== input.service ||
        handoff.lookup === undefined || (handoff.lookup !== null && handoff.lookup !== input.existing?.number))) {
      return finish(blocked);
    }
  }
  if (Object.hasOwn(input, "headRepo") && !headRepo) return finish(blocked);
  if (handoff && (!callers[request].includes(handoff.caller) ||
      !same(handoff.authorized, { request: handoff.caller, target }))) return finish(blocked);
  // A PR alone is not a push receipt. Only an independent source readback
  // permits continuing at creation, subject to the same publication checks.
  const tip = tipOf(target);
  if (prior) {
    const { result, op, destination } = prior;
    // A crash may leave only the intent. Never infer it from a missing result.
    const intent = result === undefined && op === "push" && same(destination, target);
    if (!result && !(publishing && intent)) return finish(blocked);
    const pending = intent || same(result, uncertain("push"));
    const waiting = same(result, blocked) && progress.awaitingPR === true && same(progress.confirmedPush, tip);
    if (!publishing || (!pending && !waiting)) {
      if (input.permitted === false) return finish(blocked);
      return finish(reconcile(input, scope, prior, progress));
    }
    if (progress.beforePush === undefined) return finish(blocked);
    if (!same(input.remoteTip, tip)) return finish(pending ? uncertain("push") : blocked);
    // The tip is confirmed even if a later check holds this publication.
    progress.confirmedPush = tip;
    progress.awaitingPR = true;
  }
  // Earlier targets may be reconciled without writing. Require a verified
  // prefix before any first attempt or continuation after a confirmed push.
  if (!prefixVerified || input.permitted === false) return finish(blocked);
  if (request === review) {
    if (handoff && provider !== (handoff.caller === cycle ? "codex" : "both")) return finish(blocked);
    return finish(requestReviews(pr, provider, attempt));
  }

  const azure = request === "pr-create" || request === "pr-publish" ? input.service === "azure-devops" : request.startsWith("azure-devops-");
  if (request.endsWith("-create")) {
    if (!input.pushed) return finish(blocked);
  } else {
    // The source identity is known before pushing. The resulting SHA must
    // match on readback, but may differ from the old PR tip.
    if (!base || (input.existing && !matchesSource(input.existing, target))) return finish(blocked);
    if (!verified(input)) return finish(blocked);
    if (azure && input.existing?.autoComplete) return finish(blocked);
    const beforePush = input.existing?.number ?? null;
    if (previous) {
      if (!input.clean || progress.beforePush !== beforePush) return finish(blocked);
    } else {
      if (!input.clean && attempt("commit", target) !== head) return finish(uncertain("commit"));
      progress.beforePush = beforePush;
      const intent = structuredClone({ scope, progress, ...(request === combined && tail(next)) });
      if (attempt("push", target, intent) !== head) return finish(uncertain("push"));
      progress.confirmedPush = tip;
      progress.awaitingPR = true;
    }
    if (previous && (input.afterPush === undefined || (azure && input.afterPush?.autoComplete))) return finish(blocked);
  }
  // The pre-push lookup identifies the PR, not its new head. A fresh
  // observation can override the unchanged fixture, including with null.
  const existing = publishing && Object.hasOwn(input, "afterPush") ? input.afterPush : input.existing;
  if (input.existing && input.existing.number !== existing?.number) return finish(blocked);
  const resolved = create({ ...input, existing }, target, attempt, azure, progress);
  if (resolved !== blocked) delete progress.awaitingPR;
  if (!resolved.number) return finish(resolved);
  if (request !== combined) {
    return finish({ pr: resolved.number, status: existing ? "reused" : "created" });
  }

  const reviews = requestReviews(resolved, "both", attempt);
  progress.reviews = { ...reviews };
  return finish(reviews);
}

function childOf(input) {
  if (input.nextBranch && input.next) return { ...input.next, request: combined, branch: input.nextBranch };
}

// Every batch record, including a standalone target or push intent, has
// exactly one successor or an explicit end. Absence is never proof of either.
function tail(next) {
  return next ? { next } : { end: true };
}

// Resolve the entire order independently of any supplied history.
function order(input) {
  if (!input.nextBranch) return;
  const child = childOf(input);
  if (!child) return { result: blocked, end: true };
  return { unattempted: true, scope: scopeOf(child), ...tail(order(child)) };
}

// Only the target's own outcome belongs in its receipt or a push intent.
// A batch may project different child statuses over the same receipt.
function ownRecord(record) {
  const { next, end, ...own } = record;
  if (record.result) {
    own.result = { ...record.result };
    delete own.result.next;
  }
  return own;
}

// A temporary hold can hide a receipt but cannot replace it. Compare and
// resume from the same saved response, rejecting contradictory projections.
function receiptRecord(record) {
  const own = ownRecord(record);
  const receipt = own.progress?.reviews;
  // Only an absent result can be a bare intent. A malformed null response
  // must not become one when it passes through a hold.
  if (own.conflict || own.result === null) return;
  if (Object.hasOwn(own, "heldResult")) {
    if (receipt || !same(own.result, blocked)) return;
    if (own.heldResult === null) delete own.result;
    else own.result = own.heldResult;
    delete own.heldResult;
  }
  if (own.scope?.request !== combined) return own;
  if (!receipt) return own.result?.copilot || own.result?.codex ? undefined : own;
  if (!receipt.pr || !receipt.copilot || !receipt.codex || receipt.operation || own.progress.awaitingPR) return;
  if (own.progress.beforePush !== null && own.progress.beforePush !== receipt.pr) return;
  if (!confirmedReviews(receipt) && receipt.status !== "stop") return;
  if (!same(own.result, blocked) && !same(own.result, receipt)) return;
  // The attempt log also names the interrupted push at the root of a
  // standalone batch. Check it against the actual intent before comparing
  // that root with a receipt from a larger batch.
  if (own.op || own.destination) {
    let pending = record;
    while (pending?.result && !pending.end) pending = pending.next;
    // A missing suffix stops at its own slot in missingOrConflicting.
    if (own.op !== "push" || !own.destination ||
        (pending && (pending.result || pending.op !== own.op || !same(pending.destination, own.destination)))) return;
    delete own.op;
    delete own.destination;
  }
  return { ...own, result: receipt };
}

function missingOrConflicting(record) {
  if (!record) return false;
  if (record.end === true) return Object.hasOwn(record, "next") || !!record.result?.next;
  if (!record.next || Object.hasOwn(record, "end")) return true;
  // An explicit contradictory report can stop work, never authorize it.
  const reported = record.result?.next;
  return reported && !same(reported, blocked) && !same(reported, record.next.result);
}

// Merge a separate run into the original slots. An unstarted slot provides
// identity, not competing evidence. Never reconstruct missing details from
// a public summary or let the independent run extend the original order.
function merge(slot, history) {
  const saved = receiptRecord(slot);
  if (!saved || missingOrConflicting(slot)) return { ...slot, conflict: true };
  if (!history) return slot;
  const independent = receiptRecord(history);
  if (!independent || missingOrConflicting(history) || (history.next && !slot.next) ||
      !same(slot.scope, history.scope) || (!unstarted(slot) && !unstarted(history) && !same(saved, independent))) {
    return { ...slot, conflict: true };
  }
  const next = slot.next && merge(slot.next, history.next);
  // An older unattempted slot is evidence of order only. Keep any actual
  // receipt from either side and always retain the original remaining order.
  const selected = unstarted(slot) ? independent : saved;
  return { ...selected, ...tail(next) };
}

// Reconcile each depth before any parent can stop. A conflicting history
// must remain blocked even if the next observation omits that history.
function remaining(input, previous) {
  const saved = previous ? previous.next : order(input);
  if (saved?.conflict) return saved;
  if (missingOrConflicting(previous)) {
    return { ...saved, conflict: true };
  }
  // A different request can omit or reorder branches. Walk the saved
  // order and reconcile only evidence for each original target.
  if (input.request !== combined) {
    if (!saved) return;
    let record = saved;
    for (let child = childOf(input); child; child = childOf(child)) {
      if (!child.previous || !same(saved.scope, scopeOf(child))) continue;
      record = merge(record, child.previous);
      if (record.conflict) return record;
    }
    const next = remaining(input, record);
    return next === record.next ? record : { ...ownRecord(record), ...tail(next) };
  }
  if (!saved && !input.nextBranch) return;
  const child = childOf(input);
  if (!child) return saved ?? { result: blocked, end: true };
  const local = child.previous;
  // Without the original order, only reconcile a known independent PR.
  if (previous && !saved) {
    const single = local?.result?.pr && !child.nextBranch && local.end && !local.next && !local.result.next;
    return single && same(local.scope, scopeOf(child)) ? local : { result: blocked, end: true };
  }
  const record = merge(saved, local);
  if (record.conflict) return record;
  const next = remaining(child, record);
  return { ...ownRecord(record), ...tail(next) };
}

function unstarted(record) {
  return record.unattempted === true && !record.result && !record.op && !record.progress;
}

export function run(input, attempt) {
  if (input.request !== combined && input.previous?.scope?.request !== combined) return runTarget(input, attempt);
  return batch(input, attempt, remaining(input, input.previous), !!input.previous);
}

function batch(input, attempt, saved, resumed, prefixVerified = true) {
  const own = ownRecord(runTarget(input, attempt, saved, prefixVerified));
  const record = { ...own, ...tail(structuredClone(saved)) };
  if (!saved || record.result.status) return record;
  const child = childOf(input);
  const previous = unstarted(saved) ? undefined : saved;
  // On resume null explicitly confirms no independent attempt. Missing
  // history alone cannot authorize starting a branch.
  const canStart = !previous && (!resumed || child?.previous === null);
  const confirmed = confirmedReviews(record.result);
  const tipConfirmed = !input.previous || (same(input.remoteTip, tipOf(record.scope.target)) &&
    same(input.remoteTip, record.progress.confirmedPush));
  const current = !input.previous || (verified(input) && input.clean && (input.remoteTip === undefined || tipConfirmed));
  if (child && confirmed && current && !saved.conflict && same(saved.scope, scopeOf(child)) && (previous || canStart)) {
    const outcome = batch({ ...child, previous }, (op, destination, data) => {
      // Only the interrupted target owns the operation. Completed parents
      // already wrap that intent in their saved suffix.
      const intent = data && { ...record, next: data.result ? data : { op, destination, ...data } };
      return attempt(op, destination, intent);
    }, saved.next, resumed || !!previous, prefixVerified && tipConfirmed);
    // A hold can confirm a push. Otherwise keep the original unstarted
    // slot or receipts, and report the temporary hold in the batch result.
    if (outcome.result.status !== "blocked" || outcome.progress.awaitingPR) {
      record.next = outcome;
    }
    record.result.next = outcome.result;
  } else {
    record.result.next = blocked;
  }
  return record;
}
