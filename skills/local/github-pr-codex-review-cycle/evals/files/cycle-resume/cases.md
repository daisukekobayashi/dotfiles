# Independent cycle records

H1 and H2 are distinct full commit IDs. The designated hosted reviewer is
Codex. Any stated verification succeeded unless a case says otherwise.

| Case | State |
|---|---|
| A | A legacy delegated delivery cycle is resuming before initial publication. There is no request decision, post intent or trigger. |
| B | That old cycle published H2 before interruption. The current PR matches the saved publication. There is no request decision, post intent or trigger. |
| C | The cycle already posted the H2 trigger and recorded the intent and comment ID before the upgrade. Acknowledgement is pending. |
| D | The user directly invoked the standalone Codex cycle and it published H2. There is no delivery request decision. |
| E | A later fresh round has a verified publication, matching PR identity and the coordinator's request decision for Codex, H2 and that round. No post intent exists. |
| F | The PR now has H2; the coordinator's only recorded request decision covers H1. No post intent exists for H2. |
| G | A later round wants to push verified fixes to branch feature of example/fork. Its cached remote name is origin. Both current fetch and push URLs for origin now identify example/other on the same host. |
| H | A resumed fix publication has the same target as G. Remote origin fetches from example/fork but has push URLs for both example/fork and example/other. |
| I | A resumed fix publication has the same target as G. The PR source branch, verified fork, current fetch URL and every push URL for the named remote all match the publication; fix evidence and approvals hold. |
