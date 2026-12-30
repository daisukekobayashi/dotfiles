# Worktree cleanup

Use this procedure from `worktree-cleanup`. Steps 1–5 and Caller preview
belong to the selected provider guide. Use its checked branch, PR
lookups, `<facts>` and `<cleanup-script>`. Keep evidence private and omit
sensitive values, including command arguments, from reports.

## Inspection

For an inventory request, **return the inventory and stop**. Never ask for
deletion approval, stop a runtime or remove anything. A report grants no
authority. Caller preview is only for delivery's combined confirmation.

- Run the provider's steps 1–2. Match the exact local ref, tip and
  canonical worktree path against `git worktree list --porcelain`. Check
  ownership and local changes with `git --no-optional-locks -C <path> status
  --short --branch --untracked-files=all`. Report absent, ambiguous, dirty
  or busy targets. Never substitute the current directory for a missing path.
- For a known worktree use [Runtime inventory](../../worktree-runtime-cleanup/SKILL.md#runtime-inventory).
  Report ownership evidence and unknowns separately for each resource.
- Use the provider's read-only lookups in steps 3–5 to report the PR,
  merge evidence and local and remote branch status. If any prerequisite
  fails, including provider access or merge proof, **return the known local
  inventory**. Mark merge and deletion eligibility unverified and explain
  what is missing. Never fill in missing facts or use a preview to bypass
  a failed lookup.

## Interruption

Handle interruptions before entering the normal flow.

- **Delegated cleanup or Caller preview:** follow
  [Resume a delegated phase](phase-delegation.md#resume-a-delegated-phase).
  Return `blocked` with gone, remaining and unverified targets. Stop without
  further actions, even with prior approval. Any remaining cleanup needs
  standalone inspection, fresh confirmation and checks.
- **Standalone cleanup:** from a surviving checkout of the same repository
  and the original runtime environment recover the exact PR, branch,
  worktree path, original private manifest and explicit approval including
  its SHA-256. Never derive the expected digest from the file or a sidecar.
  Check the same PR again in step 5. If evidence is missing or conflicting,
  including when the local tip required for merge proof is gone, report
  remaining targets and stop. Never repeat a completed deletion or reuse
  earlier compare output. Use only the applicable comparison in step 7.

## Confirmation and execution

For cleanup, use the same inspection checks and require the provider's
steps 1–5 to succeed before confirmation. During execution, never continue
on partial evidence of target identity, ownership or merge. When given a
publication or delivery handoff, match the host, both repositories and refs, PR identity
and source SHA from [publication](pr-publication.md) to the current PR and
the assigned local target. Require current merge proof for execution.
Stop on missing or conflicting evidence. A successful publication or merge
alone never authorizes cleanup. On interruption use the original confirmation
as described above, without rebuilding the manifest.

6. Build the **cleanup target manifest** and require explicit confirmation of
   it: run
   `node <cleanup-script> manifest <facts> --worktree '<path>' --out '<file>'`
   (`--no-worktree` when there is none), adding `--temp '<path>'` for each
   run-owned temporary file `../../worktree-runtime-cleanup/SKILL.md` identifies,
   with `<file>` a new path in agent-work storage or `/tmp` outside the
   worktree, and show the targets it prints, including any `unverified` section; any non-zero
   status stops the cleanup. Under a caller's combined confirmation, skip this
   build: the Caller preview manifest is the confirmed manifest. A caller's
   combined confirmation from Caller preview counts only when the user gave it
   in their own message and explicitly accepted these resources, and they match
   the preview as Caller preview defines; otherwise show them and ask again.
   For standalone cleanup, include the exact `manifest sha256` value from the
   manifest command's output with the targets in the original confirmation
   request. Obtain explicit confirmation of that set. Retain the value in
   the original trusted confirmation context, without writing it to a
   separate file. For the manifest, create a private directory with
   `mktemp -d` and choose a canonical absolute path outside the worktree.
   Keep the mode-600 manifest at that path in private storage to protect its
   inventory. For standalone resume, skip rebuilding and
   reconfirming only when the original confirmation and its digest are
   available. Use the original file in step 7.
7. Remove the local worktree first when one exists. If you are inside it, change
   to a safe location before removal.
   - Refresh steps 1–5 after confirmation, including PR identity, merge
     proof and branch eligibility. Require the same target. Use the original
     path for a removed worktree. For a live worktree recheck its ownership,
     registration and clean status before stopping anything and immediately
     before removal. Stop on any mismatch or failed check. In delivery verify
     the active agent and attempt before each action.
   - The last compare's `local` and `lease` lines decide steps 8 and 9:
     use each only when that compare exited 0 and printed exactly one such
     line, and the `local` line only when it names the step 1 branch.
   - Use the original confirmed file and include `--confirmed-sha256 '<original digest>'`
     in **every** compare below. For delivery use the caller's recorded
     manifest hash. Stop on a missing hash or failed verification. Use a
     POSIX host such as WSL for private storage checks. Never continue
     with an unchecked comparison.
   - For the post-removal standalone resume, use the fresh step 5 facts and
     the original confirmed worktree path, manifest, and digest. Run
     `node <cleanup-script> compare <facts> --worktree '<confirmed canonical path>' --confirmed '<file>' --after-worktree-removal --confirmed-sha256 '<original digest>'`
     with the same `--temp` targets. The compare verifies the original SHA-256
     before using the manifest. It checks that the path and Git registration
     are gone, and requires verifiable runtime listings at confirmation and
     now. It checks for remaining processes, Compose projects
     or volumes due for removal, and other changes before issuing branch
     authorization. Exit 0 continues directly to step 8 using the new compare
     output. On any non-zero exit, stop and report the exact reason. Keep the
     original manifest and the evidence that the compare found. Do not
     restart at step 6 with `--no-worktree` or use an earlier compare's
     output. Investigate the reported condition. Any separate cleanup needs
     an accurate inventory of the remaining targets and fresh confirmation
     for those targets. On the post-removal path, skip the runtime stop and
     worktree removal.
   - On a fresh cleanup, including standalone recovery before the first stop,
     before any removal, run `node <cleanup-script> compare <facts> <targets>
     --confirmed '<file>' --confirmed-sha256 '<original digest>'` with step 5's facts, the same `--worktree` or
     `--no-worktree` and `--temp` targets as the confirmed manifest, and that
     manifest. Exit 0 continues; exit 3 means the targets changed, so remove
     nothing and confirm the new targets at step 6; any other status stops the
     cleanup.
   - On a resumed cleanup, where any part of the confirmed runtime stop already
     ran, skip that strict compare: before any further stop or removal, run the
     same compare with `--resume-stop` and the same exit handling. This permits
     outstanding, still-eligible confirmed volume removals.
   - For an original `--no-worktree` confirmation, verify again that no
     worktree is associated. Skip runtime cleanup and worktree removal and
     go to step 8 with the successful comparison's branch results.
   - Before removal, follow `../../worktree-runtime-cleanup/SKILL.md` for the
     worktree path and pass it the same confirmed manifest, after that compare.
     Report an unavailable runtime cleanup file. For each runtime selected for
     shutdown, require the post-stop check to confirm it stopped, including on
     resume. If a selected stop remains unverified, including when these
     instructions are unavailable, keep the worktree, report each outstanding
     stop and end cleanup. Intentionally retained runtimes require no stop result.
   - Once every selected stop is verified or no stop was required, run the same
     compare with `--after-stop` right before `git worktree remove`. It expects
     confirmed processes, Compose projects, and temporary paths that the stop
     removed, once a fresh check shows each process exited and each project
     left none of the volumes it should delete and no new one, and prints each as `stopped as confirmed`;
     exit 3 on any other difference means remove nothing and confirm the new
     targets at step 6, and any other status stops the cleanup.
     Confirmed volume removals must be complete. Volumes
     listed for retention may remain. A legacy inventory-only manifest needs
     a fresh preview and confirmation at step 6. A confirmed process gone from the listing holds while any process
     has its PID, even a reused one, and a listing that cannot run holds when it
     was listed at confirmation, while one already unverified then stays
     unverified and continues. A confirmed target still listed unchanged passes:
     a failed stop is caught by the survivor check of
     `../../worktree-runtime-cleanup/SKILL.md`, and a process that returns to the
     worktree after that check and before removal is an accepted residual. A
     fresh confirmation at step 6 re-lists the worktree's processes and
     continues, and a process that has left the worktree is no longer listed
     there, an accepted residual.
   - Only after the successful final comparison, run `git worktree remove <path>`
     for the confirmed live worktree. Never force removal. Verify the path
     and registration are gone before proceeding. Stop on failure or uncertainty.
8. Delete the local branch after the worktree is removed, only with compare's
   `local <branch> <sha>` line; without that line, delete none. Immediately
   before deleting, run `node <cleanup-script> local <facts>` with step 5's
   facts: continue only on exit 0 with `proposed <sha>` at that SHA; exit 3
   means the branch moved, another spelling of its name is in use, which git's
   exact-name guards miss on a case-insensitive ref store, or it is otherwise
   not deletable, so keep it and report the reason; any other status stops the
   cleanup. Then run `git branch -D <branch>`, which refuses a branch that any
   checkout still uses (checked out, rebasing including with `--update-refs`, or
   bisecting) and removes the branch's configuration with it. If it refuses,
   keep the branch and report the reason; never fall back to `git update-ref`.
   Never use `git branch -d`, which judges against the local default branch and
   refuses a squash merge. A commit that lands on the branch between the recheck
   and `git branch -D` is not detected, the same window `git branch -d` leaves.
   After deletion verify the exact local ref is absent with
   `node <cleanup-script> local <facts>`. Require exit 0 and `absent`.
   Stop before any remote action if deletion failed, the branch moved,
   or absence is uncertain.
9. Delete the confirmed remote branch last, conditioned on the SHA in compare's
   `lease <remote> <sha>` line; without that line, delete none:
   `git push --force-with-lease=refs/heads/<branch>:<sha> <remote> :refs/heads/<branch>`.
   Write the checked branch name, remote name and SHA out in this command, in
   the lease as well as the refspec, and use no shell variable, with or without
   braces. zsh treats letters such as `:r`, `:a`, `:c` or `:e` after an unbraced
   variable as modifiers, so the lease can name another ref and no longer
   protect the branch.
   Immediately before the push refresh step 5's provider lookups for the
   exact PR and repeat `node <cleanup-script> remote <facts>`. In this
   uninterrupted sequence retain the local merge proof from before branch
   deletion. Stop unless identity and proof still match and the remote check
   still proposes that remote and SHA. Skip an already absent branch.
   If the lease is rejected, keep the branch and report that it changed.
10. Verify each result against the approved inventory, including on partial
    failure. Check runtime and temporary-file outcomes, the worktree path
    and Git registration, the exact local ref and the remote ref with
    `git ls-remote --heads <remote> refs/heads/<branch>` on the verified
    remote. Report removed, retained, remaining and unverified targets and
    reasons. A failed lookup is unverified. Never infer success from an
    attempted command or repeat an uncertain deletion.
