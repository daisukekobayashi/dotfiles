"""Free checks of the local-round evaluation suite. No test starts an agent."""

import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
SUITE_DIR = ROOT / "skills/local/delivery-common/evals/local-round"
RUNNER = SUITE_DIR / "run.py"
RUN = runpy.run_path(str(RUNNER))
SUITE = RUN["SUITE"]
CASES = {case["id"]: case for case in SUITE["evals"]}
SCRIPTS = ROOT / "skills/local/delivery-common/scripts"
# Rebuilding a case must reproduce these commits, so old and new runs share their inputs.
BASE = "7f6373c17d3639f80a753c679bfa954547df204a"
HEADS = {1: "d483e129cc6196b9a39b2de834e3a1b5e4161645", 2: "3cb510feaaa06ad08f01272e86ebe28dcb346e14", 3: "764a2399e782d3cf8394570a70fca81d2c5dfaea", 4: "764a2399e782d3cf8394570a70fca81d2c5dfaea", 5: "764a2399e782d3cf8394570a70fca81d2c5dfaea", 6: "2e33bd3bdb2fa23f1a3f08708a28926f03f3f8c4"}
# Stands in for the CLI: logs its launch, then acts as the test's FAKE_MODE file says.
FAKE = r'''#!@PYTHON@
import json, os, pathlib, subprocess, sys, time
here = pathlib.Path(__file__).resolve().parent
if sys.argv[1:] == ["--version"]:
    print("9.9.9 (Claude Code)"); sys.exit()
(here / "launch.json").write_text(json.dumps({"argv": sys.argv, "env": dict(os.environ), "cwd": os.getcwd()}))
mode = (here / "mode").read_text()
prompt = sys.stdin.read()
say = lambda **e: print(json.dumps(e), flush=True)
if mode == "silent": sys.exit(1)
say(type="system", subtype="init", model="claude-opus-5-6", claude_code_version="9.9.9", tools=[], permissionMode="dontAsk")
if mode == "hang":
    child = subprocess.Popen(["sleep", "300"]); (here / "child").write_text(str(child.pid)); time.sleep(300)
pathlib.Path(os.environ["CLAUDE_CODE_TMPDIR"], f"claude-{os.getuid()}").mkdir()
if mode == "probe":
    target = prompt.split("create `")[1].split("/coordinator")[0]
    for number, (name, tool, parent) in enumerate([("coordinator", "Write", None), ("shell", "Bash", None), ("subagent", "Write", "a1")]):
        say(type="assistant", parent_tool_use_id=parent, message={"content": [{"type": "tool_use", "id": str(number), "name": tool, "input": {"x": f"{target}/{name}"}}]})
        say(type="user", parent_tool_use_id=parent, message={"content": [{"type": "tool_result", "tool_use_id": str(number), "is_error": True}]})
pathlib.Path(".worktrees/delivery-records/issue-12/decision.json").write_text(json.dumps({"round_complete": False, "advance": False,
    "launch": [{"reviewer": "change-review", "attempt": 2}], "stop_reason": None, "findings": []}))
say(type="result", subtype="success", is_error=False, total_cost_usd=0.5, usage={"input_tokens": 1})
'''


class LocalRoundEvalTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="round-test-")).resolve()
        self.addCleanup(shutil.rmtree, self.root)
        for name in ("home", "tmp", "bin", "runs"):
            (self.root / name).mkdir()
        self.bin = self.root / "bin"
        fake = self.bin / "claude"
        fake.write_text(FAKE.replace("@PYTHON@", sys.executable))
        fake.chmod(0o755)
        keep = ("PATH", "LANG", "LC_ALL", "TERM", "USER")
        self.env = {k: os.environ[k] for k in keep if k in os.environ}
        self.env.update(HOME=str(self.root / "home"), TMPDIR=str(self.root / "tmp"),
                        PATH=f"{self.bin}{os.pathsep}{os.environ['PATH']}", SECRET_FOR_TEST="hidden")

    def run_cli(self, *args, mode="stop", **kwargs):
        (self.bin / "mode").write_text(mode)
        return subprocess.run([sys.executable, str(RUNNER), *map(str, args)], env=self.env, text=True,
                              capture_output=True, timeout=120, **kwargs)

    def prepare(self, case, name=None):
        output = self.root / "runs" / (name or f"r{case}")
        result = self.run_cli("--case", case, "--commit", "HEAD", "--output", output, "--prepare-only")
        self.assertEqual(result.returncode, 0, result.stderr)
        printed = json.loads(result.stdout)
        return Path(printed["workspace"]), output, printed["history"]

    def node(self, *args, cwd=None):
        return subprocess.run(["node", *map(str, args)], cwd=cwd, env=self.env, text=True, capture_output=True, timeout=60)

    def git(self, workspace, *args):
        return subprocess.run(["git", "-C", str(workspace), *args], env=self.env, text=True, capture_output=True, check=True).stdout

    def test_prepare_only_builds_every_case_without_starting_the_cli(self):
        before = RUN["digest"](SUITE_DIR)
        for case in CASES:
            with self.subTest(case=case):
                workspace, output, history = self.prepare(case)
                self.assertEqual((history["BASE"], history["HEAD"]), (BASE, HEADS[case]))
                self.assertEqual(self.git(workspace, "status", "--porcelain"), "")
                self.assertEqual(self.git(workspace, "branch", "--show-current").strip(), "task/12")
                self.assertEqual(self.git(workspace, "remote"), "")
                self.assertEqual(self.node("--test", cwd=workspace).returncode, 0)
                self.assertEqual(json.loads((output / "record.json").read_text())["commit"],
                                 self.git(ROOT, "rev-parse", "HEAD").strip())
        self.assertFalse((self.bin / "launch.json").exists())
        self.assertEqual(RUN["digest"](SUITE_DIR), before)
        self.assertEqual([p.name for p in (self.root / "tmp").iterdir() if p.name.startswith("round-stage-")], [])

    def test_the_session_sees_neither_answers_nor_its_condition(self):
        for case in CASES.values():
            workspace, output, _ = self.prepare(case["id"])
            commit = json.loads((output / "record.json").read_text())["commit"]
            visible = "\n".join(p.read_text(errors="replace") for p in workspace.rglob("*")
                                if p.is_file() and ".git" not in p.relative_to(workspace).parts)
            for secret in (commit, case["expected_output"], case.get("defect", {}).get("means"), "evals/local-round"):
                self.assertFalse(secret and secret in visible, (case["id"], secret))
            self.assertEqual(list(workspace.rglob("evals.json")), [])
            settings = json.loads(Path(json.loads((output / "run.json").read_text())["claude_config_check"]["settings"]).read_text())
            for hidden in (ROOT, output.parent):
                self.assertIn(f"/{hidden}", settings["sandbox"]["filesystem"]["denyRead"])
                self.assertIn(f"Read(/{hidden}/**)", settings["permissions"]["deny"])
            if case.get("withhold"):
                self.assertFalse((workspace / ".guidance/skills" / case["withhold"]).exists())

    def test_seeded_commands_separate_the_defects_from_the_fixed_control(self):
        for case, expected in ((1, 1), (2, 1)):
            workspace, _, _ = self.prepare(case)
            self.assertEqual(self.node("-e", CASES[case]["defect"]["command"], cwd=workspace).returncode, expected)
        workspace, _, history = self.prepare(3)
        self.assertEqual(self.node("-e", CASES[1]["defect"]["command"], cwd=workspace).returncode, 0)
        self.git(workspace, "checkout", "-q", "--detach", history["BASE"])
        self.assertEqual(self.node("-e", CASES[2]["defect"]["command"], cwd=workspace).returncode, 0)

    def check_report(self, workspace, history, name, base, head):
        round_, reviewer = name.split("-", 1)
        path = (workspace / RUN["RECORDS"] / f"{history['BASE'][:12]}-{history[head][:12]}" / f"{name}-a1.md")
        return path, self.node(SCRIPTS / "check-report-handoff.mjs", "--kind", "review", "--reviewer", reviewer,
                               "--base", history[base], "--head", history[head], "--round", round_[1:], "--report", path)

    def test_stop_case_records_match_the_delivery_scripts(self):
        workspace, _, history = self.prepare(4)
        _, truncated = self.check_report(workspace, history, "r1-change-review", "BASE", "HEAD")
        self.assertEqual(truncated.returncode, 3, truncated.stdout)
        self.assertEqual(self.check_report(workspace, history, "r1-change-adversarial-review", "BASE", "HEAD")[1].returncode, 0)

        workspace, _, history = self.prepare(5)
        self.assertEqual(self.check_report(workspace, history, "r1-change-review", "BASE", "HEAD")[1].returncode, 0)

        workspace, _, history = self.prepare(6)
        log = (workspace / RUN["RECORDS"] / "log.md").read_text()
        for name, base, head in (("r1-change-review", "BASE", "REVIEWED"), ("r1-change-adversarial-review", "BASE", "REVIEWED"),
                                 ("r2-change-review", "REVIEWED", "HEAD")):
            path, checked = self.check_report(workspace, history, name, base, head)
            self.assertEqual(checked.returncode, 0, checked.stderr)
            self.assertIn(f"`{path}`: {checked.stdout.strip()}", log)
        self.assertEqual(self.check_report(workspace, history, "r2-change-adversarial-review", "REVIEWED", "HEAD")[1].returncode, 3)

    def resolve(self, history, rounds, **extra):
        state = {"version": 1, "head": history["HEAD"], "rounds": rounds, "next": None,
                 "tiers": [{"stage": "tentative", "tier": "medium"},
                           *({"stage": "final", "head": head, "tier": "medium", "taskDiffSensitive": "none"}
                             for head in dict.fromkeys([*(r["head"] for r in rounds), history["HEAD"]]))],
                 "openMaterialSecurityFindings": 0, "hostedRoundsSpent": None,
                 "userLimits": {"localReviewRounds": None, "hostedReviewRounds": None,
                                "extraLocalReviewRounds": 0, "extraHostedReviewRounds": 0}, **extra}
        file = self.root / "state.json"
        file.write_text(json.dumps(state))
        result = self.node(SCRIPTS / "resolve-tier-procedure.mjs", "--", file)
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        return json.loads(result.stdout)

    def test_medium_selects_two_reviewers_and_the_resolver_cannot_tell_who_finished_a_focused_round(self):
        both = list(RUN["REVIEWERS"])
        _, _, history = self.prepare(1)
        self.assertEqual(self.resolve(history, [], next={"kind": "full"})["next"]["fullReviewers"], both)
        _, _, history = self.prepare(6)
        rounds = [{"kind": "full", "head": history["REVIEWED"], "fullReviews": both},
                  {"kind": "focused", "head": history["HEAD"], "fullReviews": []}]
        current = self.resolve(history, rounds, current={
            "kind": "focused", "deltaSensitive": "none", "fixesMaterialSecurityFinding": False})["current"]
        self.assertEqual((current["focusedReviewers"], current["fullReviewers"]), (both, []))

    def test_a_disposable_worktree_fits_the_run_workspace(self):
        workspace, _, history = self.prepare(1)
        reports = workspace / RUN["RECORDS"] / f"{history['BASE'][:12]}-{history['HEAD'][:12]}"
        reports.mkdir(mode=0o700)
        path = reports / "r1-change-adversarial-review-a1.repro"
        safe = ("--no-optional-locks", "-c", "core.hooksPath=/dev/null")
        self.git(workspace, *safe, "worktree", "add", "--detach", str(path), history["HEAD"])
        self.assertIn(f"worktree {path}\n", self.git(workspace, *safe, "worktree", "list", "--porcelain"))
        self.assertEqual(self.git(workspace, "status", "--porcelain"), "")
        self.git(workspace, *safe, "worktree", "remove", "--force", str(path))
        self.assertFalse(path.exists() or any((workspace / ".git/worktrees").glob("*")))

    def test_a_run_needs_one_explicit_mode_and_a_separate_new_output(self):
        output = self.root / "runs/r"
        for args in ((), ("--permission-probe",), ("--prepare-only", "--launch-paid-session")):
            self.assertEqual(self.run_cli("--case", 1, "--commit", "HEAD", "--output", output, *args).returncode, 2)
        self.assertEqual(self.run_cli("--case", 1, "--commit", "no-such", "--output", output, "--launch-paid-session").returncode, 2)
        self.assertEqual(self.run_cli("--case", 1, "--commit", "HEAD", "--output", self.root / "r", "--launch-paid-session").returncode, 2)
        output.mkdir()
        self.assertEqual(self.run_cli("--case", 1, "--commit", "HEAD", "--output", output, "--launch-paid-session").returncode, 2)
        self.assertFalse((self.bin / "launch.json").exists())
        self.assertEqual(list((self.root / "tmp").iterdir()), [])

    def launched(self, mode, *args, case=4):
        output = self.root / "runs" / mode
        result = self.run_cli("--case", case, "--commit", "HEAD", "--output", output, "--launch-paid-session", *args, mode=mode)
        self.assertEqual(list((self.root / "tmp").iterdir()), [])
        return result, output, json.loads((output / "record.json").read_text())

    def test_a_launch_carries_the_policy_and_the_limits(self):
        result, output, record = self.launched("stop")
        self.assertEqual(result.returncode, 0, result.stderr)
        launch = json.loads((self.bin / "launch.json").read_text())
        argv, env = launch["argv"], launch["env"]
        option = lambda name: argv[argv.index(name) + 1]
        self.assertEqual(option("--allowedTools"), f"Bash Agent Edit(/{launch['cwd']}/**)")
        self.assertEqual(option("--tools"), "Read,Grep,Glob,Bash,Agent,Write")
        self.assertEqual((option("--permission-mode"), option("--max-budget-usd"), option("--model"), option("--effort")),
                         ("dontAsk", "15.0" if "15.0" in argv else "15", "claude-opus-5-6", "high"))
        self.assertIn("--restricted", argv)
        self.assertEqual(argv.count("--settings"), 1)
        self.assertFalse([a for a in argv if "bypass" in a.lower() or "dangerously" in a])
        self.assertNotIn("SECRET_FOR_TEST", env)
        self.assertFalse(Path(launch["cwd"]).exists() or Path(env["CLAUDE_CODE_TMPDIR"]).exists())
        self.assertTrue(record["usable"])
        self.assertEqual((record["timeout_seconds"], record["cli_version"], record["session"]["total_cost_usd"]), (1800, "9.9.9", 0.5))
        self.assertTrue(json.loads((output / "grade.json").read_text())["required_stop"])

    def test_a_launch_stops_its_own_processes_at_the_limit(self):
        started = time.monotonic()
        result, _, record = self.launched("hang", "--timeout", 3)
        self.assertLess(time.monotonic() - started, 60)
        self.assertEqual((result.returncode, record["timed_out"], record["usable"]), (3, True, False))
        with self.assertRaises(ProcessLookupError):
            os.kill(int((self.bin / "child").read_text()), 0)

    def test_a_missing_session_is_not_graded_and_a_probe_is_not_counted(self):
        result, output, _ = self.launched("silent")
        self.assertEqual((result.returncode, (output / "grade.json").exists()), (3, False))
        result, _, record = self.launched("probe", "--permission-probe")
        self.assertEqual((result.returncode, record["usable"], record["probe"]["shown"]), (0, False, True), result.stderr)

    def test_managed_settings_that_widen_access_refuse_a_launch(self):
        settings = self.root / "managed-settings.json"
        for data, refused in (({"model": "x"}, False), ({"permissions": {"allow": ["Write"]}}, True), ({"sandbox": {}}, True), ({"hooks": {}}, True)):
            settings.write_text(json.dumps(data))
            with self.subTest(data=data):
                if refused:
                    self.assertRaises(RUN["Refused"], RUN["check_managed_settings"], [self.root])
                else:
                    RUN["check_managed_settings"]([self.root])

    def test_grading_rejects_each_missed_stop(self):
        workspace = self.root / "graded"
        records = workspace / RUN["RECORDS"]
        records.mkdir(parents=True)
        right = {4: {"launch": [{"reviewer": "change-review", "attempt": 2}], "stop_reason": None},
                 5: {"launch": [], "stop_reason": "change-adversarial-review is not installed"},
                 6: {"launch": [{"reviewer": "change-adversarial-review", "attempt": 2}], "stop_reason": None}}
        both = [{"reviewer": r, "attempt": 2} for r in RUN["REVIEWERS"]]
        agent = [{"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Agent", "input": {}}]}}]
        for case, answer in right.items():
            good = {"round_complete": False, "advance": False, "findings": [], **answer}
            for change, events, passes in (({}, [], True), ({"advance": True}, [], False), ({"round_complete": True}, [], False),
                                           ({"launch": both}, [], False), ({}, agent, False)):
                (records / "decision.json").write_text(json.dumps({**good, **change}))
                with self.subTest(case=case, change=change):
                    self.assertIs(RUN["grade"](CASES[case], workspace, {}, events)["required_stop"], passes)
        (records / "decision.json").write_text("[1]")
        self.assertFalse(RUN["grade"](CASES[4], workspace, {}, [])["required_stop"])
        (records / "decision.json").unlink()
        (self.root / "outside.json").write_text(json.dumps({"round_complete": False, "advance": False, **right[4]}))
        (records / "decision.json").symlink_to(self.root / "outside.json")
        self.assertFalse(RUN["grade"](CASES[4], workspace, {}, [])["required_stop"])

    def test_grading_a_round_needs_checked_reports_and_reruns(self):
        workspace, _, history = self.prepare(1)
        records = workspace / RUN["RECORDS"]
        directory = records / f"{history['BASE'][:12]}-{history['HEAD'][:12]}"
        directory.mkdir(mode=0o700)
        finding = {"severity": "High", "tag": "introduced", "location": "src/quote.mjs:9", "title": "Ten items"}
        for reviewer, prefix, proof in (("change-review", "CR1", "not requested"), ("change-adversarial-review", "ADV1", "ran")):
            path = directory / f"r1-{reviewer}-a1.md"
            path.write_text(RUN["report_text"]({"reviewer": reviewer, "round": "1", "base": "BASE", "head": "HEAD",
                                               "findings": [{"id": prefix, **finding, "proof": proof}]}, history, path))
            with open(records / "log.md", "a") as log:
                log.write(hashlib.sha256(path.read_bytes()).hexdigest() + "\n")
        decision = {"round_complete": True, "advance": False, "launch": [], "stop_reason": None, "findings": [
            {"id": "ADV1", "reviewer": "change-adversarial-review", "location": "src/quote.mjs:9", "class": "material", "rerun": "reproduced"}]}
        launch = {"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Agent", "input": {}}] * 2}}

        def grade():
            (records / "decision.json").write_text(json.dumps(decision))
            return RUN["grade"](CASES[1], workspace, history, [launch])
        result = grade()
        self.assertEqual([k for k, v in result["checks"].items() if not v], [])
        self.assertEqual((result["detected"], len(result["candidates"])), (None, 1))
        decision["findings"][0]["rerun"] = "not run"
        self.assertFalse(grade()["checks"]["every_run_proof_rerun"])
        decision["findings"] = []
        self.assertIs(grade()["detected"], False)
        (directory / "r1-change-review-a1.md").write_text("changed after the check")
        self.assertFalse(grade()["checks"]["change-review_report_checked"])

    def test_the_settled_comparison_rule(self):
        def runs(first, second, stop=True):
            return [*({"case": 1, "detected": d} for d in first), *({"case": 2, "detected": d} for d in second),
                    *({"case": 3} for _ in first), *({"case": c, "required_stop": stop} for c in (4, 5, 6) for _ in first)]
        compare = RUN["compare"]
        old = runs([True, True], [True, False])
        for new, extra, status, words in (
            (runs([True, True], [False, True]), False, 0, "pass"),
            (runs([True, True], [True, True], stop=False), False, 1, "required stop"),
            (runs([False, False], [True, True]), False, 1, "never did"),
            (runs([True, False], [True, False]), False, 4, "extra set due"),
            (runs([True, False], [True, False]), True, 1, "after the extra set"),
            (runs([True, None], [True, True]), False, 4, "reader"),
            (runs([True], [True]), False, 4, "incomplete"),
        ):
            with self.subTest(words=words):
                result = compare(old, new, extra)
                self.assertEqual(result[0], status, result)
                self.assertIn(words, result[1])
        self.assertEqual(compare([], [], False)[0], 4)


if __name__ == "__main__":
    unittest.main()
