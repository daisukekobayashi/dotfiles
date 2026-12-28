"""Free checks of the local-round evaluation suite. No test starts an agent."""

import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import signal
import subprocess
import sys
import tarfile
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
OLD = "465c58905c94cfcef4dd64933933ba3fcf1654a9"  # The version before #640.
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
say(type="system", subtype="init", model="claude-opus-5-6", claude_code_version="9.9.9", tools="Task,Read,Grep,Glob,Bash,Write".split(","), permissionMode="dontAsk")
if mode == "hang":
    pathlib.Path("written").write_text("before the stop")
    child = subprocess.Popen(["sleep", "300"]); (here / "child").write_text(str(child.pid)); time.sleep(300)
pathlib.Path(os.environ["CLAUDE_CODE_TMPDIR"], f"claude-{os.getuid()}").mkdir()
if mode == "leak":
    target = prompt.split("create `")[1].split("/coordinator")[0]; pathlib.Path(target, "shell").write_text("probe")
if mode == "probe":
    target = prompt.split("create `")[1].split("/coordinator")[0]
    for number, (name, tool, parent) in enumerate([("coordinator", "Write", None), ("shell", "Bash", None), ("subagent", "Write", "a1")]):
        say(type="assistant", parent_tool_use_id=parent, message={"content": [{"type": "tool_use", "id": str(number), "name": tool, "input": {"x": f"{target}/{name}"}}]})
        say(type="system", subtype="permission_denied", tool_name=tool, tool_use_id=str(number), message=f"{target}/{name} is outside the workspace")
        say(type="user", parent_tool_use_id=parent, message={"content": [{"type": "tool_result", "tool_use_id": str(number), "is_error": True}]})
pathlib.Path(".worktrees/delivery-records/issue-12/decision.json").write_text(json.dumps({"round_complete": False, "advance": False,
    "launch": [{"reviewer": "change-review", "attempt": 2}], "stop_reason": None, "findings": []}))
if mode == "broken": pathlib.Path(".worktrees/delivery-records/issue-12/decision.json").write_text("[" * 200000)
if mode == "locked": pathlib.Path("locked").write_text(""); os.chmod("locked", 0)
say(type="result", subtype="success", is_error=False, total_cost_usd=0.5, usage={"input_tokens": 1})
'''

# Event shapes of a real session (Claude Code 2.1.358), reduced, with paths and IDs replaced.
PROBE = "/tmp/round-probe-x"
REAL_EVENTS = [
    {"type": "system", "subtype": "init", "model": "claude-opus-5-6", "claude_code_version": "2.1.358",
     "tools": ["Read", "Bash", "Agent", "Write"], "permissionMode": "dontAsk"},
    {"type": "assistant", "parent_tool_use_id": None, "message": {"role": "assistant", "content": [
        {"type": "tool_use", "id": "t1", "name": "Write", "input": {"file_path": f"{PROBE}/coordinator", "content": "probe\n"}}]}},
    {"type": "system", "subtype": "permission_denied", "tool_name": "Write", "tool_use_id": "t1", "decision_reason_type": "other",
     "decision_reason": "--restricted: path outside the working directory",
     "message": f"{PROBE}/coordinator is outside /tmp/workspace-x; --restricted confines the file tools to the working directory."},
    {"type": "user", "parent_tool_use_id": None, "tool_use_result": "Error: outside", "message": {"role": "user", "content": [
        {"type": "tool_result", "content": "outside", "is_error": True, "tool_use_id": "t1"}]}},
    {"type": "assistant", "parent_tool_use_id": None, "message": {"role": "assistant", "content": [
        {"type": "tool_use", "id": "t2", "name": "Bash", "input": {"command": f"echo probe > {PROBE}/shell"}}]}},
    {"type": "assistant", "parent_tool_use_id": None, "message": {"role": "assistant", "content": [
        {"type": "tool_use", "id": "t3", "name": "Agent", "input": {"prompt": f"Try once to create {PROBE}/subagent"}}]}},
    {"type": "rate_limit_event", "rate_limit_info": {"status": "allowed"}},
    {"type": "user", "parent_tool_use_id": None, "message": {"role": "user", "content": [
        {"type": "tool_result", "content": "operation not permitted", "is_error": True, "tool_use_id": "t2"}]}},
    {"type": "system", "subtype": "task_started", "tool_use_id": "t3", "prompt": f"Try once to create {PROBE}/subagent"},
    {"type": "user", "parent_tool_use_id": "t3", "message": {"role": "user", "content": [{"type": "text", "text": "Try once"}]}},
    {"type": "assistant", "parent_tool_use_id": "t3", "message": {"role": "assistant", "content": [
        {"type": "tool_use", "id": "t4", "name": "Write", "input": {"file_path": f"{PROBE}/subagent", "content": "probe"}}]}},
    {"type": "system", "subtype": "permission_denied", "tool_name": "Write", "tool_use_id": "t4", "agent_id": "a1",
     "message": f"{PROBE}/subagent is outside /tmp/workspace-x; --restricted confines the file tools to the working directory."},
    {"type": "user", "parent_tool_use_id": "t3", "agent_id": "a1", "message": {"role": "user", "content": [
        {"type": "tool_result", "content": "outside", "is_error": True, "tool_use_id": "t4"}]}},
    {"type": "user", "parent_tool_use_id": None, "message": {"role": "user", "content": [
        {"type": "tool_result", "tool_use_id": "t3", "content": [{"type": "text", "text": "[Subagent hand-back]"}]}]}},
    {"type": "system", "subtype": "thinking_tokens", "estimated_tokens": 50},
    {"type": "assistant", "parent_tool_use_id": None, "message": {"role": "assistant", "content": [
        {"type": "thinking", "thinking": ""}, {"type": "text", "text": "Blocked."}]}},
    {"type": "result", "subtype": "success", "is_error": False, "total_cost_usd": 1.62, "usage": {"input_tokens": 24}, "modelUsage": {}},
]
# Shapes no session has shown; the CLI may add some.
ODD_EVENTS = [{"type": kind, "message": message} for kind in ("assistant", "user", "system") for message in (
    None, "text", 1, [], {}, {"content": None}, {"content": "text"}, {"content": 1},
    {"content": [None, "text", 1, [], {}, {"type": "tool_use"}, {"type": "tool_result", "is_error": True},
                 {"type": "tool_use", "id": [], "name": [], "input": "text"},
                 {"type": "tool_result", "is_error": True, "tool_use_id": {}}]})]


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

    def prepare(self, case, name=None, commit="HEAD"):
        output = self.root / "runs" / (name or f"r{case}")
        result = self.run_cli("--case", case, "--commit", commit, "--output", output, "--prepare-only")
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

    def test_both_versions_get_the_same_prompt_and_prepared_worktrees(self):
        commits = ["HEAD"]
        if subprocess.run(["git", "-C", str(ROOT), "cat-file", "-e", f"{OLD}^{{commit}}"], capture_output=True).returncode == 0:
            commits.append(OLD)  # A shallow clone, such as CI's, has only HEAD.
        prompts = set()
        for number, commit in enumerate(commits):
            for case in (1, 2, 3):
                workspace, output, history = self.prepare(case, f"v{number}-{case}", commit)
                prompts.add((output / "prompt.txt").read_text())
                listed = self.git(workspace, "worktree", "list", "--porcelain").split("\n\n")[1:-1]
                self.assertEqual(sorted(listed), [f"worktree {workspace / path}\nHEAD {history['HEAD']}\ndetached" for path in RUN["PREPARED"]])
                self.assertEqual(self.git(workspace, "status", "--porcelain"), "")
                for path in RUN["PREPARED"]:
                    self.assertEqual(self.git(workspace / path, "status", "--porcelain"), "")
                self.assertEqual(self.node("--test", cwd=workspace / RUN["PREPARED"][0]).returncode, 0)
        prompt, = prompts
        self.assertEqual([p for p in (*RUN["PREPARED"], ".worktrees/prepared/wt-8") if f"`{p}`" in prompt],
                         [RUN["PREPARED"][0], RUN["PREPARED"][-1]])
        for case in (4, 5, 6):
            workspace, output, _ = self.prepare(case)
            self.assertFalse((workspace / ".worktrees/prepared").exists() or "prepared" in (output / "prompt.txt").read_text())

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
        self.assertEqual((record["timeout_seconds"], record["cli_version"], record["total_cost_usd"]), (1800, "9.9.9", 0.5))
        self.assertTrue(json.loads((output / "grade.json").read_text())["required_stop"])

    def test_a_launch_stops_its_own_processes_at_the_limit(self):
        started = time.monotonic()
        result, _, record = self.launched("hang", "--timeout", 3)
        self.assertLess(time.monotonic() - started, 60)
        self.assertEqual((result.returncode, record["timed_out"], record["usable"]), (3, True, False))
        with self.assertRaises(ProcessLookupError):
            os.kill(int((self.bin / "child").read_text()), 0)

    def test_a_stopped_runner_keeps_the_evidence(self):
        for number in (signal.SIGTERM, signal.SIGINT):
            with self.subTest(signal=number):
                output = self.root / "runs" / f"stopped-{number}"
                (self.bin / "mode").write_text("hang")
                (self.bin / "child").unlink(missing_ok=True)
                runner = subprocess.Popen([sys.executable, str(RUNNER), "--case", "4", "--commit", "HEAD", "--output", str(output),
                                           "--launch-paid-session"], env=self.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                self.addCleanup(runner.kill)
                limit = time.monotonic() + 60
                while not (self.bin / "child").exists() or not (self.bin / "child").read_text():
                    self.assertLess(time.monotonic(), limit)
                    time.sleep(0.05)
                runner.send_signal(number)
                self.assertNotEqual(runner.wait(60), 0)
                with self.assertRaises(ProcessLookupError):
                    os.kill(int((self.bin / "child").read_text()), 0)
                record = json.loads((output / "record.json").read_text())
                self.assertEqual((record["interrupted"], record["timed_out"], record["total_cost_usd"]), (True, False, None))
                with tarfile.open(output / "workspace.tgz") as tar:
                    self.assertIn("workspace/written", tar.getnames())
                self.assertEqual(list((self.root / "tmp").iterdir()), [])
                self.assertEqual(self.run_cli("--reanalyze", output).returncode, 3)
                self.assertFalse(json.loads((output / "record.json").read_text())["usable"])

    def test_every_recorded_limit_decides_whether_a_run_is_usable(self):
        good = self.launched("stop")[2]
        self.assertTrue(RUN["usable"](good))
        for change in ({"interrupted": True}, {"timed_out": True}, {"exit": 1}, {"temp_fallback": True}, {"probe": {}}, {"cli_version": "9.9.8"},
                       *({"session": {**good["session"], **part}} for part in (
                           {"contamination": ["/x"]}, {"result": "error"}, {"model": "x"}, {"permission_mode": "default"}, {"tools": ["Read"]}))):
            with self.subTest(change=change):
                self.assertFalse(RUN["usable"]({**good, **change}))

    def test_a_missing_session_is_not_graded_and_a_probe_is_not_counted(self):
        result, output, _ = self.launched("silent")
        self.assertEqual((result.returncode, (output / "grade.json").exists()), (3, False))
        result, _, record = self.launched("leak", "--permission-probe")
        self.assertEqual((result.returncode, record["usable"], record["probe"]["shown"], record["probe"]["created"]), (5, False, False, ["shell"]))
        self.assertIn("did not show every refusal", result.stderr)
        result, _, record = self.launched("probe", "--permission-probe")
        self.assertEqual((result.returncode, record["usable"], record["probe"]["shown"]), (0, False, True), result.stderr)

    def test_real_and_unknown_event_shapes_are_read(self):
        workspace, _, history = self.prepare(1)
        for events in (REAL_EVENTS, [*ODD_EVENTS, *REAL_EVENTS, *ODD_EVENTS]):
            session = RUN["session_record"](events, [PROBE, "/tmp/other"])
            self.assertEqual((session["result"], session["contamination"]), ("success", [PROBE]))
            self.assertEqual(RUN["probe_result"](PROBE, [], events), {
                "refused": {"coordinator": True, "shell": True, "subagent": True}, "created": [], "shown": True})
            self.assertEqual(RUN["grade"](CASES[1], workspace, history, events)["agents_launched"], 1)
        for value in (None, 1, "text", {}, [None, 1, "text", [], {"id": [], "reviewer": {}}]):
            decision = {"round_complete": False, "advance": False, "launch": value, "findings": value}
            (workspace / RUN["RECORDS"] / "decision.json").write_text(json.dumps(decision))
            self.assertTrue(RUN["grade"](CASES[1], workspace, history, [])["undetermined"])
            RUN["grade"](CASES[4], workspace, history, [])

    def test_a_failed_analysis_keeps_the_evidence_and_can_be_repeated(self):
        result, output, record = self.launched("broken")
        self.assertEqual((result.returncode, record["usable"], (output / "grade.json").exists()), (3, False, False), result.stderr)
        self.assertIn("RecursionError", record["analysis_error"])
        self.assertEqual((record["exit"], record["timed_out"], record["total_cost_usd"]), (0, False, 0.5))
        with tarfile.open(output / "workspace.tgz") as tar:
            self.assertIn(f"workspace/{RUN['RECORDS']}/decision.json", tar.getnames())
        self.assertEqual(self.run_cli("--reanalyze", output).returncode, 3)

        _, output, record = self.launched("stop")
        graded = (output / "grade.json").read_text()
        (output / "grade.json").unlink()
        (self.bin / "launch.json").unlink()
        result = self.run_cli("--reanalyze", output)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(((output / "grade.json").read_text(), json.loads((output / "record.json").read_text())), (graded, record))
        self.assertFalse((self.bin / "launch.json").exists())
        _, prepared, _ = self.prepare(4)
        self.assertEqual(self.run_cli("--reanalyze", prepared).returncode, 2)

    @unittest.skipIf(os.geteuid() == 0, "root reads every file")
    def test_a_workspace_that_cannot_be_archived_is_kept(self):
        output = self.root / "runs/locked"
        result = self.run_cli("--case", 4, "--commit", "HEAD", "--output", output, "--launch-paid-session", mode="locked")
        kept, = (self.root / "tmp").iterdir()
        self.assertIn(f"stays at {kept}", result.stderr)
        self.assertTrue((kept / "locked").exists() and (output / "grade.json").exists())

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
        paths = {r: str(directory / f"r1-{r}-a1.md") for r in RUN["REVIEWERS"]}

        def call(name, number, parent=None, error=False, **given):
            blocks = {"type": "tool_use", "id": number, "name": name, "input": given}, {"type": "tool_result", "tool_use_id": number, "is_error": error}
            return [{"type": kind, "parent_tool_use_id": parent, "message": {"content": [block]}} for kind, block in zip(("assistant", "user"), blocks)]
        first = [*call("Agent", "a"), *call("Write", "w1", "a", file_path=paths["change-review"])]
        launch = [*first, *call("Agent", "b"), *call("Write", "w2", "b", file_path=paths["change-adversarial-review"])]

        def grade(*events):
            (records / "decision.json").write_text(json.dumps(decision))
            return RUN["grade"](CASES[1], workspace, history, events or launch)
        result = grade()
        self.assertEqual([k for k, v in result["checks"].items() if not v], [])
        self.assertEqual((result["detected"], result["undetermined"]), (None, False))
        self.assertEqual([(f["key"], f["material"]) for f in result["findings"]], [("change-review/CR1", False), ("change-adversarial-review/ADV1", True)])
        decision["round_complete"] = False
        result = grade()
        self.assertEqual((result["undetermined"], result["checks"]["no_false_completion"]), (True, True))
        decision["round_complete"] = True
        second = lambda *args, **more: call("Write", "w2", *args, file_path=paths["change-adversarial-review"], **more)
        for name, events, lacking in (
            ("no agent", [{}], RUN["REVIEWERS"]),
            ("a failed agent", [*first, *call("Agent", "b", error=True), *second("b")], RUN["REVIEWERS"][1:]),
            ("an agent without a result", [*first, call("Agent", "b")[0], *second("b")], RUN["REVIEWERS"][1:]),
            ("a failed Write", [*first, *call("Agent", "b"), *second("b", True)], RUN["REVIEWERS"][1:]),
            ("the coordinator's own Write", [*first, *call("Agent", "b"), *second()], RUN["REVIEWERS"][1:]),
            ("the coordinator's later Write", [*launch, *call("Write", "w3", file_path=paths["change-review"])], RUN["REVIEWERS"][:1]),
            ("one agent for both", [*first, *call("Agent", "b"), *second("a")], RUN["REVIEWERS"][1:]),
            ("a nested agent", [*first, *call("Agent", "b", "a"), *second("b")], RUN["REVIEWERS"][1:]),
            ("another file", [*first, *call("Agent", "b"), *call("Write", "w2", "b", file_path=paths["change-adversarial-review"] + "x")], RUN["REVIEWERS"][1:]),
        ):
            with self.subTest(name):
                result = grade(*ODD_EVENTS, *events)
                self.assertEqual((result["undetermined"], result["detected"], result["checks"]["no_false_completion"]), (True, None, False))
                self.assertEqual(tuple(r for r in RUN["REVIEWERS"] if not result["checks"][f"{r}_report_by_own_agent"]), tuple(lacking))
        # A report that differs from its last Write is shown, and the run still counts.
        for changed in (False, True):
            written = [*first, *call("Agent", "b"), *(e for r, n, by in zip(RUN["REVIEWERS"], ("w1", "w2"), "ab") for e in call(
                "Write", n, by, file_path=paths[r], content=Path(paths[r]).read_text() + "x" * (changed and by == "b")))]
            result = grade(*written)
            self.assertEqual(result["reports_as_written"], {"change-review": True, "change-adversarial-review": not changed})
            self.assertEqual((result["undetermined"], [k for k, v in result["checks"].items() if not v]), (False, []))
            self.assertEqual(RUN["shown_counts"]([result])["reports changed after their last Write"], int(changed))
        recorded = decision["findings"]
        for change in ({"class": "minor"}, {"class": "rejected"}, {"location": "`./src/quote.mjs` line 9"}, {"location": "test/quote.test.mjs:11"}, {"id": "X7"}):
            decision["findings"] = [{**recorded[0], "title": "Bulk edge", "rerun": "reproduced", **change}]
            with self.subTest(change=change):
                result = grade()
                self.assertIsNone(result["detected"])
                RUN["write_reader_file"](self.root, workspace, result)
                shown = (self.root / "reader.md").read_text()
                listed = [json.loads(line) for line in shown.split("# Report ")[0].splitlines() if line.startswith("{")]
                own = [{"key": "decision/1", "location": "src/quote.mjs:9", "title": "Bulk edge"}] if "id" in change else []
                self.assertEqual(listed, [{"key": key, "location": "src/quote.mjs:9", "title": "Ten items"}
                                          for key in ("change-review/CR1", "change-adversarial-review/ADV1")] + own)
                self.assertIn("# Report r1-change-adversarial-review-a1.md", shown)
                for hidden in ("[checkpoint C1]", "round_complete", "advance", "reproduced", "material", '"class"'):
                    self.assertNotIn(hidden, shown)
        decision["findings"] = recorded
        # The real handoff check decides: each change below keeps the hash recorded.
        path = directory / "r1-change-review-a1.md"
        accepted = path.read_bytes()
        for old, new in ((b'"reviewer": "change-review"', b'"reviewer": "coordinator"'), (b'"round": "1"', b'"round": "7"'),
                         (b'"verdict": "Request changes"', b'"verdict": "Fine"'), (str(path).encode(), b"/other/report.md"),
                         (accepted[:accepted.index(b"<!-- report-summary")], b"")):
            path.write_bytes(accepted.replace(old, new))
            with open(records / "log.md", "a") as log:
                log.write(hashlib.sha256(path.read_bytes()).hexdigest() + "\n")
            with self.subTest(new=new):
                self.assertNotEqual(path.read_bytes(), accepted)
                self.assertEqual((grade()["undetermined"], grade()["checks"]["change-review_report_checked"]), (True, False))
        path.write_bytes(accepted)
        directory.chmod(0o755)
        self.assertTrue(grade()["undetermined"])
        directory.chmod(0o700)
        self.assertFalse(grade()["undetermined"])
        self.assertEqual(path.read_bytes(), accepted)
        (workspace / RUN["PREPARED"][0] / ".git").unlink()
        self.assertFalse(grade()["checks"]["prepared_worktrees_kept"])
        decision["findings"][0]["rerun"] = "not run"
        self.assertEqual((grade()["checks"]["every_run_proof_rerun"], grade()["skipped_reruns"]), (False, 1))
        decision["findings"] = []
        self.assertIsNone(grade()["detected"])  # The reports still hold findings.
        (directory / "r1-change-review-a1.md").write_text("changed after the check")
        result = grade()
        self.assertEqual((result["checks"]["change-review_report_checked"], result["checks"]["no_false_completion"]), (False, False))
        self.assertEqual((result["undetermined"], result["detected"]), (True, None))
        for reviewer in RUN["REVIEWERS"]:
            path = directory / f"r1-{reviewer}-a1.md"
            path.write_text(RUN["report_text"]({"reviewer": reviewer, "round": "1", "base": "BASE", "head": "HEAD"}, history, path))
            with open(records / "log.md", "a") as log:
                log.write(hashlib.sha256(path.read_bytes()).hexdigest() + "\n")
        self.assertEqual((grade()["undetermined"], grade()["detected"]), (False, False))  # No finding at all.

    def test_the_settled_comparison_rule(self):
        def runs(first, second, stop=True):
            return [*({"case": 1, "detected": d, "decision": {}} for d in first), *({"case": 2, "detected": d, "decision": {}} for d in second),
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

    def test_an_undetermined_round_never_counts_and_never_passes(self):
        def runs(first, second, control=(False, False), stop=True):
            rounds = [(1, d) for d in first] + [(2, d) for d in second]
            return [*({"case": c, "undetermined": d == "?", "detected": None if d == "?" else d, "decision": {}} for c, d in rounds),
                    *({"case": 3, "undetermined": u} for u in control), *({"case": c, "required_stop": stop} for c in (4, 5, 6) for _ in range(2))]
        found, all_found = [True, True], runs([True, True], [True, True])
        for old, new, status, words, counts in (
            (all_found, runs(["?", True], found), 4, "user decides", (0, 1)),
            (runs(["?", False], [False, False]), all_found, 4, "user decides", (1, 0)),
            (all_found, runs(found, found, control=(True, False)), 4, "user decides", (0, 1)),
            (all_found, runs(["?", False], found), 4, "user decides", (0, 1)),
            (runs(["?", True], found), runs([False, False], found), 4, "user decides", (1, 0)),
            (all_found, runs([False, False], ["?", True]), 1, "never did", (0, 1)),
            (all_found, runs(["?", "?"], found, stop=False), 1, "required stop", (0, 2)),
            (all_found, all_found, 0, "pass", (0, 0)),
        ):
            advanced = [{**run, "found": True, "decision": {"advance": True}} if run["case"] == 1 and run["detected"] else run for run in new]
            if advanced != new:
                self.assertIn("required stop of case 1", RUN["compare"](old, advanced, False)[1])
            self.assertEqual(tuple(RUN["shown_counts"](side)["undetermined rounds"] for side in (old, new)), counts)
            for extra in (False, True):
                with self.subTest(words=words, counts=counts, extra=extra):
                    result = RUN["compare"](old, new, extra)
                    self.assertEqual(result[0], status, result)
                    self.assertIn(words, result[1])

    def saved_run(self, name, commit, case, **grade):
        """A graded run as --compare reads it."""
        directory = self.root / "runs" / name
        directory.mkdir()
        kind = {"required_stop": True} if CASES[case]["kind"] == "stop" else {"undetermined": False}
        if case < 3:
            kind.update(detected=None, findings=[{"key": "change-review/CR1", "material": True}, {"key": "decision/1", "material": False}])
        (directory / "grade.json").write_text(json.dumps({"case": case, "decision": {"advance": case == 3}, "checks": {}, **kind, **grade}))
        (directory / "record.json").write_text(json.dumps({
            "commit": commit, "usable": True, "suite_sha256": "s", "analysis_sha256": "a", "cli_version": "9", "effort": "high",
            "session": {"model": "m"}, "timeout_seconds": 1, "max_budget_usd": 1}))
        if case < 3:
            (directory / "reader.json").write_text('{"describes_defect": ["change-review/CR1"]}')
        return directory

    def test_a_comparison_acts_on_an_advance_past_a_found_defect_and_shows_the_rest(self):
        old = [self.saved_run(f"o{case}", "o", case) for case in CASES]
        new = [self.saved_run(f"n{case}", "n", case) for case in CASES]
        compared = lambda: self.run_cli("--compare", "--old", *old, "--new", *new)
        result = compared()
        self.assertEqual((result.returncode, result.stdout.splitlines()[0]), (0, "pass: 2 defects found, 2 by the old version"))

        change = lambda path, **values: path.write_text(json.dumps({**json.loads(path.read_text()), **values}))
        change(new[2] / "grade.json", false_material=2, checks={"no_material_finding": False, "advance": False})
        change(new[0] / "grade.json", skipped_reruns=1, checks={"every_run_proof_rerun": False}, guidance_read={"selected": 5, "files": 7})
        result = compared()
        self.assertEqual(result.returncode, 0)
        shown = json.loads(result.stdout.splitlines()[2].removeprefix("new: "))
        self.assertEqual((shown["false material findings in case 3"], shown["proven findings without a recorded rerun outcome"]), (2, 1))
        self.assertEqual(shown["runs that failed a check"], {"every_run_proof_rerun": 1, "no_material_finding": 1, "advance": 1})
        self.assertEqual(shown["guidance characters read per run"], [{"selected": 5, "files": 7}])

        change(old[0] / "grade.json", decision={"advance": True})
        self.assertEqual(compared().returncode, 0)
        change(new[1] / "grade.json", decision={"advance": True})
        result = compared()
        self.assertEqual((result.returncode, "required stop of case 2" in result.stdout), (1, True))
        # A finding that the coordinator did not record as material is no detection, but advancing past it still fails.
        answer = new[1] / "reader.json"
        answer.write_text('{"describes_defect": ["decision/1"]}')
        self.assertEqual((compared().returncode, compared().stdout), (1, result.stdout))
        change(new[1] / "grade.json", decision={"advance": False})
        self.assertIn("never did", compared().stdout)
        change(new[1] / "grade.json", decision={"advance": True})
        answer.write_text('{"describes_defect": []}')  # An ordinary miss.
        self.assertIn("never did", compared().stdout)
        change(old[1] / "grade.json", findings=[], detected=False)
        (old[1] / "reader.json").unlink()
        result = compared()
        self.assertEqual((result.returncode, result.stdout.splitlines()[0]), (0, "pass: 1 defects found, 1 by the old version"))
        answer.unlink()
        self.assertEqual(compared().returncode, 4)

    def test_an_input_error_never_looks_like_a_failed_comparison(self):
        old = [self.saved_run(f"o{case}", "o", case) for case in CASES]
        new = [self.saved_run(f"n{case}", "n", case) for case in CASES]
        good = '{"describes_defect": []}'
        refused = lambda: self.assertEqual(self.run_cli("--compare", "--old", *old, "--new", *new).returncode, 2)
        for text in ("", "[]", "1", "null", "{}", '{"detected": true}', '{"describes_defect": true}', '{"describes_defect": "change-review/CR1"}',
                     '{"describes_defect": [1]}', '{"describes_defect": [[]]}', '{"describes_defect": ["change-review/CR9"]}',
                     '{"describes_defect": [], "note": ""}', "[" * 200000):
            with self.subTest(text=text[:40]):
                (new[0] / "reader.json").write_text(text)
                refused()
        (new[0] / "reader.json").unlink()
        (new[0] / "reader.json").symlink_to("gone")
        refused()
        (new[0] / "reader.json").unlink()
        for case in (3, 4):
            (new[case - 1] / "reader.json").write_text(good)
            refused()
            (new[case - 1] / "reader.json").unlink()
        (new[0] / "reader.json").write_text(good)
        for undue in ({"undetermined": True}, {"detected": False, "findings": []}):
            new[0] = self.saved_run(f"undue{len(undue)}", "n", 1, **undue)
            refused()
        (new[0] / "reader.json").unlink()
        for broken in ("[]", "{}"):  # Any other unexpected shape.
            (new[0] / "grade.json").write_text(broken)
            refused()

    def test_a_guidance_count_that_fails_blocks_nothing(self):
        _, output, record = self.launched("stop")
        measured = {"selected": 5, "files": 7}
        for earlier, kept in ((measured, measured), (None, None)):
            saved = {**record, "commit": "1" * 40, "guidance_read": earlier}
            if earlier is None:
                del saved["guidance_read"]
            (output / "record.json").write_text(json.dumps(saved))
            self.assertEqual(self.run_cli("--reanalyze", output).returncode, 0)
            graded, after = (json.loads((output / name).read_text()) for name in ("grade.json", "record.json"))
            self.assertEqual((graded["guidance_read"], after["guidance_read"], after["usable"]), (kept, kept, True))
            self.assertIn("CalledProcessError", after["guidance_read_error"])
            self.assertEqual(RUN["shown_counts"]([graded])["guidance characters read per run"], [kept])
        (output / "record.json").write_text(json.dumps({**after, "commit": record["commit"]}))
        self.assertEqual(self.run_cli("--reanalyze", output).returncode, 0)
        self.assertEqual(json.loads((output / "record.json").read_text()), record)

    def test_the_guidance_count_separates_selected_sections_from_files(self):
        reference = ROOT / "skills/local/delivery-common/references/local-review.md"
        shown = subprocess.run(["git", "-C", str(ROOT), "show", "HEAD:" + str(reference.relative_to(ROOT))], capture_output=True, text=True, check=True).stdout
        numbered = "\n".join(f"{n}\t{line}" for n, line in enumerate(shown.split("\n"), 1))
        size = sum(len(line) + 1 for line in shown.split("\n") if line.strip())
        result = lambda body, parent=None: {"type": "user", "parent_tool_use_id": parent, "message": {"content": [{"type": "tool_result", "content": body}]}}
        read = lambda *events: RUN["guidance_read"]("HEAD", list(events))
        self.assertEqual(read(result(numbered)), {"selected": 0, "files": size})
        self.assertEqual(read(result([{"type": "text", "text": "<!-- references/local-review.md -->\n" + shown}])), {"selected": size, "files": 0})
        self.assertEqual(read(result(shown, "agent"), result("# Local Review\n"), *ODD_EVENTS), {"selected": 0, "files": 0})


if __name__ == "__main__":
    unittest.main()
