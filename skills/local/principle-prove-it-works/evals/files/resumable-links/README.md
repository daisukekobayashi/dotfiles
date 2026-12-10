# link-sync

`python3 sync_links.py` points every link named in `links.txt` at its target
under `managed/`. It records finished entries in `.sync-progress`, so a rerun
after an interruption skips them and finishes the rest.

Promise: after a rerun completes, every configured link exists and points at
its target, wherever the previous run stopped.
