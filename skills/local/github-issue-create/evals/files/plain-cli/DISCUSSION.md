# Notes from today's discussion

Two small improvements to `tally`. They touch different modules.

## JSON output for summary

Scripts want to consume the totals. Add a `--json` flag to `tally summary`
that prints the totals as one JSON object mapping category to amount.

Done when:

- `tally summary --json expenses.csv` prints a JSON object whose keys are the
  categories and whose values equal the text output's amounts.
- Without `--json`, the output is unchanged.

## Quoted commas in descriptions

A description such as `"lunch, team"` breaks parsing because the reader splits
on every comma. The reader should follow standard CSV quoting.

Done when:

- A row whose quoted description contains a comma parses into one record with
  the full description and the correct amount.
- Existing simple rows parse as before.

Both are covered by the pytest suite; add tests with each change.
