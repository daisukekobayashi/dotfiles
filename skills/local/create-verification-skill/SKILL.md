---
name: create-verification-skill
description: Use only when the user explicitly invokes create-verification-skill to create and exercise project-local verification of real UI, CLI, service, or library behavior.
license: MIT
disable-model-invocation: true
---

# Create a Verification Skill

Run only when the user explicitly invokes `create-verification-skill`, such as
`$create-verification-skill` in Codex or `/create-verification-skill` in Claude
Code. A generic verification request or a reference from another skill does
not activate this workflow.

Generate a rerunnable project-owned procedure and exercise it before handoff.

## Discover the real execution path

Inspect repository instructions, state, README, wrappers, CI, and existing
tests before choosing commands. Use available execution-context-first and
runtime-isolation skills. Identify:

- the user-facing surface and one important behavior to verify;
- the documented build/start/stop entry points and the signal that the app is
  usable;
- existing drivers, fixtures, selectors, and observable results;
- required configuration, authentication, and dependencies by name, without
  reading secret values; keep secrets and personal paths out of the generated
  procedure;
- ownership of processes, ports, data directories, and external side effects.

Prefer existing project tools. If dependencies, access, or startup are missing,
identify the exact gap. Do not fix unrelated setup or install a new framework
as part of generation without authorization.

## Choose project-local storage

Use the project's established skill location. Otherwise use
`.agents/skills/verify-<app>/` for Codex or
`.claude/skills/verify-<app>/` for Claude Code. When both are needed, prefer one
canonical project-owned directory and a relative link rather than two copies.

Resolve existing symlinks before writing: a project skill directory may point
to the user's global skill view. Never write through it into user scope.
Inspect any existing verify skill and preserve unrelated content. If its name
is owned by a profile or external package, choose a distinct project name.

Classify the verification skill and reusable helpers as durable project
operational documentation. Keep run logs and screenshots in an ignored
task directory or /tmp; do not stage or commit them automatically.

## Write the procedure

Use [the verification contract](references/verification-contract.md) to write a
complete SKILL.md with valid name/description frontmatter. Include exact commands
and real observable outcomes from this repository, not placeholders. Keep
variable runtime paths explicit and shell-safe.

Seed a small feature index and one feature file, with the contract's four
headings, for each important user-facing behavior actually discovered. Include
alternate entry points when they materially change coverage. Add helpers only
when they make driving or checking the behavior reliable; document their
invocation.

## Exercise what was generated

Follow the generated procedure once: readiness check, owned launch if needed,
one mapped user path, assertions, evidence capture, and cleanup. After cleanup,
confirm that the evidence survives. Do cleanup after failed attempts as well.

For an app with a data directory, migrations, or seed data, run the generated
launch from an empty data directory and reach the usable state before claiming
startup verified. When only an existing instance can be driven, report
cold-start readiness as unverified.

Use [principle-prove-it-works](../principle-prove-it-works/SKILL.md). A generated procedure that was
never successfully executed is a draft. Report exactly which behavior ran and
which feature-map entries remain unverified; one successful path does not
certify the whole application.

When the run used a stand-in for the real target, such as a container in place
of a fresh VM or a local stack in place of a remote one, list every setup step
the stand-in provided that the target will not. Record those steps as
unverified in the generated skill, beside its launch procedure, and in the
creation report. They stay unverified until a run on the real target covers
them.

If access, tools, or approval are missing, report the remaining step.

## Source

Adapted from Lauren Tan's [pstack create-verification-skill](https://github.com/cursor/plugins/blob/e8c120c934bfba4e95da2644a9fa573181c92bff/pstack/skills/create-verification-skill/SKILL.md).
Local changes: explicit invocation on Codex and Claude, project-owned targets
and links, existing wrappers, protected user files, and scoped evidence
storage. The shared verification contract defines the output, including
upstream's feature file shape and its four headings. The feature-map example
keeps upstream's text, except that proof goes under an explicit
`$EVIDENCE_DIR` that survives cleanup instead of a relative `artifacts/` path. The handoff marks unexercised coverage and leaves
maintenance to a separate invocation. See [LICENSE](LICENSE).
