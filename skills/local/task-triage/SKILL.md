---
name: task-triage
description: Use only when the user explicitly names task-triage. Recommend the next GitHub issue or Azure DevOps Work Item and safe parallel work. Read only. Never start implementation.
disable-model-invocation: true
---

# Task Triage

Only the user's explicit request for `task-triage` authorizes this entry.
A free request, delegation or an unavailable named call cannot invoke it.
Never redirect another name, substitute another skill or continue a request
made under a retired name. Preserve the original request, scope and target
on delegation. Do not edit, write, install, sign in or start work.

Follow [Recommendation](../triage-common/references/recommendation.md) from
the beginning, including the lens check before any operation. At its local
target step, on every resume too, run `node <target-script> --guide triage`
from the task's checkout and wait. `<target-script>` is the absolute path of
[`resolve-task-target.mjs`](../triage-common/scripts/resolve-task-target.mjs),
resolved from this skill's installed directory without following links. Pass
only a service, repository or host the user or caller named, as `--help`
shows. Continue only on a printed verdict `resolved`, with its target and
guide alone. Otherwise stop and report the reason (see `--help`), and ask on
`ask`. Never invoke Review.

Use that guide's Target to finish local resolution. Announce the service
and target before the first connection, even on resume. Then verify
access and identity. Use its Overview, Details, Signals and Output Format
at the corresponding steps of Recommendation. On resume recheck the
original invocation, provider, scope and evidence as that procedure requires.
