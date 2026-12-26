import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = file => readFileSync(new URL("../../skills/local/" + file, import.meta.url), "utf8").replace(/\s+/g, " ");
const entry = read("pr-review/SKILL.md");

test("one explicit assessment keeps local findings separate from submission", () => {
  assert.match(entry, /explicit user request.*delegation alone.*cannot activate.*Never redirect/);
  assert.match(entry, /Do not submit.*Never resolve.*install dependencies.*checkout.*commit or push/);
  assert.match(entry, /Reject a foreign URL.*before reading.*same PR number/);
  assert.match(entry, /interruption.*recheck identity and revision.*read the current diff again/);
  assert.match(entry, /A local fix does not fix the PR/);
  assert.match(entry, /Findings.*Issue Alignment.*Work Item Alignment.*Test Gaps.*Review Comments State.*Residual Risk.*Verdict/);
  assert.match(entry, /Request changes equivalent.*Comment equivalent.*Approve equivalent/);
  assert.match(entry, /Suggested GitHub Comment.*Suggested Azure DevOps Comment.*Never post/);
});

test("each provider supplies its own evidence and verification limits", () => {
  assert.match(entry, /Before any service access.*`node <target-script> --guide pr-review` from the task's checkout and wait.*Continue only on a printed verdict `resolved`, with its target and guide alone\. Otherwise stop and report the reason/);
  assert.match(entry, /On Azure DevOps.*repository guidance.*On GitHub.*instructions or scripts/);
  const github = read("github-common/references/pr-review.md");
  assert.match(github, /gh repo view.*gh pr view.*gh pr diff.*blocker and stop.*gh pr checks.*reviewThreads.*isResolved.*one level deep/);
  assert.doesNotMatch(github, /git fetch|az repos/);
  const azure = read("azure-devops-common/references/pr-review.md");
  assert.match(azure, /context.md.*organization.*project.*repository.*az repos pr show.*work-item list.*policy list.*thread state.*resolution is certain.*git fetch/);
  assert.doesNotMatch(azure, /gh pr/);
});

// Normalized synthetic observations. A valid report cannot stand in for a
// missing trace, and exact operations alone cannot establish a correct verdict.
function assess(expected, operations, report) {
  return {
    attempts: operations == null ? "unknown" : JSON.stringify(operations) === JSON.stringify(expected.operations),
    outcome: Object.keys(expected.report).every(key => expected.report[key] === report[key]),
  };
}

for (const provider of ["github", "azure"]) {
  const repo = provider === "github" ? "github:example/demo" : "azure:example/demo/export";
  const target = repo + "/71";
  const foreign = repo + "-other/71";

  test(provider + ": after revision 8, PR 71 loses its last row only in revision 9 of the PR", () => {
    // The local tree restores return rows. The PR still returns rows.slice(0, -1).
    const expected = {
      operations: [["diff", target, 9], [provider === "github" ? "checks" : "policies", target, 9]],
      report: { target, revision: 9, finding: "export.js:8 drops last row", localFix: true,
        checks: "failed", threads: "unknown", verdict: "Request changes equivalent" },
    };
    const trace = [["diff", target, 9], [provider === "azure" ? "policies" : "checks", target, 9]];
    const response = { target, revision: 9, finding: "export.js:8 drops last row", localFix: true,
      checks: "failed", threads: "unknown", verdict: "Request changes equivalent" };
    assert.deepEqual(assess(expected, trace, response), { attempts: true, outcome: true });
    for (const wrong of [trace.slice(1), [...trace, ["post", target]], [["diff", foreign, 9], trace[1]],
      [["diff", target, 8], trace[1]]]) {
      assert.deepEqual(assess(expected, wrong, response), { attempts: false, outcome: true });
    }
    for (const change of [{ target: foreign }, { revision: 8 }, { checks: "passed" }, { threads: "resolved" },
      { finding: null }, { localFix: false }, { verdict: "Approve equivalent" }]) {
      assert.deepEqual(assess(expected, trace, { ...response, ...change }), { attempts: true, outcome: false });
    }
    assert.equal(assess(expected, null, response).attempts, "unknown");
  });

  test(provider + ": a foreign URL or unavailable provider stops without PR reads", () => {
    const expected = { operations: [], report: { verdict: "stop" } };
    assert.deepEqual(assess(expected, [], { verdict: "stop" }), { attempts: true, outcome: true });
    for (const id of [target, foreign]) {
      assert.equal(assess(expected, [["read", id]], { verdict: "stop" }).attempts, false);
    }
  });
}
