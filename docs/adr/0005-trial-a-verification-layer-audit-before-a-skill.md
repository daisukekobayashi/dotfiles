---
status: accepted
---

# Trial a verification-layer audit before writing a skill for it

[日本語](0005-trial-a-verification-layer-audit-before-a-skill.ja.md)

## Context

The skill set aims to let each consuming repository replace agent judgment
with deterministic checks, keeping rules, skills, and review for what no tool
can judge. Its layers, after Lauren Tan, are codebase shape, static analysis,
tests, formal methods, runtime checks, and feedback loops.
[#392](https://github.com/daisukekobayashi/dotfiles/issues/392) covers the
reactive path, from one review finding to one gate. Nothing covered the
proactive path, finding and filling missing layers before a defect appears.
A read-only review of the first proposal rejected writing an audit skill up
front: without cases it would become a checklist, which adds agent judgment
instead of removing it.

[#398](https://github.com/daisukekobayashi/dotfiles/issues/398) therefore ran
the audit by hand on this repository and on a private consuming application.
A short brief drove both runs. It set the audit scope and the record columns
(layer, gate, local and CI invocation, and a gap with its harm, recurrence,
and why existing checks passed it). It also required gap evidence from
history rather than fix-commit counts, a gate that rejects a known bad case,
accepts a nearby valid case, and runs from the ordinary entry point, and
layers 4 and 5 only as candidates. The audit records stayed outside both
repositories.

- **This repository.** The ShellCheck file list was written by hand in three
  places, and 51 tracked shell files were outside it.
  [PR #400](https://github.com/daisukekobayashi/dotfiles/pull/400) derives the
  set from `git ls-files` in `scripts/check-shell.sh`. The auditing agent
  first counted shell files by extension and missed 39 files without a shell
  extension.
- **The consuming application.** Two "never" rules existed only as prose in its
  agent instructions. One had a harmful instance that only human review
  caught; the other stayed in the tree for about two and a half months. A test
  in its existing runner now scans for both. The implementing agent's own
  mutation and nearby valid cases missed a false negative, which an
  adversarial review proved by running it.
- **Both.** Local entry points and CI ran different sets of checks, kept as
  hand-copied lists. A machine-checkable rule or list was written as prose
  instead of a derived check. Neither repository had a concrete gap that
  needed formal methods or runtime checks.

The maintainer has further repositories whose verification grew ad hoc, and
wants one initial pass in each. The maintainer is not familiar with formal
methods, so they will not be used unless an agent proposes them. Upstream
pstack ships `create-formal-verification-skill`,
`maintain-formal-verification-skill`, and `statechart` for that, and offers
them once at setup and when a question concerns a race or an invariant.
[ADR 0004](0004-adopt-pstack-principles-through-an-index.md) classified the
upstream principles, but the upstream workflow skills were ported one at a
time, and the formal verification skills, `statechart`, and the feature-map
examples of `create-verification-skill` were not ported, with no recorded
reason.

## Decision

- **The audit becomes an experiment, not a skill yet.**
  [#404](https://github.com/daisukekobayashi/dotfiles/issues/404) compares a
  candidate one-time audit skill with the brief that drove both runs, under the
  same conditions with `evaluate-skill`. The skill is written only if it does
  better than the brief. The candidate starts from the two questions both
  records answered: what each ordinary entry point runs, and where a
  mechanically decidable rule or list is kept by hand. It allows an audit that
  closes no gap, requires a challenge case chosen apart from the gate's
  implementation, and keeps its record temporary. The brief stays in that
  issue until then.
- **Recurring builders.** Local and CI parity recurred, and this repository's
  part is [#403](https://github.com/daisukekobayashi/dotfiles/issues/403), one
  verification entry point for local use and CI. Turning a prose rule into a
  derived check also recurred; it becomes one of the audit's questions, not a
  global rule. Builders seen once are not filed: type-checking the `.mjs`
  scripts, test helpers that inherit the environment, a documented manual
  check that nothing runs, and browser tests outside CI.
- **Formal methods reach the maintainer through an agent's proposal.**
  [#402](https://github.com/daisukekobayashi/dotfiles/issues/402) classifies
  the upstream pstack workflow skills the way ADR 0004 classified the
  principles. It decides how the formal verification skills, `statechart`, and
  the feature-map examples are adopted, and where an agent proposes formal
  verification. A proposal states the promise, the order of events that could
  break it, and the cost, in plain words.
- **Runtime checks wait for a case.** `principle-encode-lessons-in-structure`
  already names a boundary check. A runtime assertion is added as an option
  when #392 or a later finding shows an invalid state that only execution can
  observe. That change also decides what the code does after it detects the
  state.

## Considered Options

- **Write the audit skill now.** Two runs share its steps, but both ran on a
  ten-line brief, and no run without the brief exists to show what a skill
  adds. Most judgment in both runs was specific to the repository.
- **Fold the steps into `repo-execution-context` or
  `create-verification-skill`.** The first selects one command for a requested
  operation. The second exercises product behavior and leaves a procedure.
  The audit asks which consequential check is missing from ordinary use, a
  different decision.
- **Write nothing and keep the brief.** This stays the result if the
  experiment finds no difference.
- **A global rule to propose a check whenever a rule is written into
  instructions or docs.** It would fire on ordinary documentation in every
  project.
- **A durable audit document in each repository.** The durable outcomes are
  the gate and the entry point that calls it. A later audit takes the earlier
  gates and filed follow-ups and rechecks that each gate is still called.
- **Port the formal verification skills now, apart from the inventory.** They
  are explicit-invocation workflows with little context cost. Deciding them
  alone would repeat the one-at-a-time porting that left the other upstream
  workflow skills unclassified.

## Consequences

- No audit skill exists until the experiment shows it beats the brief.
  Audits in other repositories wait for that result.
- An agent proposes formal verification only after the inventory decides
  where the proposal lives.
- Revisit this decision when #404 ends. If it keeps the brief, revisit again
  when a later audit of a repository, run with the brief, repeats one of the
  recorded agent errors: counting files by hand instead of deriving them, or a
  gate whose implementer-chosen cases miss a false negative.
