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
    createHash("sha256").update(JSON.stringify(selection)).digest("hex") === digest &&
    selection.images.every(image => approvals?.some(a =>
      a.approved === true && same(a.image, image) && same(a.target, target)));
}

function create(input, target, attempt, azure) {
  const { existing, workItems = [], allowedLinks = [], selection, digest, approvals } = input;
  const links = [...new Set(workItems)].filter(id => allowedLinks.includes(id));
  if (existing) {
    if (!matches(existing, target)) return blocked;
    if (azure) {
      if (!Array.isArray(existing.links)) return blocked;
      for (const id of links) {
        if (!existing.links.includes(id) && attempt("link", { pr: existing.number, target, id }) !== true) {
          return uncertain("link");
        }
      }
    }
    return existing;
  }

  let destination = target;
  if (azure && links.length) destination = { ...target, links };
  if (input.handoff?.caller === delivery && (selection || digest || approvals)) {
    if (!approved(selection, digest, approvals, target)) return blocked;
    destination = { ...target, images: selection.images };
  }
  const pr = attempt("create", destination);
  if (!matches(pr, target)) return uncertain("create");
  if (destination.images && !same(pr.images, destination.images)) {
    return { ...uncertain("create"), pr: pr.number, images: pr.images ?? [] };
  }
  if (azure && links.some(id => !pr.links?.includes(id))) {
    return { ...uncertain("link"), pr: pr.number };
  }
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
  if (result.operation === "create" && !scope.digest && input.request !== combined &&
      matches(existing, target) && !input.workItems?.length) {
    return { status: "reused", pr: existing.number };
  }
  const current = input.request === review ? input.pr : existing;
  if (result.pr && (!current || result.pr !== current.number ||
      (input.request !== review && !matches(current, target)))) return blocked;
  if (result.codex === "unacknowledged" && same(receipt?.pr, current) &&
      receipt?.comment === result.comment && receipt.acknowledged === true) {
    return { ...result, codex: "acknowledged" };
  }
  return result;
}

export function run(input, attempt) {
  const { request, repo, base, branch, head, headRepo, pr, provider, handoff, previous } = input;
  const target = request === review ? { pr, provider } : { repo, base, branch, head };
  if (headRepo) target.headRepo = headRepo;
  const scope = { request, target, handoff, digest: input.digest,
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

  const result = requestReviews(resolved, "both", attempt);
  if (!result.status && input.nextBranch) {
    result.next = run({ ...input.next, request, branch: input.nextBranch }, attempt).result;
  }
  return finish(result);
}
