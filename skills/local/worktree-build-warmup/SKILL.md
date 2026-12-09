---
name: worktree-build-warmup
description: Use only when the user explicitly invokes worktree-build-warmup to set up a project so new git worktrees reuse build outputs or shared build caches instead of building from scratch.
disable-model-invocation: true
---

# Worktree Build Warmup

Run only when the user explicitly invokes `worktree-build-warmup`, such as
`$worktree-build-warmup` in Codex or `/worktree-build-warmup` in Claude Code.
A generic request about slow builds or a reference from another skill does not
activate this workflow.

Set the project up once. What runs at every worktree start is the bundled
engine, [`scripts/worktree-build-warmup.sh`](scripts/worktree-build-warmup.sh)
and its Windows twin [`.ps1`](scripts/worktree-build-warmup.ps1), vendored
unchanged into the project and driven by a project config. The engine header
is the contract: config syntax, output lines, opt-out, and exit status. The
start skills reach it through the project's documented worktree setup.

## Hard rules

These hold for every project, measured or not:

- Share only a toolchain cache documented as safe for concurrent use, such as
  sccache, ccache, the Gradle build cache, the Bazel disk cache, or the uv
  cache. Per-checkout outputs (`target/`, `_build/`, `deps/`,
  `node_modules/`, Compose volumes) are copied per worktree, never shared.
- Copy only outputs that the same host built for itself, from the project's
  main worktree. Outputs a container wrote into a bind-mounted host directory
  come from another OS; leave them out. Leave out a directory the project
  builds under emulation or for another target.
- The engine never overwrites or deletes: it skips an entry whose target
  exists. An interrupted copy leaves its target holding the
  `.worktree-build-warmup-incomplete` marker; later runs report that target
  as failed, and the user removes it after making sure no warmup is running.
  Leave these guarantees to the engine rather than deleting a target to make
  room.
- The engine guards against accidents: an existing target, a link in a path,
  an interrupted or overlapping run, and a source build in progress. It trusts the checkout
  and local tools as the project's own setup does, and does not defend
  against a concurrent process that rewrites the checkout between its check
  and its copy.
- Tool installs, shell configuration, and user-level tool settings are
  proposals for the user. Write only inside the project, its measurement
  worktrees, and their Docker volumes.
- Ask the user before removing any worktree, directory, or volume, including
  the measurement ones this skill created.
- Leave the generated files unstaged and uncommitted. They are durable project
  files; the user decides how to commit them.

## 1. Inspect the project

Read the project instructions, README, build manifests, CI, Compose files, and
scripts directory. Identify:

- each build tool, where it writes outputs, and its lock file, if any;
- the execution environment of each build: host, or Compose with named
  volumes (note the Docker engine, such as Docker Desktop or OrbStack);
- the host OS, architecture, and filesystem, and whether the project targets
  Windows development, from its docs or CI, or by asking the user;
- the main worktree (first entry of `git worktree list --porcelain`) and the
  instruction file that documents worktree setup.

Done when every build output and cache has a recipe from
[references/recipes.md](references/recipes.md) or is noted as having none.

## 2. Write the setup

1. Copy the engine `.sh` unchanged into `scripts/` as
   `worktree-build-warmup.sh`, the path the instruction step below names.
   Add the `.ps1` only when the project targets Windows development.
2. Write `worktree-build-warmup.conf` beside it with one line per entry the
   recipes allow. Mark an entry `measured-on=<platform>` only after step 3
   measures it here; recipes verified elsewhere stay unmarked.
3. Propose each shared cache setting the recipes need, such as
   `org.gradle.caching=true` or a `.bazelrc` `--disk_cache` line. Write a
   project file only after the user accepts it; user-level settings stay
   proposals. For a Compose named volume, give the user the manual recipe in
   recipes.md; the engine does not copy volumes.
4. Add this step to the existing instruction file's worktree setup. When no
   instruction file documents setup, ask before creating `AGENTS.md`:

   ```markdown
   After creating a worktree, run `scripts/worktree-build-warmup.sh` from its
   root (Windows: `pwsh -File scripts/worktree-build-warmup.ps1`). It copies
   build outputs from the main worktree, never overwrites or deletes, and
   exits 0 unless its config is invalid or it runs outside a linked worktree
   (exit 2). When a `failed` line asks to remove a target, make sure no warmup
   is running, then run the command it gives before rerunning; other `failed`
   lines need no removal. Set
   `WORKTREE_BUILD_WARMUP=off` to skip it.
   ```

Done when the engine runs from a fresh linked worktree with exit 0 and one
line per entry. A new worktree checks out only committed files, so copy the
uncommitted engine and config from the checkout where you wrote them into its
`scripts/` before running it there.

## 3. Offer the measurement

Ask the user whether to measure before relying on the setup, and how many runs
(default one). When the user agrees, follow
[references/measurement.md](references/measurement.md). Add
`measured-on=<platform>` to an entry only when its warm build reused outputs
and gave the same test results as the cold build. An entry with no gain or
different results leaves the config, and the report says why.

When the user declines, every entry stays unmeasured; the engine reports it
that way.

## 4. Report

List the files written, each config entry with its measured or unmeasured
status and evidence, each cache setting with its hit counts or as unmeasured, the proposals the user has not applied, and every
measurement worktree, directory, and volume still present with the command
that would remove it.
