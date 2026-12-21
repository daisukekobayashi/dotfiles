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
- add `ai-rules/agents/codex.md`
- add `ai-rules/agents/claude.md`
- add `skills/local/delivery-common/**`
- add `skills/local/triage-common/references/readiness.md`
- add `skills/local/triage-common/references/parallel-work.md`
- add `skills/local/triage-common/references/recommendation.md`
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
- add `skills/local/task-triage/SKILL.md`
- add `skills/local/task-triage/evals/evals.json`
- add `skills/local/task-triage/evals/files/tasklet/bin/gh`
- add `skills/local/verification-audit/evals/evals.json`
- add `skills/local/verification-audit/evals/grade_gate.py`
- add `skills/local/verification-audit/evals/run.sh`
- add `skills/local/verification-audit/evals/codex-profile.txt`
- add `skills/local/github-issue-start/SKILL.md`
- add `skills/local/azure-devops-work-item-start/SKILL.md`
- add `skills/local/architect/SKILL.md`
- add `skills/local/arena/SKILL.md`
- add `skills/local/azure-devops-work-item-review/SKILL.md`
- add `skills/local/azure-devops-work-item-review/references/triage.md`
- add `skills/local/design-preflight-with-docs/SKILL.md`
- add `skills/local/design-preflight/SKILL.md`
- add `skills/local/find-unknowns/SKILL.md`
- add `skills/local/github-issue-review/SKILL.md`
- add `skills/local/github-issue-review/references/triage.md`
- add `skills/local/how/SKILL.md`
- add `skills/local/interrogate/SKILL.md`
- add `skills/local/learning-partner/SKILL.md`
- add `skills/local/learning-partner/references/ai.md`
- add `skills/local/learning-partner/references/computer-science.md`
- add `skills/local/learning-partner/references/security.md`
- add `skills/local/local-runtime-port-isolation/SKILL.md`
- add `skills/local/maintain-verification-skill/SKILL.md`
- add `skills/local/principles/SKILL.md`
- add `skills/local/repo-execution-context/SKILL.md`
- add `skills/local/shared-understanding/SKILL.md`
- add `skills/local/why/SKILL.md`
- add `skills/local/worktree-build-warmup/references/measurement.md`
- add `skills/local/writing-partner/SKILL.md`
