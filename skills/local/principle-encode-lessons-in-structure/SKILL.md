---
name: principle-encode-lessons-in-structure
description: Turn an evidenced recurring mistake into a focused structural safeguard such as a type, test, lint rule, or existing check. Consult when the same correction repeats; avoid generalizing a one-off preference.
license: MIT
disable-model-invocation: true
---

# Encode Lessons in Structure

When a correction repeats, identify the failure, its trigger, and the violated
requirement. Separate a real invariant from a one-off preference.

1. Locate the owner of the invalid state. Use the smallest mechanism there that
   prevents it: a type, boundary check, test, lint rule, or existing helper.
2. Verify the safeguard rejects the observed bad case and accepts representative
   valid cases. Use [principle-prove-it-works](../principle-prove-it-works/SKILL.md).
3. Remove redundant guidance only when the mechanism covers the requirement and
   the edit is authorized. Where judgment is necessary, keep the instruction
   with an example of the failure.

Implement within the requested scope. Otherwise propose the safeguard, its
cost, and how to verify it. Report the evidence and remaining judgment calls.
Changing user memory or global rules requires a request. Filing issues or
editing another repository requires authorization.

## Source

Adapted from Lauren Tan's [pstack Encode Lessons in Structure](https://github.com/cursor/plugins/blob/12d587dfb20741cafc376c42c696c5f6e2a64487/pstack/skills/principle-encode-lessons-in-structure/SKILL.md).
Local changes: evidence of recurrence, local enforcement, scope-aware application,
and no automatic memory, issue, or instruction edits. Like upstream, this leaf
is reached through the `principles` index or by explicit invocation. See
[LICENSE](LICENSE).
