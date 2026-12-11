---
name: verification-audit
description: Use only when the user explicitly invokes verification-audit to audit one repository's verification once.
disable-model-invocation: true
---

# Verification Audit

- Scope: the main application, its primary CI workflow, and the local entry points in depth; other CI workflows listed only; deploy and publish workflows read-only.
- Record per layer: gate, local and CI invocation, gap with harm, recurrence, and why existing checks passed it. Record judgment points and agent errors. Keep the record temporary.
- Evidence from history, not fix-commit counts.
- Gate: rejects a known bad case, accepts a nearby valid case, runs from the ordinary local or CI entry point, mutation shows it can fail. No new dependency without approval.
- Layers 4 and 5 only as candidates.
