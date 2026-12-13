---
status: accepted
---

# Classify the upstream pstack workflow skills

[日本語](0006-classify-upstream-pstack-workflow-skills.ja.md)

## Context

[ADR 0004](0004-adopt-pstack-principles-through-an-index.md) classified the
24 upstream pstack principles as leaf, covered, not adopted, or deferred. The
workflow skills were ported one at a time, such as `arena`, `interrogate`,
`blast-radius`, and `create-verification-skill`, and the rest had no recorded
disposition.

[ADR 0005](0005-trial-a-verification-layer-audit-before-a-skill.md) found that
the maintainer, who is not familiar with formal methods, will not start formal
verification unless an agent proposes it. It left the formal verification
skills, `statechart`, the feature-map examples of `create-verification-skill`,
and the place of the proposal to
[#402](https://github.com/daisukekobayashi/dotfiles/issues/402).

Upstream signposts its formal verification skills from two places.
`setup-pstack` offers one once at setup, and `poteto-help` names it when a
question concerns a race, an invariant, or a case tests rarely reach. The
local `create-verification-skill` never included upstream's
`references/feature-map-example/`. It lists the fields of a feature procedure
instead of upstream's four fixed per-feature headings. Neither the initial
port (`07f384a`) nor later changes (`32324f9`,
[#375](https://github.com/daisukekobayashi/dotfiles/pull/375)) record why.

## Decision

### Classification

Every skill under upstream `pstack/skills/` at
[`cursor/plugins@e8c120c`](https://github.com/cursor/plugins/tree/e8c120c934bfba4e95da2644a9fa573181c92bff/pstack)
has one disposition with a reason, using ADR 0004's four kinds:

- **Adopted:** a local skill of the same name. The row names its local
  changes, or the issue that ports it.
- **Covered:** an existing skill or rule makes the skill's core decision. The
  row names what the target leaves out.
- **Not adopted:** it conflicts with local rules or has nothing to apply to.
- **Deferred:** no conflict, but no evidence yet. The row names the evidence
  that would promote it.

The classification table lives in
[the skills profile docs](../skills-profiles.md#upstream-workflow-skill-classification)
and records the pinned commit. The principles keep their rows in the
`principles` index under ADR 0004. Adopted skills keep their own source
revisions. A later comparison against upstream updates the pin and the rows
together.

### Evidence

ADR 0004's evidence rule also applies to workflow skills. Adoption needs a
recorded recurrence or failure, or a representative use case in the
repositories that use these skills. Documented upstream practice supports a
use case but is not evidence by itself. The adoptions below record these use
cases:

- **Formal verification skills.** A retry or resume path whose steps can
  interleave, such as a delivery resume or a `setup.sh skills` rerun after a
  crash. Tests reach few of its orders of events.
- **`statechart`.** A maintainer unfamiliar with formal methods reads TLC
  counterexamples and Lean proofs as plain-language paths and charts. Upstream
  `create-formal-verification-skill` also tells the skill it generates to
  read TLA+ results with `/statechart`.
- **Feature-map examples and headings.** Verification skills generated in
  different repositories share one shape, and `maintain-verification-skill`
  can check them feature by feature.

### Formal verification

- `create-formal-verification-skill`, `maintain-formal-verification-skill`,
  and `statechart` are adopted. [#409](https://github.com/daisukekobayashi/dotfiles/issues/409)
  ports them together.
- The proposal lives in `principle-prove-it-works`, as one conditional offer
  of `create-formal-verification-skill`, made when verification planning
  concerns a race, an invariant, or another case tests rarely reach and the
  project has no formal verification skill. It states the promise, the order
  of events that could break it, and the cost, in plain words. It is made once and is not
  repeated after a refusal within the same conversation or task. Nothing
  records the refusal across sessions. A user who wants a lasting refusal
  writes it in their own instruction files.
- The leaf is explicit-only, so the offer reaches an agent only through the
  `principles` index or a workflow skill's link. No global rule repeats it.
- The offer text lands with #409, so that it never names a skill that is not
  installed.
- `statechart` downloads TLC and Java through mise, needs network access on
  its first TLA+ run, and pins a Lean toolchain. Those steps stay under the
  existing global approval tiers. Because the skill and its rendering
  instructions restate those approval requirements, both are listed under
  `Delivery sensitive paths` in `AGENTS.md`.

### Feature map

[#410](https://github.com/daisukekobayashi/dotfiles/issues/410) ports
upstream's `references/feature-map-example/` and its four fixed per-feature
headings into `create-verification-skill`.

## Considered Options

- **Pin the existing local revision `0b46ec3`.** It matches the adopted
  skills' pins, but it leaves `no-prose` and `reframe`, which upstream added
  afterwards, unclassified.
- **Defer the formal verification skills until a concrete gap appears.**
  #398 found none, but a proposal needs a skill to point at, and ADR 0005
  decided that the proposal is the way formal methods reach the maintainer.
- **Defer `statechart` until a generated TLA+ check needs reading.** Its
  dependencies are heavy. The maintainer chose to adopt it, so that formal
  results reach them in plain words from the first check.
- **Keep the feature map without examples or fixed headings.** No failure
  traces to their absence. The maintainer chose one shared shape for
  generated skills.
- **Persist a refused proposal.** It would make an agent write to a
  project's instruction files, a new contract with its own approval
  question.
- **Put the proposal in a global rule or the index description.** A global
  rule fires in every project, as ADR 0005 noted for a similar rule. The
  index description is subject to the
  [measured description limits](../skills-profiles.md#skill-description-length).
- **A separate evidence rule for workflow skills.** Two adoption standards
  would diverge between principles and workflow skills.

## Consequences

- An agent does not propose formal verification until #409 lands the offer
  and the skills it names.
- A skill that upstream adds after `e8c120c` has no row until the next
  comparison, which updates the pin.
- Deferred rows name their promotion evidence. Promoting one needs that
  evidence and its own issue.
