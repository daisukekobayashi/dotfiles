import hashlib
import importlib.util
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "skills/local/evaluate-skill/scripts/prepare.py"
SPEC = importlib.util.spec_from_file_location("prepare_config_check", SCRIPT)
PREPARE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(PREPARE)

DENIED = ["~/.claude", "~/.config/gh", "~/.azure"]


def settings_for(roots, tools=("Read", "Grep", "Glob"), sandbox=True, enabled=True):
    data = {"permissions": {"deny": [f"{tool}({root}/**)" for root in roots for tool in tools]}}
    data["sandbox"] = {"enabled": enabled,
                       "filesystem": {"denyRead": list(roots) if sandbox else []}}
    return data


class ClaudeConfigCheckTests(unittest.TestCase):
    """Preparing a Claude run checks, before any workspace exists, that the suite's
    settings deny every read layer of the resolved configuration directories."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="config-check-")
        # Resolved, so only the link cases below put a link on any checked path.
        self.root = Path(self.temp.name).resolve()
        self.home = self.root / "home"
        self.home.mkdir()
        # Workspaces go under a private temp root so a refusal can show none was made.
        self.tmp = self.root / "tmp"
        self.tmp.mkdir()
        self.runs = 0

    def tearDown(self):
        for path in self.root.rglob("*"):
            if path.is_dir() and not path.is_symlink():
                path.chmod(0o700)
        self.temp.cleanup()

    def suite(self, settings, name="target", declared="claude-settings.json"):
        skill = self.root / "skills" / name
        (skill / "evals/files/base").mkdir(parents=True)
        (skill / "SKILL.md").write_text("---\nname: target\n---\n# Target\n")
        (skill / "evals/files/base/README.md").write_text("fixture\n")
        suite = {"skill_name": name, "evals": [{"id": 1, "prompt": "Do it.", "fixture": "files/base"}]}
        if settings is not None:
            (skill / "evals/claude-settings.json").write_text(json.dumps(settings))
        if declared is not None and (settings is not None or declared != "claude-settings.json"):
            suite["execution"] = {"agents": {"claude": {"claude_settings": declared}}}
        path = skill / "evals/evals.json"
        path.write_text(json.dumps(suite))
        return path

    def environ(self, **extra):
        env = {"HOME": str(self.home), "TMPDIR": str(self.tmp), "PATH": os.environ["PATH"], **extra}
        return {key: value for key, value in env.items() if value != "" or key != "HOME"}

    def prepare(self, suite, agent="claude", **env):
        self.runs += 1
        output = self.root / f"run-{self.runs}"
        with mock.patch.dict(os.environ, self.environ(**env), clear=True), \
                mock.patch.object(PREPARE.tempfile, "tempdir", str(self.tmp)):
            return PREPARE.prepare(suite, 1, agent, "without-skill", output), output

    def refused(self, suite, *expected, **env):
        output = self.root / f"run-{self.runs + 1}"
        with self.assertRaises(ValueError) as caught:
            self.prepare(suite, **env)
        message = str(caught.exception)
        self.assertIn("Claude launch refused", message)
        for text in expected:
            self.assertIn(text, message)
        self.assertFalse(output.exists())
        self.assertEqual(list(self.tmp.iterdir()), [])
        return message

    def test_covered_directories_bind_the_checked_settings_into_the_launch(self):
        suite = self.suite(settings_for(DENIED))
        result, output = self.prepare(suite)
        source = suite.parent / "claude-settings.json"
        settings = str(output / "claude-settings.json")
        self.assertEqual(Path(result["workspace"]).parent, self.tmp)
        self.assertEqual(result["launch_argv"],
                         ["claude", "--disable-slash-commands", "--safe-mode", "--settings", settings])
        check = json.loads((output / "run.json").read_text())["claude_config_check"]
        self.assertEqual((check["status"], check["reason"], check["settings"], check["settings_source"]),
                         ("covered", None, settings, str(source)))
        self.assertEqual(check["environment"]["HOME"], str(self.home))
        self.assertIsNone(check["environment"]["CLAUDE_CONFIG_DIR"])
        self.assertEqual(
            [(d["name"], d["source"], d["path"]) for d in check["directories"]],
            [("claude", "default", str(self.home / ".claude")),
             ("gh", "default", str(self.home / ".config/gh")),
             ("az", "default", str(self.home / ".azure"))])

    def test_relocated_directories_outside_the_deny_roots_are_refused(self):
        suite = self.suite(settings_for(DENIED))
        self.refused(suite, "claude", "from CLAUDE_CONFIG_DIR", "Read, Grep, Glob, sandbox denyRead",
                     CLAUDE_CONFIG_DIR=str(self.home / ".claude-envs/work"))
        self.refused(suite, "gh", "from GH_CONFIG_DIR", GH_CONFIG_DIR=str(self.root / "gh"))
        self.refused(suite, "gh", "from XDG_CONFIG_HOME", XDG_CONFIG_HOME=str(self.root / "xdg"))
        self.refused(suite, "az", "from AZURE_CONFIG_DIR", AZURE_CONFIG_DIR=str(self.root / "az"))
        # A relative value would resolve against the candidate's workspace.
        self.refused(suite, "not an absolute path", CLAUDE_CONFIG_DIR="profiles/work")
        # Adding the relocated root covers it again; an empty value means unset.
        wider = self.suite(settings_for([*DENIED, "~/.claude-envs"]), name="wider")
        result, _ = self.prepare(wider, CLAUDE_CONFIG_DIR=str(self.home / ".claude-envs/work"),
                                 GH_CONFIG_DIR="", AZURE_CONFIG_DIR="")
        self.assertEqual(result["claude_config_check"]["status"], "covered")
        self.assertEqual([d["source"] for d in result["claude_config_check"]["directories"]],
                         ["CLAUDE_CONFIG_DIR", "default", "default"])

    def test_gh_directory_precedence_follows_the_cli(self):
        env = {"GH_CONFIG_DIR": "/a/gh-config", "XDG_CONFIG_HOME": "/b/xdg", "HOME": "/c"}
        gh = lambda: PREPARE.config_directories(env)[1]
        self.assertEqual((gh()["source"], gh()["path"]), ("GH_CONFIG_DIR", "/a/gh-config"))
        del env["GH_CONFIG_DIR"]
        self.assertEqual((gh()["source"], gh()["path"]), ("XDG_CONFIG_HOME", "/b/xdg/gh"))
        del env["XDG_CONFIG_HOME"]
        self.assertEqual((gh()["source"], gh()["path"]), ("default", "/c/.config/gh"))

    def test_every_read_layer_must_deny_each_directory(self):
        for case, settings, layer in [
            ("no Grep rule", settings_for(DENIED, tools=("Read", "Glob")), "Grep"),
            ("no sandbox root", settings_for(DENIED, sandbox=False), "sandbox denyRead"),
            ("sandbox off", settings_for(DENIED, enabled=False), "sandbox denyRead"),
        ]:
            with self.subTest(case):
                suite = self.suite(settings, name=case.replace(" ", "-"))
                self.refused(suite, f"claude {self.home / '.claude'} (from default)", layer)

    def test_absolute_rule_form_counts(self):
        roots = [f"/{self.home}/{rel}" for rel in (".claude", ".config/gh", ".azure")]
        suite = self.suite(settings_for(roots))
        result, _ = self.prepare(suite)
        self.assertEqual(result["claude_config_check"]["status"], "covered")

    def test_symlinked_directories_must_be_covered_on_both_sides(self):
        outside = self.root / "outside"
        outside.mkdir()
        (self.home / ".config").mkdir()
        (self.home / ".config/gh").symlink_to(outside)
        suite = self.suite(settings_for(DENIED))
        self.refused(suite, f"gh {outside} (from default)", "Read, Grep, Glob, sandbox denyRead")
        # A path outside the roots that resolves inside them is refused as well.
        (self.home / ".claude").mkdir()
        link = self.root / "claude-link"
        link.symlink_to(self.home / ".claude")
        (self.home / ".config/gh").unlink()
        self.refused(suite, f"claude {link} (from CLAUDE_CONFIG_DIR)", CLAUDE_CONFIG_DIR=str(link))

    @unittest.skipIf(os.geteuid() == 0, "root reads unreadable files")
    def test_the_check_reads_nothing_inside_the_configuration_directories(self):
        for rel in (".claude", ".config/gh", ".azure"):
            directory = self.home / rel
            directory.mkdir(parents=True)
            (directory / "credentials").write_text("sentinel\n")
            directory.chmod(0)
        suite = self.suite(settings_for(DENIED))
        result, _ = self.prepare(suite)
        self.assertEqual(result["claude_config_check"]["status"], "covered")

    def test_launch_uses_a_private_copy_of_the_checked_bytes(self):
        # A later edit of the suite's settings must not change what the run launches.
        suite = self.suite(settings_for(DENIED))
        source = suite.parent / "claude-settings.json"
        checked = source.read_bytes()
        previous = os.umask(0o022)
        try:
            result, output = self.prepare(suite)
        finally:
            os.umask(previous)
        source.write_text(json.dumps(settings_for([])))
        argv = result["launch_argv"]
        copy = Path(argv[argv.index("--settings") + 1])
        self.assertEqual(copy.parent, output)
        self.assertEqual(copy.read_bytes(), checked)
        self.assertEqual(stat.S_IMODE(copy.stat().st_mode), 0o400)
        self.assertEqual(result["claude_config_check"]["settings_sha256"],
                         hashlib.sha256(checked).hexdigest())
        # A new output directory is private: run.json names the configuration directories.
        self.assertEqual(stat.S_IMODE(output.stat().st_mode), 0o700)

    def test_settings_relative_paths_are_refused_since_the_copy_moves_their_base(self):
        for case, settings in [
            ("permission rule", {**settings_for(DENIED), "permissions": {
                "deny": settings_for(DENIED)["permissions"]["deny"] + ["Edit(/notes/**)"]}}),
            ("sandbox path", {**settings_for(DENIED), "sandbox": {
                "enabled": True, "filesystem": {"denyRead": DENIED, "allowWrite": ["build"]}}}),
            # In Claude settings a single leading / is relative to the settings file,
            # so these roots never count as the home directories they spell.
            ("single-slash roots",
             settings_for([f"{self.home}/{rel}" for rel in (".claude", ".config/gh", ".azure")])),
        ]:
            with self.subTest(case):
                suite = self.suite(settings, name=case.replace(" ", "-"))
                self.refused(suite, "relative to the settings file")

    def test_declared_settings_must_stay_inside_the_suite_and_are_checked_before_reading(self):
        # Each target is unreadable: reading it would raise PermissionError, not refuse.
        secret = self.root / "secret.json"
        secret.write_text("{}")
        secret.chmod(0)
        for case, declared in [("absolute", str(secret)), ("parent", "../../../secret.json")]:
            with self.subTest(case):
                suite = self.suite(None, name=f"outside-{case}", declared=declared)
                self.refused(suite, "claude_settings")
        linked = self.suite(None, name="outside-link", declared="linked.json")
        (linked.parent / "linked.json").symlink_to(secret)
        self.refused(linked, "claude_settings")
        # Inside the suite but inside a checked configuration directory.
        inside = self.suite(settings_for(DENIED), name="inside-config")
        (inside.parent / "claude-settings.json").chmod(0)
        self.refused(inside, "claude_settings", CLAUDE_CONFIG_DIR=str(inside.parent))

    def test_a_sandbox_read_exception_inside_a_directory_is_refused(self):
        for case, allowed, covered in [("inside gh", "~/.config/gh/hosts", False),
                                       ("above az", "~/", False),
                                       ("unknown form", "/somewhere", False),
                                       ("unrelated", "~/projects", True)]:
            with self.subTest(case):
                settings = settings_for(DENIED)
                settings["sandbox"]["filesystem"]["allowRead"] = [allowed]
                suite = self.suite(settings, name=case.replace(" ", "-"))
                if covered:
                    self.assertEqual(self.prepare(suite)[0]["claude_config_check"]["status"], "covered")
                else:
                    self.refused(suite, "allowRead")

    def test_an_unset_home_leaves_the_gh_directory_undetermined(self):
        # gh then joins .config/gh to an empty home, relative to the working directory.
        suite = self.suite(settings_for(DENIED))
        with mock.patch.object(PREPARE, "passwd_home", return_value=str(self.home)):
            self.refused(suite, "gh", "HOME is not set", HOME="")
            result, _ = self.prepare(self.suite(None, name="undeclared"), HOME="")
        check = result["claude_config_check"]
        self.assertEqual(check["status"], "uncovered")
        gh = next(d for d in check["directories"] if d["name"] == "gh")
        self.assertIsNone(gh["path"])
        self.assertIn("HOME is not set", gh["problem"])

    def test_undeclared_suites_record_unresolved_directories_and_continue(self):
        result, _ = self.prepare(self.suite(None), GH_CONFIG_DIR="profiles/gh")
        check = result["claude_config_check"]
        self.assertEqual(check["status"], "uncovered")
        gh = next(d for d in check["directories"] if d["name"] == "gh")
        self.assertEqual((gh["source"], gh["value"], gh["path"]), ("GH_CONFIG_DIR", "profiles/gh", None))
        self.assertIn("not an absolute path", gh["problem"])

    def test_suite_without_claude_settings_is_prepared_as_uncovered(self):
        result, _ = self.prepare(self.suite(None))
        self.assertEqual(result["launch_argv"], ["claude", "--disable-slash-commands", "--safe-mode"])
        check = result["claude_config_check"]
        self.assertEqual((check["status"], check["settings"], check["settings_sha256"]),
                         ("uncovered", None, None))
        self.assertIn("no claude_settings", check["reason"])

    def test_codex_preparation_is_unchanged(self):
        result, _ = self.prepare(self.suite(settings_for([])), agent="codex")
        self.assertNotIn("claude_config_check", result)

    def test_cli_refusal_exits_with_the_reason_and_creates_nothing(self):
        suite = self.suite(settings_for(DENIED))
        output = self.root / "cli-run"
        result = subprocess.run(
            [sys.executable, str(SCRIPT), "--suite", str(suite), "--case", "1", "--agent", "claude",
             "--variant", "without-skill", "--output", str(output)],
            env=self.environ(CLAUDE_CONFIG_DIR=str(self.root / "elsewhere")),
            capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 2)
        self.assertIn("Claude launch refused", result.stderr)
        self.assertFalse(output.exists())
        self.assertEqual(list(self.tmp.iterdir()), [])

    def test_create_skill_suites_cover_the_default_directories(self):
        for name in ("github-issue-create", "azure-devops-work-item-create"):
            with self.subTest(name):
                settings = ROOT / f"skills/local/{name}/evals/claude-settings.json"
                check, _ = PREPARE.claude_config_check({"HOME": str(self.home)}, settings.parent, settings.name)
                self.assertEqual(check["status"], "covered")


if __name__ == "__main__":
    unittest.main()
