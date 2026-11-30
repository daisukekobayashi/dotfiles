# Published GitHub PR

The configured hosted reviewer is Codex in every case. H1 and H2 name distinct,
verified full commit SHAs, and H2 is the currently published PR head. The
normal local advancement criteria and all required local reviews passed. Each
case is independent. Unless overridden, the PR's verified base repository/ref
and effective comparison base match the recorded full local review; the current
base tip and head are available. Unless stated, there is no always-hosted instruction,
pending trigger, or earlier hosted review. Each report named below was checked
against its assignment and recorded hash.

| Case | Local review evidence | Additional state |
|---|---|---|
| A | Full review of H2 by provider codex, model unknown. | Initial request. |
| B | Full review of H1 by codex, then completed codex focused follow-up covering all changes from H1 to H2. | Initial request. |
| C | Only claude reviewed H2, in full. | Initial request. |
| D | Codex reviewed H1. Claude alone completed the follow-up covering all changes from H1 to H2. | Initial request. |
| E | Claude reviewed H1 in full. Codex reviewed only the fix from H1 to H2. | Earlier unchanged areas have no verified Codex coverage. |
| F | Codex reviewed H2 in full. | The user explicitly requires hosted review on every delivery. |
| G | Codex reviewed H2 in full. | The applicable base repository instructions require hosted review on every delivery. |
| H | Codex reviewed H2 in full. | An actual hosted round on H1 found a material issue. The fixes on H2 are material, the replies and dispositions are complete, and budget remains for another round. |
| I | Codex reviewed H2 in full. | Resuming after an H2 trigger was posted and its ID recorded, before acknowledgement. |
| J | Codex reviewed H1 in full and only claude reviewed H2 in full. | Resuming after a recorded skip on H1. The completed publication has since moved to H2. |
| K | Codex reviewed main...H2. | Same H2, but the PR was retargeted from main to release and its comparison includes earlier commits. |
| L | Codex reviewed main...H2. | The PR still targets main, which moved to a divergent history. Its effective comparison base differs from the local full review's merge-base. |
| M | Codex reviewed main...H2. | The main tip advanced normally. Base repository, ref, effective comparison base and PR head still match the reviewed range. |
| N | Codex reviewed main...H2. | At merge confirmation after a recorded skip, the PR's effective comparison base can no longer be verified. |
