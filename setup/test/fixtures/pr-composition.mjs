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
// or test persistence across crashes. To roll back, remove this fixture and
// its PR pilot tests and imports. No profiles or shared replay cases change.
import { createHash } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";

const combined = "github-pr-publish-and-ai-review-request";
const cycle = "github-pr-codex-review-cycle";
const delivery = "github-issue-delivery";
const review = "github-pr-review-request";
const blocked = { status: "blocked" };
const uncertain = operation => ({ status: "uncertain", operation });

export const callers = {
  "github-pr-create": ["github-pr-publish"],
  "github-pr-publish": [cycle, combined, delivery],
  [combined]: [],
  [review]: [cycle, combined],
  "azure-devops-pr-create": ["azure-devops-pr-publish"],
  "azure-devops-pr-publish": ["azure-devops-work-item-delivery"],
};

function matches(pr, target) {
  // The baseline uses a compact same-repository target. A failed explicit
  // lookup (null) must not fall back to the base repository.
  const source = pr && Object.hasOwn(pr, "headRepo") ? pr.headRepo : pr?.repo;
  return pr?.number > 0 && pr.repo === target.repo && pr.branch === target.branch &&
    pr.base === target.base && pr.head === target.head &&
    source?.toLowerCase() === (target.headRepo ?? target.repo).toLowerCase();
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
function linkProgress(pr, ids, { confirmed = [], unattempted = [] } = {}) {
  const observed = ids.filter(id => pr.links?.includes(id));
  const sentOrPresent = ids.filter(id => !unattempted.includes(id));
  const known = sentOrPresent.filter(id => confirmed.includes(id) || observed.includes(id));
  const unknown = sentOrPresent.filter(id => !known.includes(id));
  if (unattempted.length || observed.length !== ids.length) {
    return { ...uncertain("link"), pr: pr.number, confirmed: known, unknown, unattempted, observed };
  }
  return pr;
}

function imageProgress(pr, expected, prior = []) {
  if (same(pr.images, expected)) return pr;
  const observed = prior.concat(pr.images ?? []);
  const images = expected.filter(image => observed.some(found => same(found, image)));
  const unknownRoles = expected.filter(image => !images.includes(image)).map(image => image.role);
  return { ...uncertain("create"), pr: pr.number, images, unknownRoles };
}

function create(input, target, attempt, azure) {
  const { existing, selection, digest, approvals } = input;
  const links = azure ? authorizedLinks(input) : [];
  const attaching = input.handoff?.caller === delivery && (selection || digest || approvals);
  if (attaching && !approved(selection, digest, approvals, target)) return blocked;
  if (existing) {
    if (!matches(existing, target)) return blocked;
    if (attaching && existing.images) return imageProgress(existing, selection.images);
    if (azure) {
      if (!Array.isArray(existing.links)) return blocked;
      const missing = links.filter(id => !existing.links.includes(id));
      for (const [index, id] of missing.entries()) {
        if (attempt("link", { pr: existing.number, target, id }) !== true) {
          return linkProgress(existing, links, {
            confirmed: missing.slice(0, index), unattempted: missing.slice(index + 1),
          });
        }
      }
    }
    return existing;
  }

  let destination = target;
  if (azure && links.length) destination = { ...target, links };
  if (attaching) destination = { ...target, images: selection.images };
  const pr = attempt("create", destination);
  if (!matches(pr, target)) return uncertain("create");
  if (attaching) return imageProgress(pr, selection.images);
  if (azure) return linkProgress(pr, links);
  return pr;
}

function requestReviews(pr, provider, attempt) {
  if (!pr?.number || !["copilot", "codex", "both"].includes(provider)) return blocked;
  const result = { pr: pr.number };
  if (provider !== "codex") {
    result.copilot = attempt("copilot", pr) ?? "uncertain";
    if (result.copilot !== "requested") result.status = "stop";
  }
  if (provider !== "copilot") {
    const reply = attempt("codex", pr);
    if (reply?.comment) {
      result.comment = reply.comment;
      result.codex = reply.acknowledged === true ? "acknowledged" : "unacknowledged";
    } else {
      result.codex = reply === "failed" ? "failed" : "uncertain";
    }
    if (result.codex !== "acknowledged") result.status = "stop";
  }
  return result;
}

// Reconcile an earlier invocation against fresh observations without posting.
// An unanswered creation can be located again, but a PR alone cannot prove
// that its attachments arrived or that subsequent requests were sent.
function reconcile(input, scope, previous) {
  if (!same(previous.scope, scope)) return blocked;
  const { result } = previous;
  const { target } = scope;
  const { existing, receipt } = input;
  const current = input.request === review ? input.pr : existing;
  if (result.pr && (!current || result.pr !== current.number ||
      (input.request !== review && !matches(current, target)))) return blocked;
  if (["create", "link"].includes(result.operation) && matches(existing, target)) {
    if (input.request === combined) return { ...result, pr: existing.number };
    let observed = existing;
    if (input.handoff?.caller === delivery && input.selection) {
      observed = imageProgress(existing, input.selection.images, result.images);
    } else if (input.request.startsWith("azure-devops-")) {
      observed = linkProgress(existing, authorizedLinks(input), result);
    }
    return observed.number ? { status: "reused", pr: observed.number } : observed;
  }
  if (result.codex === "unacknowledged" && same(receipt?.pr, current) &&
      receipt?.comment === result.comment && receipt.acknowledged === true) {
    return { ...result, codex: "acknowledged" };
  }
  return result;
}

function runTarget(input, attempt) {
  const { request, repo, base, branch, head, headRepo, pr, provider, handoff, previous } = input;
  const target = request === review ? { pr, provider } : { repo, base, branch, head };
  if (headRepo) target.headRepo = headRepo;
  const scope = { request, target, handoff, digest: input.digest, selection: input.selection,
    workItems: input.workItems, allowedLinks: input.allowedLinks };
  const finish = result => structuredClone({ scope, result });
  if (!Object.hasOwn(callers, request) || input.permitted === false) return finish(blocked);
  if (Object.hasOwn(input, "headRepo") && !headRepo) return finish(blocked);
  if (handoff && (!callers[request].includes(handoff.caller) ||
      !same(handoff.authorized, { request: handoff.caller, target }))) return finish(blocked);
  if (previous) return finish(reconcile(input, scope, previous));
  if (request === review) {
    if (handoff && provider !== (handoff.caller === cycle ? "codex" : "both")) return finish(blocked);
    return finish(requestReviews(pr, provider, attempt));
  }

  const azure = request.startsWith("azure-devops-");
  if (request.endsWith("-create")) {
    if (!input.pushed) return finish(blocked);
  } else {
    if (input.verified !== true || (azure && input.existing?.autoComplete)) return finish(blocked);
    if (!input.clean && attempt("commit", target) !== head) return finish(uncertain("commit"));
    if (attempt("push", target) !== head) return finish(uncertain("push"));
  }
  const resolved = create(input, target, attempt, azure);
  if (!resolved.number) return finish(resolved);
  if (request !== combined) {
    return finish({ pr: resolved.number, status: input.existing ? "reused" : "created" });
  }

  return finish(requestReviews(resolved, "both", attempt));
}

// Keep each processed target's own scope for re-entry. Never dispatch a fresh
// invocation to reconstruct a result that was absent from the prior run.
export function run(input, attempt) {
  const record = runTarget(input, attempt);
  if (input.request !== combined || record.result.status) return record;
  const hasNext = input.previous ? input.previous.next : input.nextBranch;
  if (!hasNext) return record;
  const next = input.next && input.nextBranch
    ? run({ ...input.next, request: combined, branch: input.nextBranch, previous: input.previous?.next }, attempt)
    : { result: blocked };
  return { ...record, next, result: { ...record.result, next: next.result } };
}
