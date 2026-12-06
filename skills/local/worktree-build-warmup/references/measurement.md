# Measurement

Measure cold against warm on this project and host before marking an entry
`measured-on=<platform>`. A number is a single-run approximation unless the
user asked for more runs; the build tool's reuse output is the primary
evidence.

## Arms

1. In the main worktree, build and run the tests once, so the sources of copies
   and the shared caches are populated.
2. Create two linked worktrees from the same commit with
   `git worktree add --detach <path> HEAD`, beside the main worktree. For Compose
   projects, give each a directory name that makes its project name unique
   on the host. A worktree checks out only committed files, so copy the
   uncommitted setup files (the engine, its config, and accepted cache
   settings) from the checkout where the setup was written, the main
   worktree or the linked worktree the skill ran in, into both at the same
   paths.
3. In each, fetch dependencies first, untimed, so the timed command measures
   the build. Where fetching is the cost the mechanism removes, as with the uv
   cache or a `node_modules` copy, time it and name network as a limiter.
4. **Cold:** in the first worktree, without the warmup, time the project's
   build command and run its tests. For a shared cache, turn the cache off for
   this arm (for example `--no-build-cache`, `--disk_cache=`, an empty
   `--cache-dir`, or `CCACHE_DISABLE=1`).
5. **Warm:** in the second worktree, time the engine, then the same build, and
   run the tests.

## Evidence

Record for each entry:

- cold and warm wall time, the engine's own time, and the run count;
- the build tool's reuse output, such as Cargo `Fresh` against `Compiling`
  lines (`cargo build -v`), Mix dependency compile lines (`==> <dep>`),
  Gradle `FROM-CACHE` and the actionable-task summary, Bazel
  `disk cache hit` counts, uv `Prepared` counts, `ccache -s` hits, or
  MSBuild `Skipping target "CoreCompile"`;
- the test summary of both arms; they must match.

Name the limiter of the warm number, such as linking, JVM startup, or the
project's own sources, which always rebuild because a fresh checkout makes
them newer than the copied outputs.

## Decide

- Reused and same tests: mark `measured-on=<platform>`.
- No reuse or no gain: remove the entry and report the evidence.
- Different tests: remove the entry, report it as unsafe, and keep the cold
  results as the reference.
- A cache setting has no config line: keep it when the warm arm shows hits
  and the same tests; otherwise propose removing it.
