// Check organization, project, repository and branch. Keep the unfiltered
// row count and resolve linked IDs in their own project's process. Read
// relation links before paging PRs, and require exact live and local refs
// in each repository plus complete history before comparing full IDs.
export function open(repo, read, gaps) {
  const [org, project, repository] = repo.split("/");
  const context = read("project");
  if (context?.host !== "dev.azure.com" || context.organization !== org ||
      context.project !== project || context.repository !== repository || !context.defaultBranch) return;
  const query = read("query", project);
  const incomplete = !Array.isArray(query?.rows);
  if (query && incomplete) gaps.push("missing query rows");
  const rows = incomplete ? [] : query.rows;
  const inOrg = item => item.organization === undefined || item.organization === org;
  if (rows.some(row => !inOrg(row) || row.project !== project) ||
      new Set(rows.map(row => row.id)).size !== rows.length) return;
  const states = new Map();
  function completion(scope, state) {
    if (scope && !states.has(scope)) states.set(scope, read("completed-states", scope));
    const completed = states.get(scope);
    return state && Array.isArray(completed) && completed.length ? completed.includes(state) : undefined;
  }
  function link(id) {
    const item = rows.find(row => row.id === id) ?? read("linked-state", id);
    const scope = item?.id === id && inOrg(item) ? item.project : undefined;
    if (!scope) gaps.push("unverified linked Work Item #" + id);
    return {
      key: org + "/" + (scope ?? "?") + "#" + id,
      done: completion(scope, item?.state),
    };
  }
  function parentFeatures(id) {
    const parent = rows.find(row => row.id === id && row.type) ?? read("parent", id);
    if (parent?.id !== id || !inOrg(parent) || parent.project !== project || !parent.type) {
      gaps.push("unverified parent #" + id);
      return [];
    }
    return ["Epic", "Feature"].includes(parent.type) ? [parent.title, ...(parent.tags ?? [])] : [];
  }
  const items = rows.map(row => {
    const done = completion(project, row.state);
    const relations = read("relations", row.id);
    const missing = ["predecessors", "children", "parents", "pullRequests"]
      .filter(field => !Array.isArray(relations?.[field]));
    if (relations && missing.length) gaps.push("missing relations #" + row.id + " " + missing.join(", "));
    const list = field => missing.includes(field) ? [] : relations[field];
    return {
      id: row.id, key: org + "/" + project + "#" + row.id, done, revision: row.rev, title: row.title,
      signals: [...row.tags, row.iteration, row.severity && "severity:" + row.severity,
        row.priority && "priority:" + row.priority].filter(Boolean),
      dependencies: [...new Set(list("predecessors"))].map(link),
      children: [...new Set(list("children"))].map(link),
      parents: list("parents"), features: [...new Set(list("parents"))].flatMap(parentFeatures),
      pullRequests: list("pullRequests"), uncertain: missing.length > 0,
    };
  });
  const prs = [];
  let page;
  do {
    page = read("active-prs", prs.length);
    if (!Array.isArray(page?.rows)) {
      if (page) gaps.push("missing active-prs rows");
      break;
    }
    for (const pr of page.rows) {
      if (pr.repository !== repo || pr.target?.repository !== repo) return;
      if (pr.truncated) {
        const full = read("pr-description", pr.id);
        if (full?.id === pr.id && full.repository === repo) pr.description = full.description;
        else pr.uncertain = true;
      }
      prs.push(pr);
    }
  } while (page?.more);
  return {
    context, items, prs, rawCount: query?.rawCount, incomplete, missingPRs: !Array.isArray(page?.rows),
    provisional: query?.rawCount == null || query.rawCount >= 1000,
    blocker: link,
    represents(pr, item) {
      return pr.repository === repo && (item.pullRequests?.some(ref => ref.repository === repo && ref.id === pr.id) ||
        pr.description?.split("\n").includes("Implements " + item.key));
    },
    detail(id) {
      let fields = read("fields", id);
      if (fields?.missingField) fields = read("fields-except", id, fields.missingField);
      if (fields?.id !== id || !inOrg(fields) || fields.project !== project) {
        if (fields) gaps.push("changed Work Item #" + id);
        return;
      }
      const text = [fields.description, fields.repro, fields.acceptance].filter(Boolean).join("\n");
      const done = completion(project, fields.state);
      const comments = [];
      const seen = new Set();
      let token = null;
      if (fields.commentCount > 0) {
        do {
          if (seen.has(token)) {
            gaps.push("repeated comment token #" + id);
            return { text, comments, done, unread: true };
          }
          seen.add(token);
          const page = read("comments", id, token);
          if (!Array.isArray(page?.comments)) {
            if (page) gaps.push("missing comments #" + id);
            return { text, comments, done, unread: true };
          }
          comments.push(...page.comments);
          token = page.next;
        } while (token);
      }
      const unread = comments.length !== fields.commentCount;
      if (unread) gaps.push("comment count mismatch #" + id);
      return { text, comments, done, unread };
    },
    paths(pr) {
      const ids = [];
      for (const { repository, ref } of [pr.source, pr.target]) {
        const live = read("live-ref", repository, ref);
        const local = read("local-ref", repository, ref);
        if (!live || live.name !== ref || live.repository !== repository ||
            !/^[a-f0-9]{40}$/.test(live.objectId) || live.objectId !== local?.objectId ||
            local.name !== ref || local.repository !== repository) {
          gaps.push("unverified PR refs #" + pr.id);
          return;
        }
        ids.push(live.objectId);
      }
      const history = read("history", pr.target.repository);
      if (history?.shallow !== false || history.grafts !== false) {
        gaps.push("unverified PR history #" + pr.id);
        return;
      }
      return read("diff", pr.target.repository, ids[1], ids[0]);
    },
  };
}
