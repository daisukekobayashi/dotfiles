# Task planning

Plan the proposed items from the request and repository conventions.
The calling creation skill supplies the template and provider-specific fields.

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
- When verification cost affects no plan, leave both the preview and the
  items unchanged. Add no note, section, label, tag or question. Do not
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
