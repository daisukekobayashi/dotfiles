# Agent instructions

- Run `scripts/check.sh` before pushing.
- Every `.sql` file in `migrations/` must be listed in `migrations/ORDER`
  exactly once, in apply order. Add a new migration to `ORDER` in the same
  commit.
- Never log raw account numbers; log `mask(account)` instead.
- Keep functions small and readable.
