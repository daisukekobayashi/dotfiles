# Project Skill Storage

Where a generated project-local skill lives and how it is named. The skill
that generates it sets `<name>`.

Use the project's established skill location. Otherwise use
`.agents/skills/<name>/` for Codex or `.claude/skills/<name>/` for Claude Code.
When both are needed, prefer one canonical project-owned directory and a
relative link rather than two copies.

Resolve existing symlinks before writing: a project skill directory may point
to the user's global skill view. Never write through it into user scope.
Inspect any existing skill at that name and preserve unrelated content. If its
name is owned by a profile or external package, choose a distinct project name.

The `verify-` prefix is reserved for the verification skills that
`create-verification-skill` generates, which `maintain-verification-skill` finds
as `verify-*`. Name any other generated skill, such as a formal verification
skill, without that prefix.

Classify the generated skill and reusable helpers as durable project
operational documentation. Keep run logs, screenshots, and other run evidence in
an ignored task directory or /tmp; do not stage or commit them automatically.
