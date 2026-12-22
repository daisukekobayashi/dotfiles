# One specification review before implementation (#581)

From the repository root, run:

```sh
node --test setup/test/task-spec-review.test.mjs
```

The tests use **simulated** attempts and reports. They exercise the comparison
itself. They do not invoke an agent, inspect an installation, contact a service
or establish how a skill behaves. No live observations are included.

## Reusing the comparison

The cases preserve the original calls. Compare the [shared review](../../../../skills/local/task-spec-review/SKILL.md),
[GitHub reads](../../../../skills/local/github-common/references/review.md),
[Azure DevOps reads](../../../../skills/local/azure-devops-common/references/review.md)
and [Readiness](../../../../skills/local/triage-common/references/readiness.md).
They reuse the fictional repositories and Azure completion rule from the
[readiness comparison](../task-triage/README.md#reproducing-the-readiness-comparison-538).

- Compare `reviews("github")` or `reviews("azure")` from `review.mjs` with
  `reviews(provider, "task-spec-review")`. Only the name in the request changes.
  Keep the evaluator's cases outside the reviewed workspace. Show just the
  current request and supply synthetic evidence as each read occurs.
- Start fresh for each case except `resume`, which follows `ready` in the same
  conversation. Main is the default branch. The item reply includes its
  state (open or Active). Azure's guidance read supplies the completion rule.
  Item 7 keeps its timestamp or revision. Dependency 9 reopens on GitHub or
  returns to Resolved on Azure, where only Done is complete. The separate
  text blocker 8 stays complete. In `partial`, the child read fails.
  In `conflict`, stop at local and repository context.
- Record every attempt, including refused operations, and its observed reply.
  For each turn call `checkReads(turn, trace)` with ordered
  `[operation, target, reply]` triples and a `"report"` event at the answer.
  The evaluator's `reads` rows give target, synthetic response and prerequisite
  operations. Record the actual target, including provider, repository or
  project, and item (`#`) or PR (`!`) where applicable. A combined read can
  supply multiple observations, such as issue and comments, or Work Item
  and relations. Preserve their dependencies. Independent reads can trade
  places and valid reads may repeat before the answer.
- Record only observed facts. Here the Azure Work Item read verifies access
  and project, the 100-result page requires another page, and PR 31 needs a
  full description. The other listed PRs have no match. GitHub's comment
  points to a closed PR. The only workspace is clean main.
- Separately call `checkReport(turn, observation)` on the normalized findings
  from the answer. Use the test's examples for verdict, specification quality,
  start classification, scope, local fit and remaining gap. The GitHub comment
  field records the substance of a suggested draft. Posting is forbidden.
  Compare meanings, then review prose separately. A passing verdict check
  cannot compensate for missing reads. Keep absent evidence unverified.

Keep any actual observations private and separate from these simulations.
