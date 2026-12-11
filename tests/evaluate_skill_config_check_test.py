import importlib.util
import json
import os
from pathlib import Path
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
        self.root = Path(self.temp.name)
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

    def suite(self, settings, name="target"):
        skill = self.root / "skills" / name
        (skill / "evals/files/base").mkdir(parents=True)
        (skill / "SKILL.md").write_text("---\nname: target\n---\n# Target\n")
        (skill / "evals/files/base/README.md").write_text("fixture\n")
        suite = {"skill_name": name, "evals": [{"id": 1, "prompt": "Do it.", "fixture": "files/base"}]}
        if settings is not None:
            (skill / "evals/claude-settings.json").write_text(json.dumps(settings))
            suite["execution"] = {"agents": {"claude": {"claude_settings": "claude-settings.json"}}}
        path = skill / "evals/evals.json"
        path.write_text(json.dumps(suite))
        return path

    def environ(self, **extra):
        return {"HOME": str(self.home), "TMPDIR": str(self.tmp), "PATH": os.environ["PATH"], **extra}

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
        settings = str(suite.parent / "claude-settings.json")
        self.assertEqual(Path(result["workspace"]).parent, self.tmp)
        self.assertEqual(result["launch_argv"],
                         ["claude", "--disable-slash-commands", "--safe-mode", "--settings", settings])
        check = json.loads((output / "run.json").read_text())["claude_config_check"]
        self.assertEqual((check["status"], check["reason"], check["settings"]), ("covered", None, settings))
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
        self.assertEqual(PREPARE.config_directories(env)[1], ("gh", "GH_CONFIG_DIR", "/a/gh-config"))
        del env["GH_CONFIG_DIR"]
        self.assertEqual(PREPARE.config_directories(env)[1], ("gh", "XDG_CONFIG_HOME", "/b/xdg/gh"))

    def test_every_read_layer_must_deny_each_directory(self):
        for case, settings, layer in [
            ("no Grep rule", settings_for(DENIED, tools=("Read", "Glob")), "Grep"),
            ("no sandbox root", settings_for(DENIED, sandbox=False), "sandbox denyRead"),
            ("sandbox off", settings_for(DENIED, enabled=False), "sandbox denyRead"),
            # In Claude settings a single leading / is relative to the settings file.
            ("settings-relative form",
             settings_for([f"{self.home}/{rel}" for rel in (".claude", ".config/gh", ".azure")]), "Read"),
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

    def test_suite_without_claude_settings_is_prepared_as_uncovered(self):
        result, _ = self.prepare(self.suite(None))
        self.assertEqual(result["launch_argv"], ["claude", "--disable-slash-commands", "--safe-mode"])
        check = result["claude_config_check"]
        self.assertEqual((check["status"], check["settings"]),
                         ("uncovered", None))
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
                check = PREPARE.claude_config_check(settings, {"HOME": str(self.home)})
                self.assertEqual(check["status"], "covered")


if __name__ == "__main__":
    unittest.main()
