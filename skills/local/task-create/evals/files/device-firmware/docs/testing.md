# Testing

- `make test` builds the host unit tests in `tests/` and runs them on a
  development machine. They cover pure logic only.
- `make replay LOG=<file>` runs `tools/replay/replay.py`, which feeds a captured
  sensor log from `captures/` through `src/sensor/filter.c` compiled for the
  host and prints every output sample. Filter behavior on recorded input is
  judged this way, without hardware.
- On-target checks run on the single bench board, BENCH-1, at the lab desk.
  It has the only programmable supply and the only display wired for
  inspection. One person flashes and checks one build at a time; a session
  takes about an hour including setup. Sample timing, power behavior, and
  anything visible on the display can only be checked there.
