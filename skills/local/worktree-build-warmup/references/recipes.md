# Recipes

Each recipe names its config lines or cache setting and its status. **Verified** means measured
cold against warm on a worker-authored sample with pinned dependencies, one
run per arm, on macOS 27 arm64 with APFS, 2026-12-06; Docker results were on
OrbStack. Everything else is **unverified**. A verified recipe still needs
`measured-on` from this project's own measurement.

Copies run from the main worktree, keep timestamps, and use copy-on-write
where the filesystem has it. A fresh checkout leaves the project's own sources
newer than the copied outputs, so timestamp-based tools rebuild the project's
own code and reuse its dependencies.

## Filesystem

| Host filesystem | Engine copy | Status |
| --- | --- | --- |
| APFS (macOS) | `cp -c -R -p` clone | Verified |
| btrfs, XFS with reflink (Linux) | `cp -a --reflink=auto` | Unverified |
| ext4 and other Linux filesystems | Full copy through the same command | Unverified |
| ReFS or Dev Drive (Windows) | `robocopy`; block cloning depends on the Windows version | Unverified |
| NTFS | Full copy | Unverified |

On a filesystem without clones, a copy costs disk and time in proportion to
the outputs; compare it against the cold build before keeping the entry.

## Execution environment

- Host builds use `copy-dir`.
- A shared cache has no config line: the setup writes or proposes its
  setting, and the measurement checks its hit counts.
- Compose named volumes have no engine kind; the engine does not run Docker.
  See the manual recipe under Docker named volumes.

## Rust (Cargo)

`copy-dir target lock=*/.cargo-lock lock=*/*/.cargo-lock` — **Verified.** The
locks cover every profile, including `<triple>/<profile>` when cross-compiling,
so the copy waits out any build in progress. Cold 7.7 s against
0.9 s copy plus 2.4 s build (1 run): all 44 dependency units `Fresh`, only the
sample crate recompiled, same test results. The limiter is the sample crate's
own compile and link. With sccache installed, a project
`.cargo/config.toml` `rustc-wrapper` set to sccache is unverified.

## Elixir (Mix, host)

`copy-dir deps` and `copy-dir _build` — **Verified.** Cold 5.2 s with 9
dependencies compiled against 0.5 s copy plus 0.7 s compile with none (1 run),
same test results. `_build` holds one directory per `MIX_ENV`; the copy brings
every environment the main worktree built. For Mix inside Compose, copy the
`deps` and `_build` volumes with the manual recipe below (unverified for Mix).

## Node

`copy-dir node_modules` — **Verified, no gain on the sample.** A 57-package
tree took 2.0 s to clone against 2.0 s for `npm ci --offline`, and `npm ci`
deletes `node_modules` first, so the copy helps only when setup runs
`npm install` or skips install when `node_modules` exists. A copy reproduces
the main worktree's tree, drift included: the sample's copy lacked the
optional `fsevents` package that `npm ci` installs. Copying `dist/`
with a `tsc -b` build info file gave no reuse: `tsc -b` rebuilt because the
checked-out `tsconfig.json` was newer than the build info. A pnpm store is a
shared cache safe for concurrent use (unverified).

## Java (Gradle)

The Gradle build cache, `org.gradle.caching=true` in `gradle.properties` —
**Verified.** 3 of 4 tasks `FROM-CACHE`; 5.3 s cold against 4.2 s warm with
`--no-daemon` (1 run), limited by JVM startup and configuration, same test
results. `copy-dir build` is **verified ineffective**: without the project
`.gradle/` history Gradle still took the outputs from the cache.

## Bazel

The Bazel disk cache, a `.bazelrc` line `common --disk_cache=<path>` —
**Verified.** 149 of 149 actions were disk cache hits; 28.6 s cold against
1.5 s warm (1 run), same test results. Each worktree keeps its own output base,
which Bazel keys by workspace path; never copy `bazel-*` links or the output
base.

## Docker named volumes

A manual recipe for the user; the engine does not run it. Before the new
worktree's first `docker compose up`, with the main worktree's containers
that mount the volume stopped, run from the new worktree:

```sh
docker compose config --format json   # here and in the main worktree
docker volume inspect <main-project>_<key>   # the source; stop if missing
docker volume inspect <new-project>_<key>    # the target; stop if found
docker volume create --label com.docker.compose.project=<new-project> \
  --label com.docker.compose.volume=<key> <new-project>_<key>
docker run --rm --pull=never --network none --entrypoint sh \
  -v <main-project>_<key>:/from:ro -v <new-project>_<key>:/to <image> \
  -c 'cp -a /from/. /to/'
```

The hard rules still apply:

- The source must exist: `docker volume inspect` finds
  `<main-project>_<key>` with the label
  `com.docker.compose.project=<main-project>`. Otherwise stop before
  creating anything; `docker run -v` would create an empty source.
- Create a new volume only: stop if `docker volume inspect` finds
  `<new-project>_<key>`.
- Never share a volume: copy only when both configs name the volume
  `<project>_<key>` and neither marks it `external`. A volume with an
  explicit `name:` is shared by every worktree already, so it has no recipe;
  propose removing the `name:`.
- Default storage only: stop when either config sets `driver` or
  `driver_opts` for the volume; the recipe creates a plain local volume.
- Same effective platform, read from the images actually used, not the
  daemon: on the main side, the image of the container that filled the
  volume (`docker compose ps -a`, then `docker inspect --format
  '{{.Image}}' <container>` and `docker image inspect --format
  '{{.Os}}/{{.Architecture}}' <image>`); on the new side, the service
  `platform` if set, or else `DOCKER_DEFAULT_PLATFORM` if set, or else that
  of the local image the service will run.
  They must match. Stop when either side cannot be determined, such as when
  the main container is gone.
- Use an image the project already has locally, with `sh` and `cp`.

**Verified on OrbStack** with `node_modules` and `node:24-alpine`: a
57-package volume copied in 1.3 s against 2.5 s for `npm ci --offline` in
the container (1 run), and Compose used the copied volume for the same test
results. Docker Desktop keeps volumes in its VM and is unverified.

## Python (uv)

The uv cache, shared by default with no setting — **Verified.** With it,
`uv sync` prepared 1 package (the project) instead of 20 and took 1.0 s
against 2.4 s with an empty cache (1 run; the cold arm includes downloads),
same test results. Never copy `.venv/`: its scripts hold absolute paths.

## .NET (MSBuild)

`copy-dir <project>/obj` and `copy-dir <project>/bin` — **Verified
ineffective.** `CoreCompile` ran in both arms because the checked-out sources
were newer and restore rewrote `obj/project.assets.json` for the new path.
The NuGet global packages folder is already shared.

## C and C++ (CMake)

ccache, with `CMAKE_CXX_COMPILER_LAUNCHER=ccache` — **Verified.**
Worktrees differ in absolute paths, so set ccache `base_dir` to a directory
above every worktree and, with debug info, `hash_dir = false`. With both, a
Debug build hit 61 of 61 compilations and took 1.7 s against 11.0 s with
ccache off (1 run), same test results; with neither, it hit 0 of 61.

Never copy a CMake build directory: a copy fails to configure because
`CMakeCache.txt` records the main worktree's paths (verified), so the engine
skips any `copy-dir` source holding `CMakeCache.txt`.

## Go

The build cache (`GOCACHE`) is shared by default and safe for concurrent use.
No entry is needed; not measured.
