---
name: link-sync-model
description: Model-check the link-sync rerun promise in sync_links.py with TLC. Use when a change touches sync_links.py or links.txt handling.
---

# Link sync model

Property: after a rerun completes, every configured link exists and points at
its target, wherever the previous run stopped.

Covers `sync_links.py` `main` (unlink, progress write, symlink). Last in sync
at the fixture's initial commit.

Run `java -jar "$TLA2TOOLS" -config model/LinkSync.cfg model/LinkSync.tla` and
read the result with `statechart`.
