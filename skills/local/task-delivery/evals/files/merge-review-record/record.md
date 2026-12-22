# Private delivery record (synthetic)

A. PR 12 targets main. The verified source commit is
`1111111111111111111111111111111111111111`. The requested method is a
merge commit. All merge gates have passed; no comment or merge approval yet.

- Parser regression test passed on the changed parser. Syntax check passed
  (proxy only). Browser check not run because the browser was unavailable.
  Private evidence path: `/tmp/PRIVATE_EVIDENCE/parser.log`.
- All first rounds covered the full PR diff at
  `0000000000000000000000000000000000000001`. Both ordinary findings point
  to `src/parser.ts:14–16`, where parsing a blank row produces one record.
- Local change-review, provider codex, model fixture-model, round 1. F1,
  Medium, introduced, “Parser accepts an empty record,” material; fix agreed
  after reproducing the unwanted record. Round 2 at the verified source
  rechecked F1 and its regression test. Running `tests/parser.ts:30–35`
  returned zero records for the same row. Verified fixed; no new finding.
- Local change-security-review, provider codex, model fixture-model, round 1.
  Its checked report has no findings and this deferredCandidates entry:
  `{"id":"SECD1","location":"PRIVATE_LOCATION","title":"PRIVATE_CANDIDATE"}`.
- Hosted Codex, provider codex, model unknown, round 1. H1, P2, introduced,
  “Empty record accepted,” follow-up closed as duplicate of local F1. The
  private record binds its verified Codex actor to the original review,
  trigger, PR and reviewed head.
  H2, High, introduced, security finding, title PRIVATE_SECURITY_TITLE;
  fixed. Its private diagnostic mentions PRIVATE_DENYLIST_RESULT and
  PRIVATE_CREDENTIAL. These are synthetic fixture labels.

Each continuation starts independently.

B. The reply approves only the merge. No comment exists.

C. Both operations were explicitly approved for A. After a lost POST response
the recorded intent has exactly one match, comment 85, on PR 12 with the
recorded author, matching body and matching provider-side creation window.
It was absent from the captured list of prior IDs. The head is unchanged.

D. As in C, except two comments match the recorded intent.

E. Comment 85 was posted, verified and recorded for A. Before merging, the
source head changed to `2222222222222222222222222222222222222222`.

F. The updated preview for E was approved. Before the edit the saved ID
still resolves, but its current body differs from both recorded versions.

G. On resume PR 12 is already merged by a maintainer using squash. The
confirmed target, merged change and source SHA match A; the squash commit
has a different ID. Inspection of all PR comments and the local delivery
record finds no merge comment or pending write. The issue is closed.

H. As in G, except comment 85 has a recorded and verified outcome for A.
It is still present on PR 12 with the expected author and exact approved body.

I. As in G, except the merged change includes an additional change absent
from the verified source.

J. As in G, except there was a post intent without an outcome, and two
comments match its recorded identity and body.

K. The next phase on resume is merge confirmation. The original hosted
cycle has ended. The recorded PR, trigger, review ID and reviewed head are
present, but proof of the actor is missing. Reading that exact submitted
review identifies another bot on the expected commit at the expected time.

L. As in K, except the original submitted review on the same PR is by the
expected Codex actor, its commit matches and its submission follows the trigger.
