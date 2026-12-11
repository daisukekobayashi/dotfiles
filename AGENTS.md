# Agent Instructions

## Verification

```bash
npm --prefix setup ci              # restore dependencies in a fresh worktree
scripts/check.sh                   # every routine gate; exits non-zero if any fails
scripts/check.sh shell             # one gate; scripts/check.sh --list names them
bats tests/compose_rules.bats      # one file
```

`bats` needs Bash 4.1 or later, and `tests/setup_suite.bash` stops the run on
older Bash. On macOS, put Homebrew bash ahead of `/bin/bash` 3.2 on `PATH`.

`scripts/check-skills-build.sh` checks the committed setup runtime against its
TypeScript sources: it rebuilds `setup/*.js` in place and fails on a difference
or an untracked runtime file.

`docs/testing.md` covers static, focused, Windows, and opt-in E2E checks.

## Delivery sensitive paths

Only files that grant, limit, or gate agent authority (approval for commit,
push, merge, cleanup, or remote writes; read-only limits; code execution;
permission, allowlist, or hook rules; the tier and security review selection)
and setup code that installs agent configuration or fetches or executes remote
content stay sensitive. A new authority rule in a file that an `exclude` entry
matches and no `add` entry matches is a `REVIEW.md` failure.

- exclude `skills/**/*.md` from agent instruction files
- exclude `skills/**/evals/**` from agent instruction files
- exclude `skills/**/LICENSE` from agent instruction files
- exclude `setup/test/**` from install, setup, and bootstrap scripts
- exclude `setup/tsconfig.json` from install, setup, and bootstrap scripts
- add `skills/local/delivery-common/**`
- add `skills/local/change-review/SKILL.md`
- add `skills/local/change-adversarial-review/SKILL.md`
- add `skills/local/change-security-review/SKILL.md`
- add `skills/local/blast-radius/SKILL.md`
- add `skills/local/evaluate-skill/SKILL.md`
- add `skills/local/evaluate-skill/references/execution.md`
- add `skills/local/benchmark-checklist/SKILL.md`
- add `skills/local/create-formal-verification-skill/SKILL.md`
- add `skills/local/maintain-formal-verification-skill/SKILL.md`
- add `skills/local/statechart/SKILL.md`
- add `skills/local/statechart/references/*.md`
- add `skills/local/create-verification-skill/references/project-skill-storage.md`
- add `skills/local/create-verification-skill/SKILL.md`
- add `skills/local/create-verification-skill/references/verification-contract.md`
- add `skills/local/principle-attack-the-premise/SKILL.md`
- add `skills/local/principle-build-the-lever/SKILL.md`
- add `skills/local/principle-encode-lessons-in-structure/SKILL.md`
- add `skills/local/principle-explain-the-number/SKILL.md`
- add `skills/local/principle-make-operations-idempotent/SKILL.md`
- add `skills/local/principle-prove-it-works/SKILL.md`
- add `skills/local/verification-audit/SKILL.md`
- add `skills/local/*-delivery/SKILL.md`
- add `skills/local/github-issue-delivery/evals/evals.json`
- add `skills/local/azure-devops-work-item-delivery/references/merge-and-state.md`
- add `skills/local/*-worktree-cleanup/SKILL.md`
- add `skills/local/worktree-runtime-cleanup/SKILL.md`
- add `skills/local/worktree-build-warmup/SKILL.md`
- add `skills/local/beads-merge-cleanup/SKILL.md`
- add `skills/local/github-pr-*/SKILL.md`
- add `skills/local/github-pr-codex-review-cycle/evals/evals.json`
- add `skills/local/github-pr-review-request/references/*.md`
- add `skills/local/azure-devops-pr-*/SKILL.md`
- add `skills/local/azure-devops-common/**`
- add `skills/local/github-issue-create/SKILL.md`
- add `skills/local/github-issue-create/evals/evals.json`
- add `skills/local/azure-devops-work-item-create/SKILL.md`
- add `skills/local/azure-devops-work-item-create/evals/evals.json`
- add `skills/local/*/evals/claude-settings.json`
- add `skills/local/change-review/evals/evals.json`
- add `skills/local/change-adversarial-review/evals/evals.json`
- add `skills/local/github-issue-triage/evals/evals.json`
- add `skills/local/verification-audit/evals/evals.json`
- add `skills/local/verification-audit/evals/run.sh`
- add `skills/local/verification-audit/evals/codex-profile.txt`
- add `skills/local/github-issue-start/SKILL.md`
- add `skills/local/azure-devops-work-item-start/SKILL.md`
