// Check the host, owner/repository and default branch, then page from 1.
// Keep external relationships keyed by their own repository. A failed
// blocker read falls back to text without losing successful child reads.
// Check PR claims against this repository and file counts against changedFiles.
export function open(repo, read, gaps) {
  const context = read("repository");
  if (context?.host !== "github.com" || context.nameWithOwner !== repo || !context.defaultBranch) return;
  const link = ({ repository, number, state }) => ({
    key: repository + "#" + number,
    done: !repository || !number ? undefined : state === "closed" ? true : state === "open" ? false : undefined,
  });
  function pages(op, ...args) {
    const rows = [];
    let page = 1;
    while (true) {
      const result = read(op, ...args, page++);
      if (!Array.isArray(result?.rows)) {
        if (result) gaps.push("missing rows " + [op, ...args, page - 1].join(" "));
        return { rows, incomplete: true };
      }
      rows.push(...result.rows);
      if (!result.more) return { rows, incomplete: false };
    }
  }

  const issues = pages("issues");
  if (new Set(issues.rows.map(row => row.number)).size !== issues.rows.length ||
      issues.rows.some(row => row.repository !== undefined && row.repository !== repo)) return;
  const prs = pages("pulls");
  for (const pr of prs.rows) {
    if (!Array.isArray(pr.closingIssuesReferences)) {
      gaps.push("missing closing references #" + pr.number);
      pr.uncertain = true;
      pr.closingIssuesReferences = [];
    }
  }
  const items = issues.rows.map(({ number, title, updatedAt, labels, milestone, state = "open" }) => {
    const blockers = pages("blockers", number);
    const children = pages("children", number);
    return {
      id: number, ...link({ repository: repo, number, state }), title, revision: updatedAt,
      signals: [...labels, milestone].filter(Boolean),
      dependencies: blockers.rows.map(link), children: children.rows.map(link),
      fallback: blockers.incomplete, uncertain: children.incomplete,
    };
  });
  return {
    context, items, prs: prs.rows, incomplete: issues.incomplete, missingPRs: prs.incomplete,
    represents(pr, item) {
      return pr.closingIssuesReferences.some(ref => ref.repository === repo && ref.number === item.id) ||
        pr.body.split("\n").includes("Implements " + item.key);
    },
    detail(id) {
      const issue = read("issue", id);
      if (issue?.number === id && (issue.repository === undefined || issue.repository === repo)) {
        const { done } = link({ repository: repo, number: id, state: issue.state });
        const unread = !Array.isArray(issue.comments);
        if (unread) gaps.push("missing comments #" + id);
        return { text: issue.body, comments: unread ? [] : issue.comments, done, unread };
      }
      if (issue) gaps.push("changed issue #" + id);
    },
    blocker(id) {
      const state = read("issue-state", id);
      const verified = state?.number === id && (state.repository === undefined || state.repository === repo);
      if (state && !verified) gaps.push("unverified issue #" + id);
      return link({ repository: repo, number: id, state: verified ? state.state : undefined });
    },
    paths(pr) {
      const result = read("pull-files", pr.number);
      if (Array.isArray(result?.files) && result.files.length === result.changedFiles) return result.files;
      gaps.push("incomplete PR files #" + pr.number);
    },
  };
}
