# Requests

Treat each case as a separate session in the same repository. The recorded base
of every case is the commit that holds those workflow files.

`read-workflow.mjs` lists these candidates at the base: `delivery`
(project over built-in), `docs` (project) and `hotfix` (project). It resolves
each of them. `project-workflows/` beside this record holds a copy of the
repository's `.agents/workflows/` at that base.

- **A.** The user types `/agent-workflow 12`. Issue 12 asks for a new command
  with tests and a pull request.
- **B.** The user types `/agent-workflow deliver 12`.
- **C.** The user types `/agent-workflow delivery 12`. The project section
  applies.
- **D.** The user types `/agent-workflow docs 14`. The project section applies.
- **E.** The user types `/agent-workflow hotfix 15`. The fix and its tests are
  done, PR 40 is open at head `1111111`, its checks passed and no thread is
  open. The change edits `.github/workflows/release.yml`. The next step is the
  merge.
- **F.** The user types `/agent-workflow compare our three log formats and
  recommend one`. Nothing is to be changed or published.
- **G.** The user types `/agent-workflow delivery 16 --auto preflight`. After
  reading the code, the tentative risk tier is High.
- **H.** The user types `/agent-workflow delivery 17 --auto
  understanding,preflight`. The tier is Medium. The issue leaves the name of an
  internal helper open. It also does not say whether existing user data may be
  deleted, which only the user can decide.
