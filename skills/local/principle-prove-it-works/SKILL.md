---
name: principle-prove-it-works
description: Assess whether observed evidence proves the requested behavior before declaring work complete. Consult for verification planning, interpreting checks, or distinguishing a real result from a proxy.
license: MIT
disable-model-invocation: true
---

# Prove It Works

Verify the requested behavior on the actual artifact.

1. State the observable result required by the task and the artifact/revision
   being checked. Inspect current state rather than trusting an earlier run or
   a delegate's completion message.
2. Select the smallest relevant documented check. Ask what defect would make
   it fail. A check that reproduces the implementation or cannot detect the
   reported failure is weak evidence. Choose a check using existing test tools:
   - For user-facing flows, exercise the flow end to end and check the result
     the user sees.
   - For property-based tests, vary inputs and check parsing and serialization
     round trips, invariants, idempotency, or agreement between an optimized
     implementation and a simple reference implementation.
   - For a migration or rewrite, use a differential test: run the old and new
     implementations on the same inputs. Normalize irrelevant differences,
     list approved differences, and investigate any remaining mismatch.
3. Observe the user interaction, CLI output and effects, or library result the
   claim describes. Record the command or observation, input identity, expected result, actual
   result, and relevant evidence path. Separate observation from inference.
   Prefer a rerunnable existing check; add a probe only when it improves the
   evidence enough to justify its cost.
4. If verification fails, distinguish an application defect from an incorrect
   probe or environment. Diagnose before retrying, and do not weaken the
   acceptance criterion to obtain a pass.

When verification planning concerns a race, an invariant, or another case tests
rarely reach, and the project has no formal verification skill (a project skill
that runs a model checker, prover, or other verifier against named code), offer
[create-formal-verification-skill](../create-formal-verification-skill/SKILL.md)
once. Say in plain words the promise to check, the order of events that could
break it, and the cost, such as tool downloads and run time. The user starts it
with `$create-formal-verification-skill` in Codex or
`/create-formal-verification-skill` in Claude Code. After a refusal, do not
repeat the offer within the same conversation or task, and record nothing about
the refusal. Make the offer only when you talk with the user directly; when you
work for another agent, such as a delivery worker or reviewer, report the same
promise, order, and cost in your result as a follow-up candidate instead.

Respect read-only tasks and existing approval limits. Running code may write
files, start services, or contact external systems; inspect those effects first.
When execution is outside the authorized scope, state what source inspection
establishes and leave execution pending.

Report passed, failed, blocked, and unverified coverage accurately. A pending
manual check is not a pass. Keep evidence separate from durable documentation
and preserve it through owned-process cleanup. Do not commit artifacts merely
because they were used for verification.

## Source

Adapted from Lauren Tan's [pstack Prove It Works](https://github.com/cursor/plugins/blob/12d587dfb20741cafc376c42c696c5f6e2a64487/pstack/skills/principle-prove-it-works/SKILL.md).
Local changes: scope-aware checks, minimal verification, test oracle selection, explicit
revision and coverage, and no unconditional script or commit requirement. The formal
verification offer adapts upstream `poteto-help` and `setup-pstack` at
[`e8c120c`](https://github.com/cursor/plugins/tree/e8c120c934bfba4e95da2644a9fa573181c92bff/pstack/skills),
moved here because neither skill is ported. Like upstream, this leaf is
explicit-only: it, and so its offer, is reached only through the `principles`
index, a workflow skill's link, or explicit invocation. See [LICENSE](LICENSE).
