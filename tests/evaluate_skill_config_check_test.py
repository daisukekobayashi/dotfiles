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
UNSET = object()


def settings_for(roots, tools=("Read", "Grep", "Glob"), sandbox=None):
    data = {"permissions": {"deny": [f"{tool}({root}/**)" for root in roots for tool in tools]}}
    data["sandbox"] = {"enabled": True, "failIfUnavailable": True, "allowUnsandboxedCommands": False,
                       "filesystem": {"denyRead": list(roots)}, **(sandbox or {})}
    return data


def added_roots(record):
    """The directories whose reads the launch settings gained a deny for."""
    return set(record["added"]["sandbox.filesystem.denyRead"])


class ClaudeLaunchSettingsTests(unittest.TestCase):
    """Preparing a Claude run for a suite that declares settings writes launch
    settings that add read denies for every resolved configuration directory,
    and refuses, before any workspace exists, what it cannot construct safely."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="config-check-")
        # Resolved, so only the link cases below put a link on any path.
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

    def environ(self, home=None, **extra):
        env = {"HOME": str(self.home) if home is None else home, "TMPDIR": str(self.tmp),
               "PATH": os.environ["PATH"], **extra}
        return {key: value for key, value in env.items() if value is not UNSET}

    def prepare(self, suite, agent="claude", home=None, **env):
        self.runs += 1
        output = self.root / f"run-{self.runs}"
        with mock.patch.dict(os.environ, self.environ(home, **env), clear=True), \
                mock.patch.object(PREPARE.tempfile, "tempdir", str(self.tmp)):
            return PREPARE.prepare(suite, 1, agent, "without-skill", output), output

    def refused(self, suite, *expected, home=None, **env):
        output = self.root / f"run-{self.runs + 1}"
        with self.assertRaises(ValueError) as caught:
            self.prepare(suite, home=home, **env)
        message = str(caught.exception)
        self.assertIn("Claude launch refused", message)
        for text in expected:
            self.assertIn(text, message)
        self.assertFalse(output.exists())
        self.assertEqual(list(self.tmp.iterdir()), [])
        return message

    def launch_settings(self, result):
        argv = result["launch_argv"]
        return Path(argv[argv.index("--settings") + 1])

    def test_launch_settings_add_denies_for_every_directory_in_a_private_directory(self):
        suite = self.suite(settings_for(DENIED))
        source = suite.parent / "claude-settings.json"
        previous = os.umask(0o022)
        try:
            result, output = self.prepare(suite)
        finally:
            os.umask(previous)
        launch = self.launch_settings(result)
        self.assertEqual(result["launch_argv"],
                         ["claude", "--disable-slash-commands", "--safe-mode", "--settings", str(launch)])
        self.assertEqual(Path(result["workspace"]).parent, self.tmp)
        # A private directory with an unpredictable name inside the private output.
        self.assertEqual(launch.parent.parent, output)
        self.assertTrue(launch.parent.name.startswith("claude-launch-"))
        self.assertEqual(stat.S_IMODE(output.stat().st_mode), 0o700)
        self.assertEqual(stat.S_IMODE(launch.parent.stat().st_mode), 0o700)
        self.assertEqual(stat.S_IMODE(launch.stat().st_mode), 0o400)

        record = json.loads((output / "run.json").read_text())["claude_config_check"]
        self.assertEqual((record["status"], record["reason"], record["settings"], record["settings_source"]),
                         ("added", None, str(launch), str(source)))
        self.assertEqual(record["settings_sha256"], hashlib.sha256(launch.read_bytes()).hexdigest())
        dirs = [str(self.home / rel) for rel in (".claude", ".config/gh", ".azure")]
        self.assertEqual(added_roots(record), {f"/{path}" for path in dirs + [self.home / ".claude.json"]})
        launched = json.loads(launch.read_text())
        suite_settings = json.loads(source.read_text())
        # The suite's own entries stay, and the added ones follow them.
        deny = launched["permissions"]["deny"]
        self.assertEqual(deny[:len(suite_settings["permissions"]["deny"])], suite_settings["permissions"]["deny"])
        for path in dirs:
            for tool in ("Read", "Grep", "Glob"):
                self.assertIn(f"{tool}(/{path}/**)", deny)
                self.assertIn(f"{tool}(/{path})", deny)
            self.assertIn(f"/{path}", launched["sandbox"]["filesystem"]["denyRead"])
        self.assertEqual(record["added"]["permissions.deny"], deny[len(suite_settings["permissions"]["deny"]):])
        # A later edit of the suite's settings does not change what the run launches.
        before = launch.read_bytes()
        source.write_text(json.dumps(settings_for([])))
        self.assertEqual(launch.read_bytes(), before)

    def test_relocated_directories_get_denies_without_any_suite_entry(self):
        # The suite's own denies no longer decide coverage; the added entries do.
        suite = self.suite(settings_for([]))
        work = self.home / ".claude-envs/work"
        result, _ = self.prepare(suite, CLAUDE_CONFIG_DIR=str(work), GH_CONFIG_DIR=str(self.root / "gh"),
                                 XDG_CONFIG_HOME=str(self.root / "xdg"), AZURE_CONFIG_DIR=str(self.root / "az"))
        record = result["claude_config_check"]
        self.assertEqual([(d["name"], d["source"]) for d in record["directories"]],
                         [("claude", "CLAUDE_CONFIG_DIR"), ("gh", "GH_CONFIG_DIR"), ("az", "AZURE_CONFIG_DIR")])
        self.assertEqual(added_roots(record), {f"/{work}", f"/{work}/.claude.json",
                                              f"/{self.root / 'gh'}", f"/{self.root / 'az'}"})

    def test_claude_json_denies_include_the_file_and_its_link_target_without_reading(self):
        suite = self.suite(settings_for([]))
        target = self.root / "private"
        target.touch(mode=0)
        for profile in (None, self.home / "work"):
            if profile:
                profile.mkdir()
            config = (profile or self.home) / ".claude.json"
            config.symlink_to(target)
            result, _ = self.prepare(suite, CLAUDE_CONFIG_DIR=str(profile) if profile else UNSET)
            record = result["claude_config_check"]
            for path in (config, target):
                self.assertIn(f"/{path}", added_roots(record))
                for tool in ("Read", "Grep", "Glob"):
                    self.assertIn(f"{tool}(/{path})", record["added"]["permissions.deny"])

    def test_claude_json_must_resolve_and_cannot_be_the_suite_settings(self):
        suite = self.suite(settings_for([]))
        config = self.home / ".claude.json"
        config.symlink_to(self.home / "missing")
        self.refused(suite, ".claude.json")
        config.unlink()
        config.hardlink_to(suite.parent / "claude-settings.json")
        self.refused(suite, "claude_settings")

    def test_provider_overrides_stop_before_preparation_and_at_launch_without_values(self):
        suite = self.suite(settings_for([]))
        keys = ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL",
                "ANTHROPIC_VERTEX_BASE_URL", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_OAUTH_TOKEN",
                "CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR")
        for key in keys:
            with self.subTest(key=key):
                self.refused(suite, key, **{key: "dummy-value"})
        run, _ = self.prepare(suite)
        for key in keys:
            with self.subTest(key=key):
                with mock.patch.dict(os.environ, self.environ(**{key: "dummy-value"}), clear=True), \
                        self.assertRaisesRegex(ValueError, key) as error:
                    PREPARE.claude_launch_environment(run)
                self.assertNotIn("dummy-value", str(error.exception))

    def test_only_macos_inherits_user_and_run_json_omits_it(self):
        run, output = self.prepare(self.suite(settings_for([])), USER="synthetic-account")
        self.assertNotIn("synthetic-account", (output / "run.json").read_text())
        with mock.patch.dict(os.environ, self.environ(USER="synthetic-account"), clear=True):
            for platform in ("darwin", "linux", "win32"):
                with self.subTest(platform=platform), mock.patch.object(sys, "platform", platform):
                    env = PREPARE.claude_launch_environment(run)
                    self.assertEqual(env.get("USER"), "synthetic-account" if platform == "darwin" else None)

    def test_unrelated_overrides_are_dropped_without_refusing_launch(self):
        extras = {"CLAUDE_CODE_MAX_CONTEXT_TOKENS": "1000", "CLAUDE_MCP_CONFIG": "ignored",
                  "ANTHROPIC_MODEL": "unused", "GH_SNAPSHOT_LOG": "unused", "CLAUDE_CODE_TMPDIR": "unused"}
        run, _ = self.prepare(self.suite(settings_for([])), **extras)
        with mock.patch.dict(os.environ, self.environ(**extras), clear=True):
            self.assertTrue(set(extras).isdisjoint(PREPARE.claude_launch_environment(run)))

    def test_launch_rejects_a_change_of_configuration_since_preparation(self):
        run, _ = self.prepare(self.suite(settings_for([])))
        with mock.patch.dict(os.environ, self.environ(CLAUDE_CONFIG_DIR="/elsewhere"), clear=True), \
                self.assertRaisesRegex(ValueError, "environment"):
            PREPARE.claude_launch_environment(run)

    def test_both_the_named_and_the_resolved_directory_are_denied(self):
        outside = self.root / "outside-gh"
        outside.mkdir()
        (self.home / ".config").mkdir()
        (self.home / ".config/gh").symlink_to(outside)
        result, _ = self.prepare(self.suite(settings_for(DENIED), name="linked-default"))
        self.assertLessEqual({f"/{self.home / '.config/gh'}", f"/{outside}"},
                             added_roots(result["claude_config_check"]))

    def test_gh_directory_precedence_follows_the_cli(self):
        env = {"GH_CONFIG_DIR": "/a/gh-config", "XDG_CONFIG_HOME": "/b/xdg", "HOME": "/c"}
        gh = lambda: PREPARE.config_directories(env)[1]
        self.assertEqual((gh()["source"], gh()["path"]), ("GH_CONFIG_DIR", "/a/gh-config"))
        env["GH_CONFIG_DIR"] = ""
        self.assertEqual((gh()["source"], gh()["path"]), ("XDG_CONFIG_HOME", "/b/xdg/gh"))
        del env["XDG_CONFIG_HOME"]
        self.assertEqual((gh()["source"], gh()["path"]), ("default", "/c/.config/gh"))

    def test_home_dependent_defaults_follow_each_cli_without_account_lookup(self):
        explicit = {"CLAUDE_CONFIG_DIR": str(self.root / "c"), "GH_CONFIG_DIR": str(self.root / "g")}
        # An empty HOME: Python's expanduser in the Azure CLI gives /.azure.
        az = PREPARE.config_directories({"HOME": "", **explicit})[2]
        self.assertEqual((az["path"], az["problem"]), ("/.azure", None))
        # gh and Claude have no usable default with an empty or unset HOME.
        for env in ({"HOME": ""}, {}):
            with self.subTest(env=env):
                dirs = {d["name"]: d for d in PREPARE.config_directories(env)}
                for name in ("claude", "gh"):
                    self.assertIsNone(dirs[name]["path"])
                    self.assertIn("HOME", dirs[name]["problem"])
        # An unset HOME leaves the Azure CLI to an account lookup, which is not modelled.
        az = PREPARE.config_directories(explicit)[2]
        self.assertIsNone(az["path"])
        self.assertIn("HOME is not set", az["problem"])
        # An empty CLAUDE_CONFIG_DIR is not a directory either.
        claude = PREPARE.config_directories({"HOME": "/h", "CLAUDE_CONFIG_DIR": ""})[0]
        self.assertIsNone(claude["path"])

    def test_empty_home_refuses_a_declared_suite_and_records_an_undeclared_one(self):
        suite = self.suite(settings_for(DENIED))
        self.refused(suite, "claude", "HOME is empty", home="")
        result, _ = self.prepare(self.suite(None, name="undeclared"), home="")
        record = result["claude_config_check"]
        self.assertEqual(record["status"], "uncovered")
        self.assertEqual({d["name"]: d["path"] for d in record["directories"]}["az"], "/.azure")

    def test_no_account_entry_still_records_an_undeclared_suite(self):
        # A container user without a passwd entry: no account lookup may stop preparation.
        def missing(*_):
            raise KeyError("no passwd entry")
        with mock.patch("pwd.getpwuid", side_effect=missing), \
                mock.patch.object(Path, "home", side_effect=RuntimeError("no home")):
            self.refused(self.suite(settings_for(DENIED), name="declared"), "az", "HOME is not set",
                         home=UNSET, CLAUDE_CONFIG_DIR=str(self.root / "c"), GH_CONFIG_DIR=str(self.root / "g"))
            result, _ = self.prepare(self.suite(None), home=UNSET,
                                     CLAUDE_CONFIG_DIR=str(self.root / "c"),
                                     GH_CONFIG_DIR=str(self.root / "g"))
        record = result["claude_config_check"]
        self.assertEqual(record["status"], "uncovered")
        az = record["directories"][2]
        self.assertIsNone(az["path"])
        self.assertIn("HOME is not set", az["problem"])

    def test_relative_or_pattern_values_refuse_a_declared_suite(self):
        suite = self.suite(settings_for(DENIED))
        self.refused(suite, "gh", "not an absolute path", GH_CONFIG_DIR="profiles/gh")
        # A deny rule would read * as a pattern, so such a path cannot be denied exactly.
        self.refused(suite, "az", "treat specially", AZURE_CONFIG_DIR=str(self.root / "a*z"))
        (self.root / "b*z").mkdir()
        (self.home / "linked-az").symlink_to(self.root / "b*z")
        self.refused(suite, "az", "resolves to", AZURE_CONFIG_DIR=str(self.home / "linked-az"))

    def test_undeclared_suites_record_unresolved_directories_and_continue(self):
        result, _ = self.prepare(self.suite(None), GH_CONFIG_DIR="profiles/gh")
        record = result["claude_config_check"]
        self.assertEqual((record["status"], record["settings"], record["settings_sha256"], record["added"]),
                         ("uncovered", None, None, None))
        self.assertIn("no claude_settings", record["reason"])
        gh = record["directories"][1]
        self.assertEqual((gh["source"], gh["value"], gh["path"]), ("GH_CONFIG_DIR", "profiles/gh", None))
        self.assertIn("not an absolute path", gh["problem"])
        self.assertEqual(result["launch_argv"], ["claude", "--disable-slash-commands", "--safe-mode"])

    def test_declared_settings_must_stay_inside_the_suite_and_are_checked_before_reading(self):
        # Each target is unreadable: reading it would raise PermissionError, not refuse.
        secret = self.root / "secret.json"
        secret.write_text("{}")
        secret.chmod(0)
        dots = "must not contain a .. component"
        for case, declared, reason in [
                ("absolute", str(secret), "must be a path relative"),
                ("parent", "../../../secret.json", dots),
                ("dot-dot inside", "files/../claude-settings.json", dots)]:
            with self.subTest(case):
                suite = self.suite(None, name=f"outside-{case.replace(' ', '-')}", declared=declared)
                self.refused(suite, "claude_settings", reason)
        linked = self.suite(None, name="outside-link", declared="linked.json")
        (linked.parent / "linked.json").symlink_to(secret)
        self.refused(linked, "claude_settings")
        # Inside the suite but inside a configuration directory.
        inside = self.suite(settings_for(DENIED), name="inside-config")
        (inside.parent / "claude-settings.json").chmod(0)
        self.refused(inside, "claude_settings", CLAUDE_CONFIG_DIR=str(inside.parent))

    def test_a_dot_dot_declaration_through_a_link_is_refused(self):
        # link/../x would name a different file than the one the OS opens.
        suite = self.suite(settings_for(DENIED), name="via-link")
        target = self.root / "other/deep"
        target.mkdir(parents=True)
        (self.root / "other/claude-settings.json").write_text(json.dumps(settings_for([])))
        (suite.parent / "link").symlink_to(target)
        data = json.loads(suite.read_text())
        data["execution"]["agents"]["claude"]["claude_settings"] = "link/../claude-settings.json"
        suite.write_text(json.dumps(data))
        self.refused(suite, "must not contain a .. component")

    def test_constructs_that_could_reopen_or_move_paths_are_refused(self):
        for case, change, text in [
            ("allowRead", {"sandbox": {"filesystem": {"denyRead": DENIED, "allowRead": ["~/projects"]}}},
             "allowRead"),
            ("allowWrite", {"sandbox": {"filesystem": {"denyRead": DENIED, "allowWrite": ["//tmp/x"]}}},
             "allowWrite"),
            ("env", {"env": {"GH_CONFIG_DIR": "/elsewhere"}}, "env is not supported"),
            ("excluded commands", {"sandbox": {"excludedCommands": ["gh"]}}, "sandbox.excludedCommands"),
            ("additional directories", {"permissions": {"additionalDirectories": ["~/x"]}},
             "permissions.additionalDirectories"),
            ("sandbox flag 1", {"sandbox": {"enabled": 1}}, "the sandbox must be enabled"),
            ("fail flag 1", {"sandbox": {"failIfUnavailable": 1}}, "the sandbox must be enabled"),
            ("unsandboxed flag 0", {"sandbox": {"allowUnsandboxedCommands": 0}}, "the sandbox must be enabled"),
            ("auto allow 1", {"sandbox": {"autoAllowBashIfSandboxed": 1}},
             "sandbox.autoAllowBashIfSandboxed must be true or false"),
            ("network list", {"sandbox": {"network": []}}, "sandbox.network accepts only"),
            ("network key", {"sandbox": {"network": {"allowUnixSockets": ["~/x"]}}}, "sandbox.network accepts only"),
            ("domains not a list", {"sandbox": {"network": {"allowedDomains": 1}}}, "sandbox.network accepts only"),
            ("domain not a string", {"sandbox": {"network": {"deniedDomains": ["*", 1]}}},
             "sandbox.network accepts only"),
            ("mode not a string", {"permissions": {"defaultMode": 1}}, "permissions.defaultMode must be a string"),
            ("allow rule not a string", {"permissions": {"allow": [1]}}, "permissions.allow 1 must be a string"),
            ("deny rule not a string", {"permissions": {"deny": [None]}}, "permissions.deny None must be a string"),
            ("ask rule not a string", {"permissions": {"ask": [["Read"]]}}, "must be a string"),
            ("rules not a list", {"permissions": {"deny": None}}, "permissions.deny must be a list"),
            ("sandbox off", {"sandbox": {"enabled": False}}, "sandbox"),
            ("sandbox may fall back", {"sandbox": {"failIfUnavailable": False}}, "sandbox"),
            ("unsandboxed commands", {"sandbox": {"allowUnsandboxedCommands": True}}, "sandbox"),
            ("relative sandbox path", {"sandbox": {"filesystem": {"denyRead": ["build"]}}},
             "relative to the settings file"),
            ("settings-relative rule", {"permissions": {"deny": ["Edit(/notes/**)"]}},
             "relative to the settings file"),
        ]:
            with self.subTest(case):
                settings = settings_for(DENIED)
                for key, value in change.items():
                    settings[key] = {**settings.get(key, {}), **value}
                self.refused(self.suite(settings, name=case.replace(" ", "-")), text)

    def test_a_directory_that_does_not_resolve_strictly_is_undetermined(self):
        plain = self.root / "file"
        plain.write_text("")
        loop, dangling = self.root / "loop", self.root / "dangling"
        loop.symlink_to("loop")
        dangling.symlink_to("missing/../profile")
        closed = self.root / "closed"
        (closed / "inner").mkdir(parents=True)
        closed.chmod(0)
        (self.root / "file-link").symlink_to(plain)
        # A trailing slash on a file is refused by some realpath versions only.
        cases = [("loop", loop), ("below a loop", loop / "az"), ("not a directory", plain / "az"),
                 ("dangling link", dangling), ("a file", plain), ("a file with a slash", f"{plain}/"),
                 ("a link to a file", self.root / "file-link")]
        if os.geteuid() != 0:
            cases.append(("no search permission", closed / "inner"))
        for index, (case, value) in enumerate(cases):
            with self.subTest(case):
                az = PREPARE.config_directories({"HOME": str(self.home), "AZURE_CONFIG_DIR": str(value)})[2]
                self.assertEqual((az["path"], az["realpath"]), (None, None))
                self.assertIn("cannot be resolved", az["problem"])
                self.refused(self.suite(settings_for(DENIED), name=f"strict-{index}"),
                             "az", "cannot be resolved", AZURE_CONFIG_DIR=str(value))
        # Only a missing tail is tolerated, resolved from the part that exists.
        (self.root / "target").mkdir()
        (self.root / "link").symlink_to(self.root / "target")
        az = PREPARE.config_directories({"HOME": "/h", "AZURE_CONFIG_DIR": str(self.root / "link/new/az")})[2]
        self.assertEqual((az["realpath"], az["problem"]), (str(self.root / "target/new/az"), None))

    def test_a_path_with_a_dot_dot_component_is_undetermined(self):
        # The system and a CLI that normalizes the text can open different directories.
        (self.root / "elsewhere/inner").mkdir(parents=True)
        (self.root / "elsewhere/profile").mkdir()
        (self.home / "link").symlink_to(self.root / "elsewhere/inner")
        for index, (variable, value) in enumerate([
                ("CLAUDE_CONFIG_DIR", f"{self.home}/link/../profile"),
                ("GH_CONFIG_DIR", f"{self.root}/elsewhere/inner/.."),
                ("XDG_CONFIG_HOME", f"{self.root}/elsewhere/../new"),
                ("AZURE_CONFIG_DIR", f"{self.root}/missing/../az"),
                ("HOME", f"{self.home}/../home")]):
            with self.subTest(variable):
                env = {"HOME": str(self.home), variable: value}
                found = [d for d in PREPARE.config_directories(env) if d["problem"]]
                self.assertEqual(len(found), 3 if variable == "HOME" else 1)
                for entry in found:
                    self.assertEqual((entry["path"], entry["realpath"]), (None, None))
                    self.assertIn("without ..", entry["problem"])
                home = {"home": value} if variable == "HOME" else {variable: value}
                self.refused(self.suite(settings_for(DENIED), name=f"dots-{index}"), "without ..", **home)
        # Two dots inside a name are not a component.
        az = PREPARE.config_directories({"HOME": "/h", "AZURE_CONFIG_DIR": f"{self.root}/a..b"})[2]
        self.assertIsNone(az["problem"])

    def test_a_file_in_a_configuration_directory_is_found_by_identity(self):
        # Stands in for a case-insensitive volume, where two spellings of one directory
        # compare unequal: the string comparison misses every configuration directory.
        suite = self.suite(settings_for(DENIED))
        (suite.parent / "claude-settings.json").chmod(0)
        evals, under = os.path.realpath(suite.parent), PREPARE.under
        with mock.patch.object(PREPARE, "under", lambda path, root: root == evals and under(path, root)):
            for config in (suite.parents[1], suite.parents[2]):
                with self.subTest(config=config.name):
                    self.refused(suite, "lies inside the claude configuration directory",
                                 CLAUDE_CONFIG_DIR=str(config))

    def prepare_at(self, suite, output, agent="claude"):
        with mock.patch.dict(os.environ, self.environ(), clear=True), \
                mock.patch.object(PREPARE.tempfile, "tempdir", str(self.tmp)):
            return PREPARE.prepare(suite, 1, agent, "without-skill", Path(output))

    def directory(self, name, mode):
        path = self.root / name
        path.mkdir()
        path.chmod(mode)
        return path

    def test_created_output_parents_are_not_writable_by_others(self):
        declared, undeclared = self.suite(settings_for(DENIED)), self.suite(None, name="undeclared")
        for umask in (0, 0o002):
            for name, suite, agent in (
                    ("declared", declared, "claude"), ("undeclared", undeclared, "claude"),
                    ("codex", declared, "codex")):
                with self.subTest(umask=oct(umask), run=name):
                    existing = self.directory(f"existing-{umask:o}-{name}", 0o775)
                    previous = os.umask(umask)
                    try:
                        self.prepare_at(suite, existing / "new/parent/run", agent=agent)
                    finally:
                        os.umask(previous)
                    for created in (existing / "new", existing / "new/parent"):
                        self.assertEqual(stat.S_IMODE(created.stat().st_mode), 0o755, created)
                    self.assertEqual(stat.S_IMODE(existing.stat().st_mode), 0o775)

    def test_output_is_resolved_before_creation_for_every_launch(self):
        declared = self.suite(settings_for(DENIED))
        undeclared = self.suite(None, name="undeclared")
        file = self.root / "file"
        file.touch()
        alias = self.root / "alias"
        real = self.directory("real", 0o755)
        alias.symlink_to(real)
        for name, suite, agent in (("declared", declared, "claude"),
                                   ("undeclared", undeclared, "claude"),
                                   ("codex", declared, "codex")):
            with self.subTest(run=name):
                before = set(self.tmp.iterdir())
                with self.assertRaises(NotADirectoryError):
                    self.prepare_at(suite, file / ".." / name / "output", agent)
                self.assertFalse((self.root / name).exists())
                self.assertEqual(set(self.tmp.iterdir()), before)
                result = self.prepare_at(suite, alias / name, agent)
                self.assertEqual(result["output"], str(real / name))
                self.assertEqual(json.loads((real / name / "run.json").read_text()), result)

    def test_a_relative_output_is_prepared_from_the_working_directory(self):
        previous = os.getcwd()
        self.addCleanup(os.chdir, previous)
        os.chdir(self.directory("work", 0o755))
        self.prepare_at(self.suite(settings_for(DENIED)), "run")
        self.assertTrue((self.root / "work/run/run.json").is_file())

    def test_output_follows_relative_links_before_dot_dot_and_rejects_cycles(self):
        suite = self.suite(None)
        (self.root / "target").mkdir()
        alias = self.root / "alias"
        alias.symlink_to("target/missing")
        result = self.prepare_at(suite, alias / "../run")
        self.assertEqual(result["output"], str(self.root / "target/run"))
        self.assertFalse((self.root / "target/missing").exists())
        loop = self.root / "loop"
        loop.symlink_to("loop")
        with self.assertRaisesRegex(ValueError, "Too many symbolic links"):
            self.prepare_at(suite, loop / "../another")
        self.assertFalse((self.root / "another").exists())

    def test_rules_of_tools_that_take_no_path_are_accepted(self):
        settings = settings_for(DENIED)
        settings["permissions"]["deny"].append("Bash(/usr/bin/false)")
        result, _ = self.prepare(self.suite(settings))
        self.assertEqual(result["claude_config_check"]["status"], "added")
        self.assertIn("Bash(/usr/bin/false)",
                      json.loads(self.launch_settings(result).read_text())["permissions"]["deny"])

    @unittest.skipIf(os.geteuid() == 0, "root reads unreadable files")
    def test_nothing_inside_the_configuration_directories_is_read(self):
        for rel in (".claude", ".config/gh", ".azure"):
            directory = self.home / rel
            directory.mkdir(parents=True)
            (directory / "credentials").write_text("sentinel\n")
            directory.chmod(0)
        result, _ = self.prepare(self.suite(settings_for(DENIED)))
        self.assertEqual(result["claude_config_check"]["status"], "added")

    def test_codex_preparation_is_unchanged(self):
        result, _ = self.prepare(self.suite(settings_for([])), agent="codex")
        self.assertNotIn("claude_config_check", result)

    def test_cli_refusal_exits_with_the_reason_and_creates_nothing(self):
        suite = self.suite(settings_for(DENIED))
        output = self.root / "cli-run"
        result = subprocess.run(
            [sys.executable, str(SCRIPT), "--suite", str(suite), "--case", "1", "--agent", "claude",
             "--variant", "without-skill", "--output", str(output)],
            env=self.environ(CLAUDE_CONFIG_DIR="relative/profile"),
            capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 2)
        self.assertIn("Claude launch refused", result.stderr)
        self.assertFalse(output.exists())
        self.assertEqual(list(self.tmp.iterdir()), [])

    def test_every_declared_suite_settings_file_is_accepted(self):
        for settings in sorted(ROOT.glob("skills/local/*/evals/claude-settings.json")):
            with self.subTest(settings.parent.parent.name):
                record, data = PREPARE.claude_launch_settings(
                    {"HOME": str(self.home)}, settings.parent, settings.name)
                self.assertEqual(record["status"], "added")
                self.assertIn(f"/{self.home}/.claude.json", added_roots(record))
                self.assertEqual(record["settings_sha256"], hashlib.sha256(data).hexdigest())


if __name__ == "__main__":
    unittest.main()
