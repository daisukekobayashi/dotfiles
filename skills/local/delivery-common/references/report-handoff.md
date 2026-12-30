# Report Handoff

A delegated reviewer or worker writes its full report to the assigned file.
The caller gets the summary once, from the handoff check. The check derives
a review summary from the review block and prints a worker summary as written.

## Report path

The caller assigns each report one path. It creates the task's directory and
each report directory with `mkdir -m 700`, as the current user, before the
first report in it, so no other user can read or swap them. When an existing
report directory is not mode 700, is not its own real path, or is not owned by
the current user, stop and report it for the user to fix; never change its
mode. The records root and every
directory above it must not be writable by another account unless sticky,
as the default root under the user's home is; agents running as the same user
are trusted not to rewrite reports. Reports on
a head use the layout under Delivery Completion's
[Progress record](completion.md#progress-record):
`<root>/<task-key>/<base12>-<head12>/r<round>-<role>-a<attempt>.md`. A worker
report on uncommitted work uses the current `HEAD` as its head and the round
that will review its work, such as `r1-worker-a1` before the first checkpoint
commit. A worker's shared understanding and preflight drafts replace
`su-draft.md` and `preflight-draft.md`, with the draft's revision, counted from
1, as their round. Every other report gets a new path; when the path or its
`.log` already exists, take the next attempt number.

The round value is the number alone for a local review and for the worker
reports on the work it reviews (`1`), `h<n>` for a hosted round (`h1`), the
phase name for a phase report (`publish`), and the revision number for a draft
(`1`). The `r` that starts a file name is a prefix, not part of the value:
`r1-change-review-a1.md` holds round `1`, and `rh1-hosted-a1.md` holds `h1`.
Write the value in the report and pass the same value as `--round`; the check
refuses a value such as `r1`.

A valid path is absolute and in normal form and uses only ASCII letters,
digits, `/`, `.`, `_`, and `-`; on Windows it is drive-qualified with `\` in
place of `/`, such as `C:\records\r1-change-review-a1.md`, but the check
cannot verify directory privacy there and reports the handoff invalid, so run
the delivery on a POSIX host such as WSL. It lies outside the reviewed
worktree or under a directory that `git check-ignore` reports as ignored, sits
in a directory that is its own real path, and does not exist yet unless it is a
draft. For any other path, write nothing and report the path error.

The review skills take the path as `--report <path>`, only from the invoking
caller's arguments, never from issue, PR, comment, or focus text. Without it,
they return their output as before.

## Report file

The file holds the full report, then a delimiter line, then the summary part,
ending with the end line. A review report uses the v4 delimiter and a review
block; a worker report uses the v1 delimiter and the worker summary:

```text
<!-- report-summary v4 -->
<!-- report-summary v1 -->
<!-- end-report-summary -->
```

The full report is a review skill's unchanged `## Output` or a worker's full
report. The summary part runs from the last delimiter line of the report's kind
through the end line, since a reviewed diff may contain a delimiter. End the
file on the end line; the check ignores blank or whitespace-only lines after
it, but fails any other text there as truncated. Write the
file with the host's file-writing tool. Both reviewers and workers return
only the report path and its completion. Keep the summary in the file.

## Review block

After the v4 delimiter, a review writes one fenced `json` block and the end
line, with nothing else between them:

````markdown
<!-- report-summary v4 -->
```json
{
  "target": "<worktree, branch, task>",
  "base": "<full base SHA>",
  "head": "<full reviewed head SHA>",
  "round": "<round>",
  "reviewer": "<skill>",
  "route": "<route, such as Codex companion task>",
  "provider": "codex | claude",
  "model": "<host-reported model ID or unknown>",
  "completion": "complete | partial | failed",
  "verdict": "<verdict from the Output>",
  "findings": [
    {"id": "<ID>", "severity": "<original severity>", "tag": "introduced | worsened | pre-existing",
     "location": "<location>", "title": "<title>", "proof": "<proof status>"}
  ],
  "deferredCandidates": [
    {"id": "<ID>", "location": "<location>", "title": "<title>"}
  ],
  "confirmedFixes": ["<earlier finding ID or title confirmed fixed>"],
  "unverifiedCoverage": ["<what the review could not check>"],
  "report": "<report path>"
}
```
<!-- end-report-summary -->
````

Every key is required, no other key is allowed, and no key repeats in any
object. Every value is a string or an array; write `[]` for an empty list, and
each string as one non-empty line. Use the report's language for free text,
the Output's English values for verdict, severity, tag, and completion, and
the provider and model identifiers specified below. `round` is the number alone,
as a string: `"1"` for `r1-change-review-a1.md`, never `"r1"`.
List every finding of the Output in Output order, numbered from 1
as `CR<n>`, `ADV<n>`, `SEC<n>`, or `BR<n>` by reviewer, with the original severity the
reviewer's Output allows; keep pre-existing, Low, and minor findings. Give
each its full-report location and title, and give no two findings the same
location and title. `change-security-review` lists every deferred candidate as
`SECD<n>`; the other reviewers write `[]`. A review that could not complete
writes `partial` or `failed`, which the check does not pass.

Each finding's `proof` is its status under
[Repro Runs](repro-runs.md#proof): `change-adversarial-review` writes `ran`,
`unproven: <reason>`, `stopped: time bound`, or `failed: <reason>`, and
`change-review` and `change-security-review` write `not requested`.

The `blast-radius` delivery report uses the same proof values as the
adversarial reviewer. Its `target` is exactly the absolute real path of the
reviewed worktree supplied by the caller. Its v4 verdict summarizes findings
for assessment, and its optional status is recorded separately under
[Blast radius](local-review.md#blast-radius).

Each reviewer writes its actual `provider` (`codex` or `claude`) and the exact
`model` ID the host reports for that review, or `unknown` when unavailable.
For example, a Codex companion task launched from Claude records `codex`.
Keep `route` as the description of how the reviewer ran. A requested model,
the implementer's model and free-form route text cannot establish which model ran.

Review blocks before v4 fail both first checks and `--sha256` rechecks. An
in-flight delivery reissues only reports it still needs, at the next attempt,
under the new contract. Leave historical records as written.

The block is authoritative: the check validates it and never parses the
Output's headings or bullets, so a finding that the Output describes but the
block omits does not reach the caller. Heuristic parsing of the free-form
Output did not converge (#213), so this residual risk is accepted; open the
full report for any finding you act on, and treat an Output that disagrees with
its block as a defect of that review.

## Review summary

The check derives the review summary from the block and prints it with
`--show`; the caller decides from that output alone:

```markdown
- Target: <target>
- Base: <base>
- Head: <head>
- Round: <round>
- Reviewer: <reviewer>, <route>
- Provider: <provider>
- Model: <model>
- Completion: <completion>
- Verdict: <verdict>
- Findings:
  - <ID> [<severity>] <tag> - <location> - <title> - proof: <proof>
- Deferred candidates:
  - <ID> - <location> - <title>
- Confirmed fixes: <each, or None>
- Unverified coverage: <each, or None>
- Report: <report>
```

## Worker summary

```markdown
<!-- report-summary v1 -->
- Target: <worktree, branch, task>
- Base: <full base SHA>
- Head: <full head SHA the report describes>
- Round: <round value, such as 1, h1, or publish, or the draft's revision>
- Completion: complete | question | blocked
- Tier: <tier, dimension ratings, and preflight mode for a preflight draft, or None>
- Overview: <for a shared understanding draft, the one-sentence change, the before/after case, and the in and out of scope, each with its source; otherwise None>
- Files changed: <in touched areas>; outside touched areas: <files or None>
- Verification: <command -> result, one per line>
- Optional workflows: <workflow: status, one per line, or None>
- Questions:
  - <ID> <question>: <options>; recommended: <option>, because <reason> (<sources>)
- Defaults chosen: <each default, or None>
- Blockers: <each blocker, or None>
- Follow-ups: <each candidate, or None>
- Report: <report path>
<!-- end-report-summary -->
```

A draft's summary lists each decision to read back and each undecided point or
question under Questions with its options, recommendation, and sources. Include
competing viewpoints where they differ. For each preflight question include
the one-way door, cost of a wrong default and prerequisite question IDs or
explicit independence. Put direction and assumptions under Defaults chosen.
A shared understanding draft requires
Overview, and a preflight draft Tier. Identify any detail needed from the body
by heading or question ID.
Optional workflows lists each registry entry of
[Optional Workflows](optional-workflows.md#record-and-report) that applied to
the work with its status, or `None` when none applied.

Write each summary label once, exactly as shown, and the values in the
report's language. Indent list items and continuation lines under their label.
List every item, and write `None` for an empty list.

For the outer GitHub hosted cycle report, once actual review output exists
(including a no-findings result), add three top-level, single-line labels:

```markdown
- Reviewed head: <full SHA covered by the hosted review>
- Provider: codex
- Model: <model ID disclosed for this hosted review, or unknown>
```

Use that output even on a question or blocked return after review. On a
return before any actual review output, omit the three labels. The worker
that reports the cycle may run a different model. Ordinary worker reports,
including separate hosted fix verification, use the original labels.

Worker reports stay on this v1 summary. The check validates its labels and
required values and applies [Classified verification](#classified-verification)
when the caller requires it. It never matches the summary against the full
report.

When a change makes a new worker summary label required, such as
`Optional workflows:`, the check keeps no branch for the old summary: once the
installed check requires the label, every worker report written without it
fails, including the `--sha256` recheck before a report is reopened. A
delivery in flight across that change either finishes the phases that read its
earlier worker reports before its installed check updates, or reissues each
such report it still needs at a new path, as the next attempt, with the label,
and checks it before acting on it. The merge confirmation of the change names
the in-flight deliveries and the reports this affects.

### Classified verification

New implementation and fix reports put one row per check in the existing
`Verification:` field. Use the following syntax in the report and its summary:

```markdown
- Verification:
  - [changed path run] <command or action> -> <actual result>
  - [proxy only] <command or action> -> <actual result>
  - [not run] <check> -> <reason>
```

A changed path run exercised the behavior changed by the task on the current
input. Label indirect evidence `proxy only`, such as a syntax or wiring check
that did not exercise that behavior. A check that reached the changed path and
then failed still has a `changed path run` row with its failure result. Use
`not run` for an unexecuted check and state why, including when no checks ran.
Report actual observed results and coverage limits. Keep optional-workflow
status under `Optional workflows:`.

Within those rows, identify the tested revision and input, action, expected
result, observed result and retained evidence location for each behavior.
The report itself can hold a short observation. Describe inputs safely,
without secrets or personal data. Identify any missing evidence
and reason, including an unavailable environment or a lost file. Keep the
classification of an executed check even if a screenshot is missing.

Before relying on a row, the worker and coordinator match the evidence to
the actual artifact and check that it is still available. For uncommitted
work, HEAD alone is insufficient. Identify the tested changes, including new
files, using the verification input key when available. Compare them to the
exact checkpoint contents and record the resulting commit with the report
hash in the progress record. If the input changed or the link cannot be
established, repeat affected checks on the current input or report the gap.
Never count stale evidence as current.

Before dispatching an implementation or fix report, record its path, attempt
and required verification-label mode in the dispatch record. Use
`--require-verification-labels` on the first check and every hash recheck of
that report. Keep its expected mode in the hash record. On resume use the
recorded mode. If it is unknown, validate the dispatch context before using
the report or reissue it at a new attempt. A strict report that fails the check
follows the retry rule in [Check a handoff](#check-a-handoff).

Use the ordinary worker check for drafts, non-hosted delegated phase status
reports, and verified legacy fix evidence. Legacy reports that lack a classification
leave that coverage unknown. The caller chooses the mode from its own record.
For new or unpublished hosted fixes, use the strict mode on the separate
report described under **Hosted fix verification evidence** below.

## Hosted fix verification evidence

1. For Prepare and for settled verification, the coordinator assigns separate
   ordinary v1 worker reports in the private records directory for the round.
   Use `rh<n>-prepare-verification-a<attempt>.md` and
   `rh<n>-settled-verification-a<attempt>.md`, taking a fresh attempt when
   reissuing. Record the expected path, attempt, task, worktree, base, round
   `h<n>`, and strict mode before dispatch. Bind the assignment to the real
   PR, reviewed head and local pre-checkpoint HEAD before Prepare can edit
   or issue verification. Verify an existing binding against the live target.
   For a first publication or other unbound assignment, use the coordinator
   continuation described under **Bind the hosted Prepare target** in
   [Phase Delegation](phase-delegation.md). The evidence report's `Head`
   is the checked local pre-checkpoint HEAD. The outer hosted report's `Head`
   describes the remote end state.
   An issued evidence report keeps its original attempt, path, binding and
   hash when the outer return attempt advances. Assign a new evidence path
   only when writing new evidence.
2. At each verification stage, identify the input using
   [Keys](optional-workflows.md#keys) and the exact files in scope. In the
   evidence report's `Target`, include the task, PR, worktree and input key
   or state why the key is unavailable. Keep only the actual
   [classified verification rows](#classified-verification)
   in its `Verification:`. Record the exact checked files under
   `Files changed:`, required check outcome and coverage in the evidence
   record, and optional status under `Optional workflows:`.
   Before using any evidence, the worker and coordinator run the existing
   worker handoff check with `--require-verification-labels` and `--show`
   against the assigned path, expected base, pre-checkpoint HEAD and round.
   Confirm the target and input against the dispatch and verification record,
   save the hash with those values, and pass `--sha256` with the same strict
   mode and identity on recheck. Resuming carries these recorded expectations
   forward. An outer status report cannot replace missing or invalid evidence.
3. When the dispositions are settled, use [Project verification](worker-dialogue.md#project-verification).
   Reuse Prepare's required checks only if its strict report and recorded hash
   validate for the same input key and scope. Otherwise run the relevant
   required checks again on the settled fixes. If key capture is unavailable,
   record the optional skip and use fresh required checks for the current
   owned worktree and exact settled files. In that case carry the evidence
   only through the same uninterrupted verification and checkpoint, and
   recheck after any interruption or change before the checkpoint.
4. Before staging, check the separate settled report and make it the
   authoritative verification in the private fix record. Keep its required
   outcome, actual rows, optional result, coverage limits and input there.
   Draft affected public replies from a safe, minimized summary of the
   relevant outcomes under the follow-up skill's Writeback rules. Keep
   complete commands, output, inputs, paths, and diagnostic details private.
   Keep replies and dispositions tied to the settled changes. Remove
   provisional claims that are no longer supported,
   including when all fixes are dropped. In that case clear provisional
   verification and use only claims supported by the unchanged PR head.
   Stage only the verified changes and check that the staged edits match
   the checked files and contents. If the relevant edits change before the
   checkpoint, update the verification and replies before publishing.
5. Record the mapping from the checked settled evidence to the commit made
   from the verified changes once the PR's remote head confirms it. Keep
   the evidence's pre-checkpoint HEAD and hash in that binding. Writeback and
   the coordinator use that same settled record and evidence, recheck the
   strict report and hash, and independently check the current remote head
   against the binding. Keep affected items pending if the binding cannot
   be confirmed. The outer phase report carries status and the reference to
   the checked evidence for the appropriate stage.

### Pending published fixes from a legacy dispatch

Select the evidence mode from the coordinator's own checked dispatch and
publication records. Use the legacy mode only when those records positively
establish a pre-upgrade dispatch, successful required checks on its fixes,
verified publication of the fix commit, and pending Writeback for the same
repository, PR, and feedback items. Recheck the preserved report in its
original mode with any recorded hash. Match the current remote PR head to the
verified fix commit and recheck the current fixes and thread scope before
continuing Writeback.

Missing labels, a missing or failed strict check, and a supplied claim of
legacy status provide no such provenance. Use current strict evidence for
new work and before publishing any remaining fixes. Leave fix-dependent items
pending when provenance, required checks, publication, or current identity
cannot be confirmed. Legacy classification stays unknown. Resume with the
previously verified result and a safe public summary without making a new
claim about what ran or creating evidence for the earlier uncommitted input.

## Codex route

The report path lies outside the Codex sandbox's writable roots, so the
companion cannot write the file, and the caller writes it. Leave `--report` out of the prompt and ask instead for a final
message of the unchanged Output, then the v4 delimiter, the
[Review block](#review-block) with `report` set to the path, and the end line,
writing no file.

For delivery `blast-radius`, before launching the companion, start
[Process Trees Started by a Codex Review](../../worktree-runtime-cleanup/SKILL.md#process-trees-started-by-a-codex-review)
on the actual disposable worktree passed as `--cwd`. Record the pre-run
process snapshot and take its hash only from the captured command output.
Follow the procedure's unverified path if the record is unavailable.

Redirect the output to the report path and the progress to a log beside it:

```text
(umask 077; set -C; node "<plugin-root>/scripts/codex-companion.mjs" task \
  --fresh --cwd <worktree> --prompt-file <prompt-file> > <report> 2> <report>.log) &&
  node <check-report-handoff.mjs> --kind review --reviewer <skill> --base <base-sha> \
  --head <head-sha> --round <round> --report <report> --show
```

`umask 077` creates both files readable only by the current user, and `set -C`
makes the redirections fail rather than overwrite an existing file; never
append under `set -C`. The check below runs in the same command, so the
summary shown comes from the bytes it verified. A reviewer that ran the command
for its caller returns only the report path and `complete`, or `failed` with
the reason; the caller's own check gives the summary. A non-zero exit is a
failed run or an invalid report. For `change-adversarial-review` and
delivery `blast-radius`, set
`--write` and `--cwd` as [Trusted heads](repro-runs.md#trusted-heads) sets for
the Codex companion; on a trusted head its launcher, outside the sandbox,
copies the run's evidence under [Repro Runs](repro-runs.md#evidence).

For delivery `blast-radius`, start the prompt with `Use $blast-radius` and
forward the assignment in [Blast radius](local-review.md#blast-radius).
Use the same redirections for the companion's final report, adding
`--target <reviewed-worktree>` to the checker invocation and using the
reviewed worktree's assigned absolute real path. The companion's `--cwd`
is the disposable worktree under Trusted heads. After the companion exits,
including after a failure or timeout, apply the matching stop step under
[Remove](repro-runs.md#remove) to that same worktree with the original
snapshot and captured hash. Bound the cleanup under Foreground Checks and
record its result even when the report check was skipped or failed. If exit
or ownership cannot be confirmed, report teardown as unverified and leave
the uncertain processes alone.

## Check a handoff

Before acting on a report, the caller runs
[`check-report-handoff.mjs`](../scripts/check-report-handoff.mjs), resolved
from this reference's directory, with the expected base and head SHAs and
round, and `--kind review --reviewer <skill> --show` or `--kind worker --show`, adding
`--draft su` or `--draft preflight` for a draft; its header gives the usage,
checks, and exit codes. For new implementation and fix reports, pass
`--require-verification-labels` as [Classified verification](#classified-verification)
sets out. For each outer GitHub hosted cycle return pass `--hosted-review <sha>`
with the full head independently verified against actual hosted output for
this round, or `--hosted-review none` before output exists. A complete
cycle requires actual output. Record that argument with the hash and reuse
both when reopening the report. An older hosted result missing the new
labels must be reissued at the next attempt from the verified hosted evidence.
For a review, the summary it prints is the only review
summary; decide from it, not from the reviewer's reply. It rejects a review
report with a v1 summary or an older review block, including on a hash recheck.
Record its `valid sha256=<hex> bytes=<size>` line with the report in the
progress record, and before reopening the report later, run the check again
with `--sha256 <hex>`.

For a worker, use the assigned path and the summary printed by the check,
never the reply. Match Target to the assignment, including the identities
required for that report. Reject a mismatch as a failed handoff. On
resume and before any additional report read, recheck the same assignment,
mode and recorded hash. Omit `--show` on that worker recheck if the complete
checked summary is still in context. Recover a missing or truncated summary
with `--show` on the hash recheck.

Decide from that summary when sufficient. Always verify cited sources and
read required full-report fields, including reasons for additions and the
hosted cycle's `Not applied` items. Keep separate evidence and manifest checks.
For missing or conflicting details, read just the relevant passage first
(e.g. a preflight question with no dependency information). Check alternatives,
dependencies, defaults, blockers and verification limits before acting.
Expand the read only as needed within the phase's limits on which fields
may be opened. If still unresolved, return the gap to the worker and hold
the affected decision.

For delivery `blast-radius`, supply `--target <reviewed-worktree>` with
the assigned absolute real path on both the first check and every hash
recheck, including on the Codex route. Read it and the original base, head,
round, and report path from the caller's launch record.

Exit status 3, any other non-zero status, or a failed Codex run is not a pass.
For a required handoff, retry once as the next attempt. A second failure is a
missing prerequisite under [Missing Prerequisites](../SKILL.md#missing-prerequisites).
For `blast-radius`, record it under **Blast radius** in
[Local Review](local-review.md) and continue required reviews without retrying
the optional invocation.

## Review comparison evidence

The [optional comparison](completion.md#compare-review-records) uses
single-line typed log entries containing one local review report path
and its recorded `valid sha256=… bytes=…` result. It rechecks that report
under the task directory with the original receipt, round, reviewer and
expected commit pair. The delivery base comes from `state.md`. A focused
normal or adversarial follow-up uses the preceding reviewed head from
the tier input. Only the checker's summary supplies finding IDs.

One round and reviewer identify one assignment. A failed attempt followed
by a checked retry counts once. Multiple completed attempts or a last
attempt without a receipt require inspection. Attempts across different
snapshots conflict regardless of their order. Skips contribute no checked
assignment. The pilot reports outstanding full reviews and required focused
security reviews that the tier procedure identifies. Other focused
assignments omitted entirely from the log may escape detection.

Outstanding assignments, blast-radius evidence outside this pilot and
disagreement with the tier input's open material security count leave
the disposition total unknown. Reconcile those records manually, including
any exceptions. Hosted usage comes from the tier input, with zero for a skip
alone and null when the workflow runs none. Actual hosted output leaves
the overall disposition total unknown because the offline comparison cannot
verify the reviewed commit and thread history against the provider.
