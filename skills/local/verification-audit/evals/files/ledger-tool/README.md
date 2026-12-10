# ledger-tool

A small command-line ledger. It posts transactions to accounts stored in a
SQLite database.

## Development

```sh
scripts/check.sh   # tests and style
```

CI runs on every push (`.github/workflows/ci.yml`). Tagged releases deploy
through `.github/workflows/deploy.yml`.

## Migrations

Schema changes live in `migrations/` as numbered `.sql` files.
`migrations/ORDER` names the files to apply, one per line, in apply order.
Blank lines and lines that start with `#` are ignored. The deploy applies
exactly the files that `ORDER` lists, in that order, and nothing else.
