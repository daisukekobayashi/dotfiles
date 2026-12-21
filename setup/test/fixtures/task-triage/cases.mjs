// Controller inputs only. No item below carries its expected classification.
export const base = "a".repeat(40);
export const clean = { shallow: false, grafts: false };
export const targets = {
  github: { provider: "github", repo: "example/demo" },
  azure: { provider: "azure", repo: "example/demo/export" },
};
export const calls = { github: "github-issue-triage", azure: "azure-devops-work-item-triage" };
export const githubContext = { host: "github.com", nameWithOwner: "example/demo", defaultBranch: "main" };
export const azureContext = {
  host: "dev.azure.com", organization: "example", project: "demo", repository: "export", defaultBranch: "main",
};
export const checkout = { branch: "main", defaultBranch: "main", dirty: false, base, worktrees: [{ path: "." }] };
export const guidance = { core: "export", upcoming: "import" };

export function example(provider) {
  const github = provider === "github";
  const tasks = [
    [7, "Restore export", ["export", "feature"], "src/export"],
    [8, "Export extras", ["feature"], "src/export/extra"],
    [9, "Broken footer", ["regression"], "ui/footer"],
  ];
  const links = (predecessors = []) => ({ predecessors, children: [], parents: [], pullRequests: [] });
  const script = github ? [
    ["repository", [], githubContext],
    ["issues", [1], { rows: tasks.map(([number, title, labels]) => ({ number, title, labels, updatedAt: "v1" })) }],
    ["pulls", [1], { rows: [] }],
    ["blockers", [7, 1], { rows: [] }],
    ["children", [7, 1], { rows: [] }],
    ["blockers", [8, 1], { rows: [{ number: 7, repository: "example/demo", state: "open" }] }],
    ["children", [8, 1], { rows: [] }],
    ["blockers", [9, 1], { rows: [] }],
    ["children", [9, 1], { rows: [] }],
  ] : [
    ["project", [], azureContext],
    ["query", ["demo"], { rawCount: 3, rows: tasks.map(([id, title, tags]) =>
      ({ id, title, tags, rev: 1, project: "demo", state: "Active" })) }],
    ["completed-states", ["demo"], ["Done"]],
    ["relations", [7], links()],
    ["relations", [8], links([7])],
    ["relations", [9], links()],
    ["active-prs", [0], { rows: [] }],
  ];
  script.unshift(["announce", [], true]);
  script.push(["checkout", [], checkout], ["guidance", [], guidance]);
  for (const [id, , , area] of tasks) {
    const text = (id === 8 ? "Blocked by #7\n" : "") + "Touched Areas: " + area;
    script.push(github ? ["issue", [id], { number: id, state: "open", body: text, comments: [] }] :
      ["fields", [id], { id, project: "demo", state: "Active", description: text, commentCount: 0 }]);
  }
  script.push(["history", ["."], clean], ["committed", [".", base], []], ["dirty", ["."], []]);
  return structuredClone(script);
}
