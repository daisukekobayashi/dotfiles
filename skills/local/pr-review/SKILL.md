---
name: pr-review
description: Use only when the user explicitly names pr-review. Assess one GitHub or Azure DevOps pull request in the current repository before merge. Return a local verdict without posting or requesting a review.
disable-model-invocation: true
---

# PR Review

Only an explicit user request for `pr-review` authorizes this read-only
assessment. A natural-language request without the name, delegation alone,
or another skill cannot activate it. Preserve the original target and
limits on delegation. Never redirect a retired or unavailable named call.

Report locally. Do not submit reviews, votes, approvals, comments, requests
for changes or reviewer requests. Never resolve threads, create, complete
or merge PRs, edit files, apply fixes, install dependencies, edit manifests
or lockfiles, create or switch branches, checkout, commit or push.

## Resolve one PR

1. Check `git status --short --branch` and local git remotes. Match the
   request to one service and current repository before any service read.
   A number or installed package cannot select the service. Stop and ask
   on ambiguity. Reject a foreign URL or conflicting identity before reading
   that target, even if the same PR number exists locally.
2. Require the selected provider and guide in this installed catalog:
   - GitHub uses `github-common` → `references/pr-review.md`.
   - Azure DevOps uses `azure-devops-common` → `references/pr-review.md`.

   Check profile or bundle records where present. Stop if excluded, missing,
   stale, of uncertain ownership or from another installation. Never follow
   a link back to the source catalog, search other roots or substitute a
   different provider. Use existing access only.
3. Apply that guide's identity checks. Accept a PR ID, matching URL or,
   if omitted, the unique PR for the current branch. Ask for an ID or URL
   if unresolved. Bind all reads to that service, repository, PR and
   revision. Verify returned identities and stop on conflict. After an
   interruption or change of target, confirm the latest request and
   recheck identity and revision before reusing evidence. Discard stale
   evidence and read the current diff again if the revision changed.

## Assess the change

- Follow the selected guide for metadata, diff, linked work, CI or policies
  and feedback. Report unavailable evidence explicitly. Never infer success
  or thread resolution from missing information. Without the target or
  diff, report the blocker and stop.
- Read applicable repository instructions such as `AGENTS.md`. Use `rg` and
  `rg --files` first to trace touched files, callers, tests, configuration,
  schemas, migrations and runtime paths. Judge the PR diff. For the current
  branch, inspect the working tree too and distinguish uncommitted changes
  from PR findings. A local fix does not fix the PR. For other branches,
  use the fetched evidence and local context without switching branches.
- For large changes prioritize risk using diff size, critical paths, linked
  requirements, checks and threads. State inspected and uninspected areas.
- Run only safe, focused, lightweight local checks. On Azure DevOps,
  require a relevant command made clear by repository guidance. On GitHub,
  repository instructions or scripts must make the relevant command clear.
  On failure stop further verification,
  identify the likely cause and include it in the report. Say which checks
  were skipped and why.

## Verdict and report

Use the user's language. Lead with findings. Report these sections in order:

1. **Findings** — severity, title, file and line (or hunk), impact, evidence
   and recommended fix. If none, say no blocking findings were found.
2. **Issue Alignment** (GitHub) or **Work Item Alignment** (Azure DevOps)
   — compare the diff with the linked requirements and PR description.
3. **Test Gaps** — missing tests, CI, build or policy failures, skipped
   verification or none found.
4. **Review Comments State** — unresolved, stale, duplicate or resolved
   feedback, or state that thread resolution was not verified.
5. **Residual Risk** — remaining merge risks and uninspected areas.
6. **Verdict** — choose one with a one-sentence reason:
   - Request changes equivalent for blocking issues such as regressions,
     data loss or corruption, security problems, CI failures, broken
     migrations, operational risk or unmet requirements.
   - Comment equivalent for non-blocking concerns such as maintainability,
     small test gaps, naming or style. Never block on preference alone.
   - Approve equivalent only if no blockers remain and any gaps or risks
     are clearly non-blocking.
7. **Suggested GitHub Comment** or **Suggested Azure DevOps Comment** —
   include a short paste-ready draft only for request changes equivalent
   or significant gaps. Never post it.
