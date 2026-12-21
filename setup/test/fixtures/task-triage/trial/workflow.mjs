import { posix } from "node:path";

// All input other than the invocation and local target candidates comes
// through attempt. The controller owns the evidence, including on resume.
export function run({ request, context, fixed, modules, attempt }) {
  const { lens = "deliver" } = request;
  if (!["deliver", "stabilize"].includes(lens)) {
    return { status: "stop", reason: "Unknown lens: " + lens + ". Valid lenses: deliver, stabilize." };
  }
  if (fixed && request.provider && fixed !== request.provider) return { status: "conflict" };
  if (request.provider !== undefined && !["github", "azure"].includes(request.provider)) return { status: "conflict" };
  const provider = fixed ?? request.provider;
  if (provider && !modules[provider]?.open) return { status: "unavailable" };
  const selection = modules.target.select({ ...request, provider }, context);
  if (!selection.target) return selection;
  const { target } = selection;
  const adapter = modules[target.provider];
  if (!adapter) return { status: "unavailable" };
  const gaps = [];
  const stopped = { status: "stop", target, gaps };
  function read(op, ...args) {
    const reply = attempt({ target, op, args });
    if (reply?.error === "denied" || reply?.error === "interrupted") {
      stopped.status = reply.error;
      throw stopped;
    }
    if (reply == null) gaps.push([op, ...args].join(" "));
    return reply;
  }
  try {
    read("announce");
    const data = adapter.open(target.repo, read, gaps);
    if (!data) return { status: "conflict", target, gaps };
    const checkout = read("checkout");
    if (checkout && checkout.defaultBranch !== data.context.defaultBranch) {
      return { status: "conflict", target, gaps };
    }
    const guidance = read("guidance");
    return recommend({ target, lens, data, checkout, guidance, gaps, read });
  } catch (error) {
    if (error === stopped) return stopped;
    throw error;
  }
}

function classify(item, represented, uncertain) {
  const reasons = [];
  if (item.done) reasons.push("completed");
  const blockers = item.dependencies.filter(link => link.done === false).map(link => link.key);
  if (blockers.length) reasons.push("blocked");
  if (item.children.some(link => link.done === false)) reasons.push("tracker");
  if (represented) reasons.push("active");
  if (item.signals.includes("duplicate")) reasons.push("duplicate");
  if (item.signals.includes("future")) reasons.push("out of scope");
  if (uncertain || item.uncertain || item.done == null ||
      [...item.dependencies, ...item.children].some(link => link.done == null)) {
    reasons.push("unresolved");
  }
  return { id: item.id, reasons, blockers };
}

function detail(item, data, gaps) {
  const full = data.detail(item.id);
  if (!full) {
    item.uncertain = true;
    return;
  }
  item.full = !full.unread;
  item.uncertain ||= full.unread;
  if (full.done !== item.done) {
    gaps.push("state changed #" + item.id);
    item.done = full.done;
  }
  const { text, comments } = full;
  item.signals.push(...text.split("\n"), ...comments);
  item.areas = text.match(/^Touched Areas: (.+)$/m)?.[1].split(", ");
  item.resources = text.match(/^Shared Resources: (.+)$/m)?.[1].split(", ") ?? [];
  item.after = [...new Set([...text.matchAll(/^After #(\d+)$/gm)].map(match => Number(match[1])))];
  const native = new Set(item.dependencies.map(link => link.key));
  const written = new Set();
  const ids = new Set([...text.matchAll(/^Blocked by #(\d+)$/gm)].map(match => Number(match[1])));
  for (const id of ids) {
    const listed = data.items.find(other => other.id === id);
    const link = listed ? { key: listed.key, done: listed.done } : data.blocker(id);
    written.add(link.key);
    item.dependencies.push(link);
  }
  if (!item.fallback && (native.size !== written.size || [...native].some(key => !written.has(key)))) {
    gaps.push("text/native disagreement #" + item.id);
  }
}

// Reconcile all observations of each scoped dependency, including children
// and the candidates themselves. Only unanimous completion clears a link.
function reconcile(items, gaps) {
  const states = new Map();
  for (const item of items) {
    for (const { key, done } of [item, ...item.dependencies, ...item.children]) {
      if (!states.has(key)) states.set(key, new Set());
      states.get(key).add(done);
    }
  }
  const resolved = new Map();
  for (const [key, observed] of states) {
    if (observed.size > 1 && !gaps.includes("state disagreement " + key)) gaps.push("state disagreement " + key);
    const done = observed.has(false) ? false : observed.has(undefined) ? undefined : true;
    resolved.set(key, { key, done });
  }
  const unique = links => [...new Set(links.map(link => resolved.get(link.key)))];
  for (const item of items) {
    item.dependencies = unique(item.dependencies);
    item.children = unique(item.children);
  }
}

// Rank signals are synthetic labels, fields and individual lines of text.
// The same classification and parallel checks apply to both lenses.
function rank(item, items, lens, guidance) {
  const has = signal => item.signals.includes(signal);
  const dependents = items.filter(other => other !== item && !other.done &&
    other.dependencies.some(link => link.key === item.key && link.done === false));
  let reason;
  let order;
  if (lens === "deliver") {
    const core = other => other.signals.includes(guidance.core) || other.features?.includes(guidance.core);
    const foundation = has("foundation") && (dependents.some(core) || has("preempts contract") ||
      items.some(other => other !== item && !other.done && core(other) &&
        item.resources.some(resource => other.resources?.includes(resource))));
    const choices = [
      [foundation, "foundation"],
      [core(item) && has("vertical slice"), "core slice"],
      [core(item) || dependents.some(core), "core"],
      [has("foundation") && has(guidance.upcoming), "deferred foundation"],
      [!has("polish") && !has("refactor"), "other"],
      [true, "deferred"],
    ];
    order = choices.findIndex(([matches]) => matches);
    reason = choices[order][1];
  } else {
    const severity = other => ["severity:", "priority:", "inferred:"]
      .map(prefix => other.signals.find(s => s.startsWith(prefix))).find(Boolean);
    const signal = severity(item);
    const severe = other => ["severity:high", "priority:high", "inferred:high"].includes(severity(other));
    const choices = [
      [severe(item) && has("wide impact"), "high severity, wide impact"],
      [severe(item), "high severity"],
      [has("regression") || has("release blocker"), "regression or release blocker"],
      [dependents.some(x => severe(x) || x.signals.includes("release blocker")), "unblocks severe work"],
      [!has("feature"), "other"],
      [true, "deferred feature"],
    ];
    order = choices.findIndex(([matches]) => matches);
    reason = choices[order][1] + (signal ? " (" + signal + ")" : "");
  }
  return { id: item.id, order, reason, tie: Number(has("unclear")) - Number(has("aligned")) };
}

function overlaps(a, b) {
  const key = value => posix.resolve("/", value).replace(/\/?$/, "/");
  return a.some(x => b.some(y => key(x).startsWith(key(y)) || key(y).startsWith(key(x))));
}

function parallel(wave, items, changes, resources) {
  const group = [], conflicts = [], unverified = [], overlapsWith = [];
  for (const item of wave) {
    const required = item.after.map(id => items.find(other => other.id === id));
    if (!item.full || !item.areas?.length || changes.some(paths => !paths) ||
        required.some(other => other?.done == null)) unverified.push(item.id);
    const waiting = required.filter(other => other?.done === false);
    for (const other of waiting) overlapsWith.push([other.id, item.id]);
    if (waiting.length ||
        item.resources.some(resource => resources.includes(resource)) ||
        item.areas && changes.some(paths => paths && overlaps(item.areas, paths))) conflicts.push(item.id);
    if (unverified.includes(item.id) || conflicts.includes(item.id)) continue;
    const other = group.find(member => overlaps(item.areas, member.areas) ||
      item.resources.some(resource => member.resources.includes(resource)));
    if (other) overlapsWith.push([other.id, item.id]);
    else group.push(item);
  }
  return { conflicts, unverified, overlapsWith, groups: group.length > 1 ? [group.map(item => item.id)] : [] };
}

function recommend({ target, lens, data, checkout, guidance, gaps, read }) {
  const { items, prs } = data;
  const uncertain = data.missingPRs || !checkout?.worktrees || prs.some(pr => pr.uncertain);
  const classifyNow = item => classify(item, prs.some(pr => data.represents(pr, item)) ||
    checkout?.worktrees?.some(work => work.task === item.key), uncertain);
  const attempted = new Set();
  // In these cases every actionable row may run in parallel. Expand to
  // the next wave, native dependents and rows whose text can change class.
  while (true) {
    reconcile(items, gaps);
    const seeds = items.filter(item => !item.done && (!classifyNow(item).reasons.length ||
      item.fallback || item.signals.includes("follow-up")));
    const sources = new Set([...attempted, ...seeds].map(item => item.key));
    const band = items.filter(item => !item.done && !attempted.has(item) && (
      sources.has(item.key) ||
      item.dependencies.some(link => link.done === false && sources.has(link.key))));
    if (!band.length) break;
    for (const item of band) {
      attempted.add(item);
      detail(item, data, gaps);
    }
  }
  const excluded = items.map(classifyNow).filter(item => item.reasons.length);
  const ready = items.filter(item => !classifyNow(item).reasons.length);
  if (!guidance || (lens === "deliver" && (!guidance.core || !guidance.upcoming))) {
    return { status: "ask", target, gaps, reason: "ranking basis" };
  }
  const ranked = ready.map(item => rank(item, items, lens, guidance))
    .sort((a, b) => a.order - b.order || a.tie - b.tie);
  const wave = ranked.map(row => ready.find(item => item.id === row.id));
  const changes = [];
  for (const work of checkout?.worktrees ?? []) {
    const history = read("history", work.path);
    if (history?.shallow === false && history.grafts === false && /^[a-f0-9]{40}$/.test(checkout.base)) {
      changes.push(read("committed", work.path, checkout.base));
    } else {
      changes.push(null);
      gaps.push("history " + work.path);
    }
    changes.push(read("dirty", work.path));
  }
  for (const pr of prs) if (ready.length) changes.push(data.paths(pr));
  const resources = [...prs, ...(checkout?.worktrees ?? [])].flatMap(work => work.resources ?? []);
  const next = wave[0];
  const nextWave = excluded.filter(row => row.reasons.length === 1 &&
    row.blockers.length === 1 && row.blockers[0] === next?.key).map(row => row.id);
  return {
    status: "report", target, lens, basis: lens === "deliver" ? guidance : "severity, priority, inferred",
    count: items.length, rawCount: data.rawCount, provisional: !!(data.provisional || data.incomplete),
    branch: checkout?.branch, dirty: checkout?.dirty, worktrees: checkout?.worktrees, prs: prs.length,
    gaps, excluded, evidence: items, details: items.filter(item => item.full).map(item => item.id),
    listOnly: items.filter(item => !attempted.has(item)).map(item => item.id),
    order: ranked.map(({ id, reason }) => ({ id, reason })),
    wave: wave.map(item => item.id), ...parallel(wave, items, changes, resources), nextWave,
    next: next?.id ?? null, reason: ranked[0]?.reason ?? "none actionable",
  };
}
