---
status: accepted
---

# Adopt pstack principles through an index

[日本語](0004-adopt-pstack-principles-through-an-index.ja.md)

## Context

Upstream pstack ([`cursor/plugins@0b46ec3`](https://github.com/cursor/plugins/tree/0b46ec399d55f2829e88822998f53b84944837d3/pstack))
ships 24 principles, each as its own `principle-*` skill with
`disable-model-invocation: true`. `poteto-mode` lists them in its Principles
section, reads the leaf of each principle it applies, and names the principle
and the decision it changed.

[ADR 0001](0001-pstack-principles-in-delivery.md) read pstack as two
principles, check the real thing and encode repeated mistakes in structure,
and wrote short rules into delivery phase text. Locally, `prove-it-works`,
`encode-lessons-in-structure`, and `explain-the-number` were separate `base`
skills with no index, and the restraining principles existed only as a partial
global rule from [#310](https://github.com/daisukekobayashi/dotfiles/issues/310).
In [#255](https://github.com/daisukekobayashi/dotfiles/issues/255)'s delivery
([PR #309](https://github.com/daisukekobayashi/dotfiles/pull/309)), local review
found new defects in one area for four rounds while each fix added steps under
one shared premise, and the recommended design was much heavier than the
upstream skill it adapted. While scoping
[#311](https://github.com/daisukekobayashi/dotfiles/issues/311), a one-sentence
delivery rule per principle was found to drop parts of each rule and to apply
only inside delivery.

[#319](https://github.com/daisukekobayashi/dotfiles/issues/319)
([PR #329](https://github.com/daisukekobayashi/dotfiles/pull/329)) classified
the other 16 principles and added no leaf, because no recorded recurrence in
this repository asked for one: five stayed deferred, and Experience First and
Build the Lever were not adopted because they conflicted with local rules.
These skills are installed into every repository that uses the `base`
profile, so a principle's use there, and not only a failure recorded here, is
evidence for it ([#338](https://github.com/daisukekobayashi/dotfiles/issues/338)).

## Decision

### Index and leaves

A `principles` skill is the index. It lists all 24 upstream principles, each
with when it applies and one disposition:

- **Leaf:** adopted on evidence; a `principle-<title>` skill holds the full
  rule.
- **Covered:** an existing skill or rule makes the principle's core decision,
  such as `arena` for Exhaust the Design Space or the global approval tiers
  for Never Block on the Human. The row names what the target leaves out.
- **Not adopted:** it conflicts with local rules or has nothing to apply to,
  with the reason.
- **Deferred:** no conflict, but no recorded evidence yet. Evidence, as set
  out below, can promote it to a leaf.

Evidence for a leaf is a recorded recurrence or failure, or a representative
use case in the repositories that use these skills, described in this ADR and
in the skills profile docs. A use case needs no issue or PR citation, since the
repositories it comes from may be private. Documented upstream practice
supports a use case but is not evidence by itself, so the selection stays a
selection.

The leaves are `principle-attack-the-premise`,
`principle-subtract-before-you-add`, `principle-laziness-protocol`,
`principle-fix-root-causes`, and `principle-redesign-from-first-principles`,
selected on #255's evidence, plus `principle-prove-it-works`,
`principle-encode-lessons-in-structure`, and `principle-explain-the-number`,
renamed from their earlier names to match upstream, plus the seven that #338
adopted on these use cases:

- `principle-minimize-reader-load`: reviewing a module where a value passes
  through one-caller wrappers and shared mutable fields.
- `principle-model-the-domain`: a workflow whose phase checks and paired
  booleans grow with each feature.
- `principle-boundary-discipline`: a CLI or config loader whose internal
  functions re-check the same fields.
- `principle-type-system-discipline`: a TypeScript or Rust API where two ID
  strings or units are easy to swap.
- `principle-make-operations-idempotent`: a setup or migration command rerun
  after a crash, such as this repository's own `setup.sh skills` reruns.
- `principle-experience-first`: choosing a CLI's error output or a library's
  call shape within agreed features. It applies to design choices within the
  agreed outcome and scope; tradeoffs that change product direction or feature
  scope stay the user's intent, which `shared-understanding` asks for.
- `principle-build-the-lever`: a repeated edit or check across many files,
  done by a small script and rerun to verify. It applies where a small
  rerunnable tool makes execution or verification repeatable; the global
  scope rules and approval tiers decide whether the tool stays in the
  repository.

No skill is kept under an
old name; a user reruns the skills setup, which drops links to skills that no
longer exist.

The index is the only principle skill an agent invokes by itself: its
description names the situations in which the leaves apply, and also fires
when a pstack principle is named, by its title or its upstream skill name. This
name trigger fires only on a mention, so it is not the start-of-task trigger
rejected below. The leaves are
explicit-only on both agents (`disable-model-invocation: true` and
`allow_implicit_invocation: false`), as upstream, and are read from the index
or from a workflow skill's link. To apply a principle, an agent reads its leaf
or target in full and names the principle and the decision it changed on the
line that reports that decision; no separate report field records it.

The new leaves keep the upstream text. Where a leaf conflicts with the
approval, safety, or scope rules that apply to a task, those rules win, and
the leaf's `Source` section lists the delta. `principle-experience-first` and
`principle-build-the-lever` rewrite only their `description` to the scope
above, so an explicit reader sees it, and keep the upstream body;
`principle-type-system-discipline` drops a pointer to a skill no local profile
installs. Leaves and the index add no authority beyond the approval, safety,
and scope rules that apply to a task.

### Dependency policy

The index links its fifteen leaves, so `skills export` carries them with it and
excluding a leaf the index needs fails. It names covered skills, global rules,
and external skills without linking them. Leaves do not link the index.
Workflow skills keep their links to the leaves they use.

Delivery does not depend on the index: `delivery-common` names it without a
link, and its phase rules hold when it is not installed, as ADR 0001's
dependency policy already requires for every pstack skill. An exported
`github` bundle therefore still adds only `delivery-common` and
`worktree-runtime-cleanup` as dependencies.

### Roles

- Global rules in `ai-rules/base/global.md` carry short always-on forms, such
  as the recurring-failure and completion-evidence rules. They stay within
  their word limit and do not point to the index.
- The index and its leaves carry the full rules and are read when a
  principle applies, inside or outside delivery.
- Delivery phase text names when a phase applies a principle, under ADR 0001.
  Wiring delivery phases to the restraining leaves is #311's work.

## Considered Options

- **One delivery rule per principle.** Rejected: it drops parts of each rule
  and applies only inside delivery.
- **Import all 24 principles as leaves.** Rejected: principles are selected on
  evidence for this environment.
- **Model-invocable leaves.** Rejected: one entry point keeps one description
  in every agent's skill list and matches upstream.
- **A start-of-task trigger in the index description.** Rejected: this would
  ask the agent to read the index for nearly every task. Upstream puts its
  list in `poteto-mode`, which the user enters explicitly.
- **Stubs under the old names.** Rejected: no public contract or stored data
  depends on them, and setup drops the old links.

### Keeping the principles in context

[#341](https://github.com/daisukekobayashi/dotfiles/issues/341) compared the
current index, an explicit mode with the list in its body as in upstream
`poteto-mode`, and an instruction in the global rules to read the index.
Keep the current index as the single entry point. For work where the user
wants the list in context from the start, they can invoke that same index.
Agents still read the applicable leaf or target in full on demand.

Fresh synthetic projects used the same list and one explicit-only leaf.
We captured the requests to a loopback endpoint from Codex CLI 0.172.0 and
Claude Code 2.1.332 for a retry-design task and an unrelated arithmetic
control. Codex used App Server skill input for explicit invocation. Claude
Code used the slash command. The endpoint returned scripted replies when
checking later requests.

| Option | What reached the model request in both CLIs | Context cost |
| --- | --- | --- |
| Current description-triggered index | The initial retry and control requests contained the description. Directly invoking the index included the list on the first and next tested turn. | Ordinary tasks carry the description. The list enters context when the index is selected. |
| Explicit mode with the list in its body | Invoking the mode included the same list on the first and next tested turn. With the mode available and uninvoked, the control request carried the current index description. | The mode opt-in carries the list. A second entry point needs its own wiring and a shared source for the list. |
| Short global-rule pointer | Both initial tasks carried the pointer and the index description. The list entered a later Claude Code request after a scripted `Skill` call. | Every task carries the pointer. Loading the list still takes a separate read. |

The initial requests did not contain the leaf body. The follow-up checks
show that the first explicit invocation stayed in the tested conversation
history. They leave behavior after context compaction and the effect on
actual model decisions unmeasured. Direct invocation already provides the
main observed benefit of a mode, and the global pointer adds instructions
to unrelated work.

The pointer would also need room in `global.md`, which fills the 1,287-word
budget checked by [`compose_rules.bats`](../../tests/compose_rules.bats).
Its space could come from rewriting the Final Response rule more concisely
while preserving its requirements for reporting checks, outcomes, and skipped
checks. The existing wording takes precedence over adding the pointer.
Any future change to a skill description remains subject to the separate
[measured description limits](../skills-profiles.md#skill-description-length).

## Consequences

- Outside delivery, an agent can select the index by its description and
  a user can invoke it directly. Delivery also reaches restraining
  principles through #311's phase text.
- Users rerun the skills setup after the rename; until then, the installed
  links under the old names are broken.
- Promoting a deferred principle needs evidence as set out above and a leaf,
  and the index row changes with it. After #338 no principle is deferred or
  not adopted; the dispositions stay for principles a later upstream revision
  adds.
- Users rerun the skills setup to install leaves added after their last run;
  until then, the index's links to those leaves do not resolve.
