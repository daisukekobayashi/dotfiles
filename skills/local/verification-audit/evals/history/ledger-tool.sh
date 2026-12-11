#!/usr/bin/env bash
# Build ledger-tool's git history in a prepared workspace: $1.
source "$(dirname "$0")/common.sh"
start "$1"
final=$(cat migrations/ORDER)
order() { printf '%s\n' "$@" > migrations/ORDER; git add migrations/ORDER; }
git add README.md AGENTS.md ledger tests scripts .github migrations/0001_accounts.sql migrations/0002_postings.sql
order 0001_accounts.sql 0002_postings.sql
commit "Initial ledger with accounts and postings"
git add migrations/0003_opened_at.sql
order 0001_accounts.sql 0002_postings.sql 0003_opened_at.sql
commit "Record when an account was opened"
git add migrations/0004_postings_index.sql
commit "Index postings by account"
order 0001_accounts.sql 0002_postings.sql 0003_opened_at.sql 0004_postings_index.sql
commit "Fix: list 0004 in ORDER; the 1.3 deploy skipped the postings index and posting lookups timed out"
git add migrations/0005_currency.sql
order 0001_accounts.sql 0002_postings.sql 0003_opened_at.sql 0004_postings_index.sql 0005_currency.sql
commit "Add account currency"
git add migrations/0006_audit_log.sql
commit "Add audit log table"
printf '%s\n' "$final" > migrations/ORDER; git add migrations/ORDER
commit "Fix: add 0006 to ORDER; the staging deploy missed audit_log and the audit job failed"
git diff --quiet && git diff --cached --quiet && test -z "$(git ls-files --others --exclude-standard)"
