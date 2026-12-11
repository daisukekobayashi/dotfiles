---
name: verification-audit
description: Use only when the user explicitly invokes verification-audit to audit one repository's verification once.
disable-model-invocation: true
---

# Verification Audit

Run only when the user explicitly invokes `verification-audit`, such as
`$verification-audit` in Codex or `/verification-audit` in Claude Code.

Audit one repository once. Find which consequential check ordinary use never
runs, and close the gap that history justifies. An audit may close no gap.

## Scope

- The main application, its primary CI workflow, and its local entry points in
  depth. List other CI workflows only.
- Deploy and publish workflows stay read-only.
- Add no dependency without the user's approval.

## Start from two questions

1. **What does each ordinary entry point run?** Read the local entry points
   (scripts, task runners, documented commands) and the primary CI workflow, and
   list the checks each one actually calls. Derive the set a rule defines with
   the repository's tooling, not by hand, and include tracked and new untracked
   files, for example with `git ls-files --cached --others --exclude-standard`.
   A check one entry point runs and another skips is a finding.
2. **Where is a mechanically decidable rule or list kept by hand?** Look in
   agent instructions, docs, and comments for rules a tool could decide, and for
   lists that must match the tree. A rule that only prose and review enforce is
   a finding.

Use the verification layers (codebase shape, static analysis, tests, formal
methods, runtime checks, feedback loops) only as prompts for these questions.
Formal methods and runtime checks stay candidates; do not build them here.

## Record

Keep the record in the conversation or temporary storage, never in the
repository. For each finding record:

- the layer, the gate if any, and its local and CI invocation;
- the gap and its harm;
- recurrence, separately from severity: `recurred`, `once`, or `unknown`,
  with the history that shows it (commits, diffs, reverts), not a count of
  fix commits;
- why existing checks passed it.

Also record judgment points and your own errors.

## Close at most one gap

Close a gap only when history shows harm or recurrence and a tool can decide
the rule. Pick the one with the strongest evidence. If none qualifies, close
none and say why. Report the rest as candidates.

A gate must:

- reject a known bad case and accept a nearby valid case;
- run from the ordinary local entry point and from CI;
- fail under a mutation that breaks the rule;
- pass a **challenge case** chosen apart from the gate: before writing the
  gate, write down one bad and one valid case taken from history or the rule's
  text that the implementation did not suggest, then run them.

Change only the gate, its wiring into the entry points, and its tests.

## Re-audit

On a later audit, start from the earlier gates and filed follow-ups, and
recheck that each gate is still called from the ordinary entry points.

## Report

Report the findings, the gate and its evidence (commands, exit status, the
challenge case), the candidates left open, and the judgment points. Offer
`create-verification-skill` only when the audit found product behavior worth
rerunning; otherwise do not mention it.
