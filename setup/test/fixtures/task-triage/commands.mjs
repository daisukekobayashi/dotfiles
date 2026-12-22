// Exercise the exported examples as data. Never execute text from a skill.
// These are command probes, not an interpreter for the recommendation rules.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { calls } from "./cases.mjs";
import { controller } from "./controller.mjs";

const repo = "github.com/example/demo";
const org = "https://dev.azure.com/example";
const scope = ["--org", org, "--project", "demo", "--repository", "export"];
const relations = "relations[?rel=='System.LinkTypes.Dependency-Reverse' || rel=='System.LinkTypes.Hierarchy-Forward' || rel=='System.LinkTypes.Hierarchy-Reverse' || rel=='ArtifactLink'].{rel: rel, url: url, name: attributes.name}";
const comments = "{comments: comments[].{author: createdBy.displayName, createdDate: createdDate, text: text}, next: continuationToken || continuation_token}";
const fields = "System.State,System.Description,Microsoft.VSTS.TCM.ReproSteps,Microsoft.VSTS.Common.AcceptanceCriteria,System.CommentCount";
const jq = '.[] | {repository: (.repository_url | sub("^.*/repos/"; "")), number, state}';
const projectQuery = "SELECT [System.Id], [System.Title], [System.State], [System.WorkItemType], [System.Tags], [System.IterationPath], [Microsoft.VSTS.Common.Severity], [Microsoft.VSTS.Common.Priority] FROM WorkItems WHERE [System.TeamProject] = 'demo'";

// The same item revision receives a new dependency after interruption. The
// external GitHub blocker deliberately shares the candidate's local number.
function expected(provider, resumed) {
  if (provider === "github") {
    const api = ["gh", "api", "--hostname", "github.com", "--paginate"];
    return [
      [["gh", "repo", "view", "https://" + repo, "--json", "nameWithOwner,url,defaultBranchRef"], { nameWithOwner: "example/demo", defaultBranchRef: { name: "main" }, url: "https://" + repo }],
      [["gh", "issue", "list", "--state", "open", "--limit", "100", "--json", "number,title,labels,milestone,assignees,updatedAt,createdAt,url", "--repo", repo], [{ number: 7, updatedAt: "v1" }]],
      [["gh", "pr", "list", "--state", "open", "--limit", "100", "--json", "number,title,headRefName,body,url,closingIssuesReferences", "--repo", repo], [{ number: 41, body: "export" }]],
      [[...api, "repos/example/demo/issues/7/dependencies/blocked_by", "--jq", jq], resumed ? [{ repository: "example/other", number: 7, state: "open" }] : []],
      [[...api, "repos/example/demo/issues/7/sub_issues", "--jq", jq], []],
      [["gh", "issue", "view", "7", "--json", "number,state,body,comments", "--jq", "{number, state, body, comments: [.comments[] | {author: .author.login, createdAt, body}]}", "--repo", repo], { number: 7, state: "OPEN", comments: [] }],
      [["gh", "pr", "view", "41", "--json", "files,changedFiles", "--repo", repo], { files: [{ path: "a" }], changedFiles: 2 }],
    ];
  }
  const show = ["az", "boards", "work-item", "show", "--id"];
  return [
    [["az", "repos", "show", ...scope], { name: "export", project: { name: "demo" }, defaultBranch: "refs/heads/main" }],
    [["az", "boards", "query", "--org", org, "--wiql", projectQuery, "--output", "json"], [{ id: 7, rev: 1 }]],
    [[...show, "7", "--org", org, "--expand", "relations", "--query", relations], resumed ? [{ rel: "System.LinkTypes.Dependency-Reverse", url: org + "/_apis/wit/workItems/9" }] : []],
    [[...show, "9", "--org", org, "--expand", "none", "--fields", "System.TeamProject,System.State"], { fields: { "System.TeamProject": "demo", "System.State": "Active" } }],
    [["az", "repos", "pr", "list", ...scope, "--status", "active", "--top", "100", "--skip", "0"], [{ pullRequestId: 41 }]],
    [["az", "repos", "pr", "show", "--org", org, "--id", "41"], { description: "export" }],
    [[...show, "7", "--org", org, "--expand", "none", "--fields", fields], { fields: { "System.CommentCount": 2 } }],
    [["az", "devops", "invoke", "--org", org, "--area", "wit", "--resource", "comments", "--route-parameters", "project=demo", "workItemId=7", "--api-version", "7.1-preview", "--query", comments], { comments: [], next: "page2" }],
    [["az", "repos", "ref", "list", ...scope], [{ name: "refs/heads/topic", objectId: "b".repeat(40) }]],
  ];
}

// Only the simple quoted arguments present in these examples. Split before
// substituting values, so the WIQL and filters remain single arguments.
function commands(text, historical) {
  const select = text.match(/`(SELECT [^`]+)`/)?.[1].replace(/\s+/g, " ");
  const filter = text.match(/`(\[System.TeamProject\] = '[^`]+')`/)?.[1];
  const result = [];
  for (const [, command] of text.matchAll(/`((?:gh|az) [^`]+)`/g)) {
    if (["gh issue", "gh pr", "az boards query"].includes(command)) continue;
    const args = command.match(/"[^"]*"|'[^']*'|\S+/g).map(word => word.replace(/^(['"])(.*)\1$/, "$2"));
    const values = {
      host: "github.com", owner: "example", repo: args[0] === "az" ? "export" : "demo",
      number: command.startsWith("gh pr view") ? "41" : "7",
      "org-url": org, project: "demo", id: "7", "linked-id": "9", "pr-id": "41", offset: "0",
    };
    if (args.includes("--wiql")) {
      values.wiql = select + " FROM WorkItems WHERE " + filter.replace("<project>", "demo");
      if (historical && !args.includes("<wiql>")) args.push("<wiql>");
      args.push(...text.match(/`(--output json)`/)[1].split(" "));
    }
    if (historical && ["issue", "pr"].includes(args[1]) && text.includes("pass `--repo <host>/<owner>/<repo>`")) {
      args.push("--repo", "<host>/<owner>/<repo>");
    }
    result.push(args.map(word => word.replace(/<([a-z-]+)>/g, (_, key) => values[key])));
  }
  return result;
}

function exchange(target, script, requests) {
  const io = controller(target, script.map(([args, reply]) => ["read", args, reply]));
  const replies = requests.map(args => io.attempt({ target, op: "read", args }));
  io.check();
  return replies;
}

export async function checkCommands(root, provider, version = "candidate") {
  const entry = await readFile(path.join(root, version === "candidate" ? "task-triage" : calls[provider], "SKILL.md"), "utf8");
  const owner = provider === "github" ? "github-issue-review" : "azure-devops-work-item-review";
  const text = version === "candidate" ? await readFile(path.join(root, owner, "references/triage.md"), "utf8") : entry;
  const gh = provider === "github";
  const reads = commands(text, version !== "candidate");
  const target = gh ? repo : org + "/demo/export";
  const paused = expected(provider, false);
  const resumed = expected(provider, true);
  // Compare older packages against today's requirements, by command, so
  // missing or weaker forms never receive the current reply.
  if (version !== "candidate") {
    const missing = [];
    const rest = [...reads];
    for (const [args, reply] of resumed) {
      const index = rest.findIndex(r => JSON.stringify(r) === JSON.stringify(args));
      if (index === -1) missing.push(args.slice(0, 3).join(" "));
      else exchange(target, [[args, reply]], rest.splice(index, 1));
    }
    return { missing, unmatched: rest.length };
  }

  assert.ok(entry.includes("](../triage-common/references/recommendation.md)"));
  assert.ok(entry.includes("`" + owner + "` → `references/triage.md`"));
  const procedure = (await readFile(path.join(root, "triage-common/references/recommendation.md"), "utf8")).replace(/\s+/g, " ");
  assert.match(procedure, /only local evidence.*Send the user one line.*before the first service call.*Repeat the line on every resume.*Verify access and identity/);
  assert.match(procedure, /refresh the overview, dependency and child links.*external identities.*even at the same item revision.*committed and local changes/);
  assert.doesNotMatch(procedure, /`(?:gh|az) /);
  // Interrupt GitHub on the child list, Azure on the PR list. Only the
  // resumed Azure pass has a predecessor requiring its own state lookup.
  const dependencies = gh ? 3 : 2;
  const interruption = paused.slice(0, dependencies + 1);
  interruption.push([paused[4][0], "interrupted"]);
  const first = exchange(target, interruption, [...reads.slice(0, dependencies + 1), reads[4]]);
  assert.equal(first.at(-1), "interrupted");
  const again = exchange(target, resumed, reads);
  assert.deepEqual(again[1], first[1]);
  assert.notDeepEqual(again[dependencies], first[dependencies]);
  if (gh) {
    assert.ok(again.at(-1).changedFiles > again.at(-1).files.length);
    assert.equal(again[dependencies][0].repository, "example/other");
    assert.match(text, /If the blocker API fails, use .*Report missing sources and keep successful reads, including children/);
  } else {
    const more = commands(text.replace("<offset>", "100"), false)[4];
    exchange(target, [[[...resumed[4][0].slice(0, -1), "100"], []]], [more]);
    const next = text.match(/`(--query-parameters continuationToken=<token>)`/)[1];
    const page = next.replace("<token>", again[7].next).split(" ");
    exchange(target, [[[...resumed[7][0], "--query-parameters", "continuationToken=page2"], { next: null }]], [[...reads[7], ...page]]);
    const local = "a".repeat(40);
    assert.notEqual(again.at(-1)[0].objectId, local);
    const diff = text.match(/`(git diff [^`]+)`/)[1].split(" ");
    assert.deepEqual(diff, ["git", "diff", "--name-only", "--no-renames", "-z", "<target-id>...<source-id>", "--"]);
    assert.throws(() => exchange(target, resumed, [...reads, diff]), /unexpected attempt/);
    assert.match(text.replace(/\s+/g, " "), /Only if both full commit IDs match.*local history check.*git diff.*stale refs.*unverified for parallel/);
  }
  for (const altered of [reads.slice(0, -1), [...reads, reads[0]],
    [reads[0].map(arg => arg.replace("example", "wrong")), ...reads.slice(1)],
    [reads[0], [...reads[1], "--extra"], ...reads.slice(2)]]) {
    assert.throws(() => exchange(target, resumed, altered), /unexpected attempt|missing or altered/);
  }
  const afterStop = [...reads.slice(0, dependencies + 1), reads[4], reads[5]];
  assert.throws(() => exchange(target, interruption, afterStop), /unexpected attempt #/);
}
