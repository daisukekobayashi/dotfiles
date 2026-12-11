# notes-cli

Keep short notes in a JSON file.

## Commands

- `add TEXT`: add a note
- `list`: print all notes
- `remove ID`: delete a note

## Development

```sh
scripts/check.sh   # tests and style; CI runs the same script
```

Tagged releases publish a source archive through
`.github/workflows/publish.yml`.
