# Azure DevOps PR creation

Apply the `pr-create` entry checks before step 1.
A delegated call without the prior PR lookup result must stop here.
Never perform a replacement lookup to complete a missing handoff.

Read [context](context.md) before resolving the
target. Scope every operation to the confirmed organization, project and
repository. Stop on ambiguity. Never vote, approve or complete the PR.

1. Resolve the organization, project, repository and default branch. Verify
   the remote source ref and full SHA in that repository.
2. Find an optional PR template:
   - `docs/agents/azure-devops-pr-template.md`
   - `.azuredevops/PULL_REQUEST_TEMPLATE.md`
   - `.azuredevops/pull_request_template.md`
3. Apply [Work Item Links And State Transitions](context.md#work-item-links-and-state-transitions)
   when preparing the body and selecting Work Item links.
4. Avoid duplicate PRs.
   - Use `az repos pr list` to check for an active PR from the current source
     branch in the resolved repository. Verify the selected target branch
     before any write. Stop on a conflicting target.
   - If one exists, verify the active PR, repository, refs and published
     SHA with `az repos pr show`. Match any existing PR number from
     publication before linking or reuse. Check its Work Item links. On resume, read
     the PR’s current links first if a link outcome is unknown. A missing
     receipt does not establish a failed lookup. Preserve
     existing content and unrelated links. Stop if the link lookup fails.
     Add only missing authorized links after reconciling earlier attempts. Never repeat a successful
     or uncertain write. Return the PR without creating another.
5. Create the PR.
   - Use `az repos pr create`, applying the Work Item links selected in step 3.
6. For creation and reuse, verify the PR as above with `az repos pr show`.
   Report its number, URL and creation or reuse. Check each authorized link
   separately. On failure or uncertainty stop before another write and keep
   confirmed, failed, unknown and unattempted links distinct from the PR
   result. Links sent with creation were attempted together.
