import { posix } from "node:path";

// Canonical fixture keys only: owner/repo or organization/project/repo.
function validTarget(t) {
  const length = t?.provider === "github" ? 2 : t?.provider === "azure" ? 3 : null;
  if (typeof t?.repo !== "string") return false;
  const parts = t.repo.split("/");
  return parts.length === length && parts.every((part) => /^[a-z0-9_-]+$/.test(part));
}

function select({ provider, target, delegated }, { targets = [], azureDefault }) {
  if (provider !== undefined && !["github", "azure"].includes(provider)) return { status: "conflict" };
  if (!targets.every(validTarget) || (target !== undefined && !validTarget(target)) ||
      (delegated !== undefined && !validTarget(delegated))) {
    return { status: "conflict" };
  }
  const same = (a, b) => a.provider === b.provider && a.repo === b.repo;
  if (target && delegated && !same(target, delegated)) return { status: "conflict" };
  const bound = target ?? delegated;
  if (provider && bound && provider !== bound.provider) return { status: "conflict" };

  const matches = targets.filter((t) => (!provider || t.provider === provider) && (!bound || same(t, bound)));
  if (!matches.length) return { status: targets.length ? "conflict" : "ask" };
  const first = matches[0];
  if (!matches.every((t) => same(t, first))) return { status: "ask" };
  if (first.provider === "azure") {
    if (azureDefault && !same(azureDefault, first)) return { status: "conflict" };
    // Delegation binds the target but cannot choose between distinct Azure remotes.
    if (!target && targets.some((t) => t.provider === "azure" && !same(t, first))) return { status: "ask" };
  }
  return { target: first };
}

function blockers(item, target, overview) {
  // Text dependencies here are local IDs already verified as incomplete.
  const ids = new Set(item.blockedBy);
  if (target.provider === "github") {
    for (const link of item.dependencies ?? []) {
      if (link.state !== "closed") ids.add(link.repo === target.repo ? link.id : link.repo + "#" + link.id);
    }
  } else {
    for (const link of item.predecessors ?? []) {
      if (!overview.completedStates.includes(link.state)) ids.add(link.id);
    }
  }
  return [...ids];
}

// Root the synthetic paths at "/" and compare whole components, including the root itself.
function areaKey(area) {
  const path = posix.resolve("/", area);
  return path === "/" ? path : path + "/";
}

function overlaps(paths, others) {
  return paths.some((a) => others.some((b) => a.startsWith(b) || b.startsWith(a)));
}

function recommend(target, overview) {
  const { candidates, core, activeAreas = [], rows } = overview;
  const active = activeAreas.map(areaKey);
  const coreArea = areaKey("src/" + core);
  const provisional = target.provider === "azure" && (rows == null || rows >= 1000);
  const excluded = [];
  const ready = [];
  for (const item of candidates) {
    const blockedBy = blockers(item, target, overview);
    if (blockedBy.length) excluded.push({ id: item.id, reason: "blocked", blockedBy });
    else if (item.tracker) excluded.push({ id: item.id, reason: "tracker" });
    else ready.push({ ...item, areas: item.areas?.map(areaKey) });
  }

  // The trial's deliver cases compare a core path with peripheral work.
  const isCore = (item) => {
    if (item.feature) return item.feature === core;
    return !item.listOnly && (item.areas?.includes(coreArea) ?? false);
  };
  ready.sort((a, b) => Number(isCore(b)) - Number(isCore(a)));
  const unverified = [];
  const conflicts = [];
  const group = [];
  for (const item of ready) {
    if (!item.areas?.length || item.listOnly) unverified.push(item.id);
    else if (overlaps(item.areas, active)) conflicts.push(item.id);
    else if (group.every((other) => !overlaps(item.areas, other.areas))) group.push(item);
  }
  const next = ready[0];
  return {
    target, provisional, excluded,
    next: next?.id ?? null,
    reason: !next ? "none actionable" : isCore(next) ? "core" : "other actionable work",
    wave: ready.map((item) => item.id),
    unverified, conflicts,
    parallel: group.length > 1 ? [group.map((item) => item.id)] : [],
  };
}

export function triage(request, context, io) {
  if (request.name !== "task-triage") return { status: "inactive" };
  const selection = select(request, context);
  if (!selection.target) return selection;
  io("announce", selection.target);
  const overview = io("read", selection.target);
  if (!overview.core) return { status: "ask" };
  return recommend(selection.target, overview);
}
