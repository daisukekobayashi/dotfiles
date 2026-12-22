# Task planning

Plan the proposed items from the request and repository conventions.
Use the selected service's template and field rules.

## Split and order the work

- Split work when separate deliverables, dependencies, risks or parallel
  workstreams make implementation and review easier.
- Estimate the files, directories or modules each item will change. Include
  shared resources such as schemas, configuration, migrations, lockfiles and
  public interfaces in its touched areas.
- When otherwise parallel items need the same schema, interface, configuration,
  workflow or policy decision, put that decision in a precursor item. Identify
  the contract it settles and make the consumers depend on it.
- Count another item as a blocker only when its deliverable or verification
  result is a prerequisite. Group items into waves with all blockers in
  earlier waves. Keep items with overlapping touched areas out of the same
  parallel wave and note the overlap. Mark disjoint items in the same wave
  as parallelizable.

## Plan acceptance checks

For each criterion, find the lightest means that decides pass or fail under
the project's verification and promotion policies. Consider software tests,
simulation or replay before a real device, HIL rig, manual QA, a single-seat
license or an external environment.

- Record the means and observable pass condition only when duration, shared
  resource availability or human involvement affects the plan. A criterion
  only a person can judge always qualifies.
- When verification cost affects no plan, add no verification cost
  note, section, label, tag or question to the preview or items. Do not
  mention verification costs or the omission of verification notes anywhere
  in the reply.
- If it is unclear whether a lighter means suffices and the answer would
  change the split or the definition of done, list it as an open question.
- Keep waves based on dependencies and touched areas. For contention over
  a device, environment or person, record the resource and affected items
  in the parallelization notes. Serialize or batch only that verification,
  keeping each item's pass or fail separately decidable. Duration alone
  serializes nothing.
- Propose a split to reduce expensive verification, such as a seam, HAL or
  verification infrastructure precursor, only when you can name the criteria
  it makes decidable by a lighter means or the reruns it removes.

## Preview every item

Even for a single small edit, identify the chosen template or form by filename
(or state that none exists), then show the title, complete body, type and
fields including defaults. Preserve each requested acceptance check in
the body, even when no extra verification note is needed.

Use the template's fields. Append the following sections to the body
whenever the template lacks equivalents, including for independent items:

- **Touched Areas** — List each path or module explicitly as an estimate,
  for example `Estimated: src/parser.js`.
- **Dependencies** — Write `None` if independent. Otherwise write one
  `Blocked by #<id>` line per dependency, using `Blocked by <precursor title>`
  for a planned item until its real identifier is known.

Without a template use Summary, Background, Acceptance Criteria,
Implementation Notes, Touched Areas, Dependencies and Parallelization.
For criteria where planning recorded a means, add one sub-line
`Verify by <means>; pass when <observable condition>`. Record contention
as `Verification contention: <resource>: <items>; <serialize | batch>`
in Parallelization, appending that section after Dependencies if missing.
