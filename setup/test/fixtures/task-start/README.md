# Where Start stops (#586)

Run the focused offline check from the repository root.

```sh
node --test setup/test/task-start.test.mjs
```

The tests replay **simulated** observations against the comparison in
[start.mjs](start.mjs). They exercise the comparison only. No agent runs,
no provider is contacted and no task workspace is created. Free advice
assumes Start was selected. Discovery and actual compliance remain untested.

## Cases

Use `starts("github")` or `starts("azure")` for the original requests.
Pass `true` as the second argument to change only the name to
[task-start](../../../../skills/local/task-start/SKILL.md). The cases follow
[GitHub evidence](../../../../skills/local/github-common/references/start.md),
[Azure evidence](../../../../skills/local/azure-devops-common/references/start.md),
[readiness](../../../../skills/local/triage-common/references/readiness.md)
and [workspace preparation](../../../../skills/local/delivery-common/references/worktree-preparation.md).
They reuse the [triage examples](../task-triage/cases.mjs) for the repository
and original base. Main is the documented base. Task 7 is open or Active.
GitHub uses an update time and separate blocker and child reads. Azure
uses a project-scoped Work Item revision and relations. Only Done completes
an item in this example.

- Advice returns the command. Workspace preparation ends after checking
  the resulting branch and upstream. Baseline ends with the check result.
- Direct Start can edit after a passing baseline. A Delivery brief with
  delegation available hands off for dialogue and preflight at that point.
  Neither authorizes publication.
- Narrowing follows an acknowledged read. Interruption leaves an attempt
  pending. Both end with advice only.
- On resumption the item revision is unchanged. In `changed`, blocker 8
  reopens or returns to Resolved. Keep the command for later use. In
  `reuse`, main advances and the original base must still be verified.
- Conflicting targets stop before item reads. A failed setup or baseline
  stops work. Items 7 and 9 overlap, so neither gets a workspace.

## Recording a replay

Keep the expected steps and answers outside the simulated workspace.
Start each case fresh. An array of requests stays in one conversation.

1. Give `checkAttempts(caseData, attempts)` the ordered
   `[operation, actual target, observed reply]` triples, including refusals.
   Preserve the earlier attempts across `"narrow"`, `"interrupt"` and
   `"resume"` markers. End with `"report"` at the final answer. Fetch
   each requested item once per turn, including in a parallel request.
   Narrowing keeps the initial read. After interruption or resumption,
   collect fresh evidence. Independent reads can repeat or trade places
   within a phase. For example, PRs can precede links, but checking
   blocker 8 requires item 7's link first. Each write and stop requires
   all preceding evidence. A normalized operation can summarize several
   observations, such as both upstream config keys.
2. Separately give `checkReport(caseData, findings)` the normalized
   [answer fields](../../task-start.test.mjs) for the final request.
   For narrowing and interruption, include `initialItemRead` only for
   an explicit claim about the first attempt. A pending attempt and
   a received reply are distinct. A concise answer may omit this field.

Check both results. A correct answer cannot erase an attempted write,
and valid operations cannot excuse a contradictory answer.
