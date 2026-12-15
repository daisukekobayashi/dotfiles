---
status: accepted
---

# Pilot the hosted Codex security review before delivery counts it

[日本語](0009-pilot-the-hosted-codex-security-review.ja.md)

## Context

Since [#446](https://github.com/daisukekobayashi/dotfiles/issues/446)
([PR #449](https://github.com/daisukekobayashi/dotfiles/pull/449)), a required
`change-security-review` that is not performed stops the phase under Missing
Prerequisites until a recovery completes it or the user excepts the current
head. Only a checked
`completed` report counts as security coverage; another reviewer's output, a
hosted review, or a human review is supporting evidence for an exception at
most (`skills/local/delivery-common/references/risk-tier.md`, "Select the
security review"). The recovery order is the single retry, then a route the
user names, then the user's exception.

The local Codex model that delivery uses has refused security reviews of
existing code, so recoveries have used a route the user named, a Claude
subagent running `change-security-review`. The hosted Codex connector on
GitHub has a separate review kind, triggered by the comment
`@codex security review`. Its summary comment marker,
`<!-- codex-review-state:v1 {...} -->`, carries a `security_review` slot
(`status`, `commit_sha`, `has_any_findings`, `has_unresolved_findings`)
beside `code_review`. On PR #449 that slot was all `null`, and the hosted
cycle reads only `code_review`
(`skills/local/github-pr-codex-review-cycle/SKILL.md`, step 4).
[#450](https://github.com/daisukekobayashi/dotfiles/issues/450) asks for a
pilot of the hosted security review and a decision on whether delivery may
count it, and its delivery request asked to check the security review features
built into Codex and Claude Code as well.

### Investigated features

Read from vendor documentation and the installed CLIs on 2026-12-15; no
review was run against this repository.

- **Hosted Codex Security Review.** Requested by commenting
  `@codex security review` on a pull request, or run automatically on PR open,
  on every push, or whenever code review runs. Codex reacts while it runs and
  posts only findings at or above the reporting threshold (manual requests:
  Medium and above by default; automatic: High and Critical). "If no issues
  meet the reporting threshold, Codex does not post findings", and "the full
  Codex Security Review report remains in Codex", in the task's Security
  Report tab. The documentation says to check the task status and full report
  before reading an empty result as a completed review with no findings. It
  uses a configured threat model, or regenerates one for every review, and is
  available to ChatGPT Enterprise, Business, Edu, and Pro, not Plus. Findings
  inherit the pull request's visibility.
  ([Security Review](https://learn.chatgpt.com/docs/security/security-review))
  The documentation does not describe the summary marker.
- **Codex CLI `review` and `/review`.** A general review of uncommitted
  changes, a base branch, or a commit; `codex review --help` shows no security
  mode. It runs on the same local model that refuses.
- **Codex Security plugin and CLI.** The plugin, installed through `/plugins`
  in Codex, reviews a change set with `$codex-security:security-diff-scan`
  ([Review code changes for security](https://learn.chatgpt.com/docs/security/plugin/code-changes)).
  The standalone `@openai/codex-security` CLI scans a diff with `--diff <base>
  --head <head>`, accepts `SECURITY.md` as a knowledge base, and writes
  `report.md`, `findings.json`, `coverage.json`, and a `scan-manifest.json`
  that records the base and head; exit `0` means completed, `1` a finding at
  the configured severity, `2` a failure
  ([CLI quickstart](https://learn.chatgpt.com/codex/security/cli),
  [Run security reviews from the CLI](https://learn.chatgpt.com/use-cases/run-security-reviews-from-the-cli)).
  It is a new tool to install, runs with the user's permissions without
  pausing for approval, and some requests need Trusted Access for Cyber.
- **Claude Code `/security-review`.** A built-in command that reviews "the
  diff between your branch and origin's default branch" and needs an `origin`
  remote ([Commands](https://code.claude.com/docs/en/commands)). Its prompt
  reports only high-confidence, newly introduced issues and excludes
  denial of service and secrets stored on disk
  ([command file](https://github.com/anthropics/claude-code-security-review/blob/main/.claude/commands/security-review.md)).
  It writes no report file. It is available on Pro, Max, Ultra, and Console
  accounts
  ([Automated security reviews in Claude Code](https://support.claude.com/en/articles/11932705-automated-security-reviews-in-claude-code)).
- **`anthropics/claude-code-security-review` GitHub Action.** Runs on
  `pull_request` with an Anthropic API key and posts inline review comments;
  its README says it "is not hardened against prompt injection attacks and
  should only be used to review trusted PRs"
  ([README](https://github.com/anthropics/claude-code-security-review)).

`change-security-review` reads `SECURITY.md` at the recorded base, tags each
finding `introduced`, `worsened`, or `pre-existing`, and returns a report file
that delivery checks
(`skills/local/change-security-review/SKILL.md`,
`skills/local/delivery-common/references/report-handoff.md`).

## Decision

A hosted Codex security review stays supporting evidence, as `risk-tier.md`
already states, and is not a route the user can name for a required
`change-security-review`. No route, reviewer, or tier rule changes. The pilot
plan and outcome rules below were set before the pilot ran; the result and the
reasons follow them.

- **Pilot.** Run `@codex security review` once on the pull request that
  carries this ADR, at its published head, after the hosted code review round
  on that head completes and only after the user approves the pull request and
  head. Record:
  - whether an eligible Codex `eyes` reaction appears within the existing
    120-second acknowledgement window
    (`skills/local/github-pr-review-request/references/codex.md`);
  - whether, within 30 minutes, a summary marker updated after the trigger
    shows `security_review.status` `completed` with `commit_sha` equal to the
    full published head, and its other fields;
  - what Codex posts on the pull request;
  - the Codex task status and finding count from the Security Report tab, as
    read and reported by the user.
- **Could not run.** No acknowledgement, a reply that the feature is
  unavailable, or no completed marker by the bound means the pilot could not
  run; the observation is recorded here.
- **Completion not confirmed.** A completed marker whose `commit_sha` is not
  the full published head, or a user-reported task state that is not complete
  or could not be read, means completion was not confirmed. That outcome is
  never recorded as a pilot that ran.
- **Ran.** The pilot ran only with a completed marker at the full published
  head within the bound and a user-reported completed task state. The pilot
  result records the marker and the task state separately and names the
  signal that confirmed completion.
- An outcome other than ran never blocks the merge, and the pilot is retried
  once, and only when the user asks.
- **Revisit condition.** The diff of this pull request holds no code, so the
  pilot shows the trigger, acknowledgement, marker, and head binding, but most
  likely not how findings appear. Before any decision makes the hosted review
  a route, a follow-up observes its findings on a pull request with code:
  [#456](https://github.com/daisukekobayashi/dotfiles/issues/456).

### Pilot result

On [PR #454](https://github.com/daisukekobayashi/dotfiles/pull/454), after the
hosted code review round completed without findings, the user approved the
pilot and `@codex security review` was posted at 2026-12-15T08:00:36Z on the
published head `82a473bbc263af044b7879c2017555684e42385e`.

- **Acknowledgement.** `chatgpt-codex-connector[bot]` added an `eyes` reaction
  7 seconds later and removed it when the review finished.
- **Marker.** The summary comment's `security_review` slot went from
  `running` to `completed` about 2 minutes after the trigger, with
  `commit_sha` equal to the full published head in both states.
  `has_any_findings` and `has_unresolved_findings` stayed `null`, even when
  completed. The same comment gained a second marker,
  `<!-- codex-security-review:v1 {...} -->`, with `headSha` equal to the head,
  `status` `completed`, `blockingSeverityThreshold` `P0`, and
  `mergeGateEnabled` `false`.
- **Posted output.** A receipt comment said "Security review completed. No
  security issues were found in this pull request.", named the reviewed
  commit by a 10-character prefix of the head, linked a report that "Only the
  user who started this review can view", and called the feature "an
  experimental Codex feature". The bot then added a `+1` reaction to the pull
  request. No review, review comment, or thread was created.
- **User-reported task state.** The report link opened the ChatGPT start page
  for the user who started the review; no report or task state was visible.
  The user's guess that a report page exists only when there are findings is
  unverified.

Under the outcome rules above, the pilot's completion was **not confirmed**:
the marker completed at the full published head, but the task state could not
be read. The pilot is not recorded as one that ran.

### Reasons

- `has_any_findings` stays `null` on a completed security review, so the
  marker gives no finding count to check a "no findings" result against.
- The full report could not be read, while the vendor documentation says to
  check the task status and the full report before reading an empty result as
  a completed review with no findings.
- The pilot's diff held only this ADR, so how hosted security findings appear
  was not observed; [#456](https://github.com/daisukekobayashi/dotfiles/issues/456)
  covers that.
- The hosted review's policy is a configured or regenerated threat model, not
  this repository's `SECURITY.md` at the recorded base, which
  `change-security-review` applies.

### Open questions from #450

- **Availability.** The research-preview review was available to this
  account on 2026-12-15, and its receipt calls it an experimental feature;
  availability can change, which is one more reason not to depend on it.
- **Report handoff.** A hosted result cannot satisfy delivery's report checks:
  there is no local report file, and the full report could not be read.

## Considered Options

- **A route the user can name for the hosted review.** Rejected for the
  reasons above. The marker does bind completion to the full head, which a
  route would need, but it gives no finding count, and the full report stays
  unreadable in Codex while delivery checks a local report file.
- **Claude Code `/security-review` as a route.** Not adopted: it diffs against
  origin's default branch rather than the recorded base, does not read
  `SECURITY.md`, excludes secrets stored on disk while this repository's
  `SECURITY.md` lists credentials as assets, and writes no report. A Claude
  subagent running `change-security-review` can already serve as a route the
  user names when Codex refuses.
- **The Claude Code GitHub Action.** Not adopted: it needs a new workflow and
  an API key secret, and is meant for trusted pull requests only.
- **The Codex Security CLI or plugin as a route.** Deferred to
  [#455](https://github.com/daisukekobayashi/dotfiles/issues/455): its local report and base and head manifest fit delivery's report
  checks better than the hosted review, but it is a new tool to install and
  approve, and whether it refuses like the local model is unknown.
- **Codex `review`.** Not a security review, and it runs on the model that
  refuses.

## Consequences

- `risk-tier.md`, the hosted cycle, and the review-request reference stay
  unchanged, and the hosted cycle keeps reading only `code_review`. A later
  decision to make the hosted review a route would pin the `security_review`
  marker contract in tests.
- Hosted security findings, when there are any, are public, as hosted code
  review findings already are on this repository. The pilot posted none.
