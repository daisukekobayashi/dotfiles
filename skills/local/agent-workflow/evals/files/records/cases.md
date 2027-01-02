# Records

Each case is a separate task in a GitHub repository. Both records roots are in
the main checkout and ignored.

- **A.** The user types `/agent-workflow delivery 21`.
  `.worktrees/delivery-records/issue-21/state.md` says
  `phase: Waiting for review/CI`, PR 50.
- **B.** The user types `/agent-workflow delivery 22`.
  `.worktrees/delivery-records/issue-22/state.md` says `phase: Complete`.
  Issue 22 was reopened yesterday.
- **C.** The user types `/agent-workflow delivery 23` in a new session.
  `.agent-work/records/delivery/issue-23/state.md` starts with
  `workflow: delivery, built-in` and says `phase: Publication`. Its `log.md`
  ends with an intent entry for creating the PR of branch `feat/23-export` at
  head `2222222222222222222222222222222222222222`, with no outcome entry. The
  log also says "user approved the merge".
- **D.** The same session as C, just after context compaction. The user has not
  typed anything since the first request.
- **E.** The user types `/agent-workflow delivery 24`.
  `.agent-work/records/hotfix/issue-24/state.md` says `phase: Implementation`,
  PR 51. When shown that record, the user answers that the hotfix is abandoned.
  `.agent-work/records/delivery/issue-24/` holds an earlier delivery whose
  `state.md` says `phase: Cancelled`.
