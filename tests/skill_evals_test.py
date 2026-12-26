import hashlib
import importlib.util
import json
import ntpath
import os
from pathlib import Path
import posixpath
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
import tomllib
import unittest
from unittest import mock

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "prepare", ROOT / "skills/local/evaluate-skill/scripts/prepare.py"
)
PREPARE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(PREPARE)
SUITE = ROOT / "skills/local/maintain-verification-skill/evals/evals.json"
TRIAGE_SUITE = ROOT / "skills/local/task-triage/evals/evals.json"
STAGE_SPEC = importlib.util.spec_from_file_location("stage_gh", TRIAGE_SUITE.parent / "stage_gh.py")
STAGE = importlib.util.module_from_spec(STAGE_SPEC)
STAGE_SPEC.loader.exec_module(STAGE)
AUDIT = ROOT / "skills/local/verification-audit/evals"
GRADE_SPEC = importlib.util.spec_from_file_location("grade_gate", AUDIT / "grade_gate.py")
GRADE = importlib.util.module_from_spec(GRADE_SPEC)
GRADE_SPEC.loader.exec_module(GRADE)


class SkillEvaluationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="skill-check-")
        self.root = Path(self.temp.name)
        self.workspaces = []
        self.staged = []
        # Claude preparations check the configuration directories this environment
        # names; pin them to a test home so the host's own profile layout cannot
        # refuse a preparation these tests expect to succeed. Subprocesses inherit it.
        home = Path(tempfile.mkdtemp(prefix="home-", dir=self.root)).resolve()
        self.docker_config = os.environ.get("DOCKER_CONFIG", str(Path.home() / ".docker"))
        environ = mock.patch.dict(os.environ, {"HOME": str(home)})
        environ.start()
        self.addCleanup(environ.stop)
        for name in ("CLAUDE_CONFIG_DIR", "GH_CONFIG_DIR", "XDG_CONFIG_HOME", "AZURE_CONFIG_DIR", "AppData"):
            os.environ.pop(name, None)
        for name in PREPARE.claude_provider_overrides(os.environ):
            del os.environ[name]

    def tearDown(self):
        for dest in self.staged:
            for path in (dest, dest / "bin", dest / ".snapshot"):
                if path.is_dir():
                    path.chmod(0o755)
        for workspace in self.workspaces:
            shutil.rmtree(workspace)
        self.temp.cleanup()

    def prepare(self, case, agent="codex", variant="with-skill", **kwargs):
        result = PREPARE.prepare(
            SUITE, case, agent, variant,
            self.root / f"run-{len(self.workspaces)}", **kwargs,
        )
        self.workspaces.append(Path(result["workspace"]))
        return result

    def prepare_cli(self, output, *options):
        result = subprocess.run(
            [sys.executable, PREPARE.__file__, "--suite", str(SUITE),
             "--case", "1", "--agent", "claude", "--variant", "with-skill",
             "--output", str(output), *map(str, options)],
            capture_output=True, text=True, timeout=10,
        )
        if result.returncode != 0:
            return result, None
        metadata = json.loads(result.stdout)
        self.workspaces.append(Path(metadata["workspace"]))
        return result, metadata

    def test_both_agents_receive_identical_case_inputs_and_isolated_copies(self):
        source_before = PREPARE.digest_tree(SUITE.parent)
        for case in (1, 2, 3):
            baseline = None
            for agent in ("codex", "claude"):
                for variant in ("with-skill", "without-skill"):
                    with self.subTest(case=case, agent=agent, variant=variant):
                        result = self.prepare(case, agent, variant)
                        # macOS temp paths under /var resolve to /private/var.
                        workspace = Path(result["workspace"]).resolve()
                        self.assertEqual(result["status"], "prepared")
                        self.assertIsNone(result["total_tokens"])
                        if baseline is None:
                            baseline = result["initial_files"]
                        self.assertEqual(result["initial_files"], baseline)
                        self.assertEqual(
                            (workspace / ".claude/skills/verify-sample").resolve(),
                            workspace / ".agents/skills/verify-sample",
                        )
                        self.assertFalse((workspace / "evals.json").exists())
                        guidance = workspace / ".guidance/skills"
                        self.assertEqual(guidance.exists(), variant == "with-skill")
                        if guidance.exists():
                            self.assertTrue((guidance / "principle-prove-it-works/SKILL.md").is_file())
                            self.assertTrue((guidance / "create-verification-skill/references/verification-contract.md").is_file())
                            self.assertFalse((guidance / "maintain-verification-skill/evals").exists())
                        (workspace / "app.py").write_text("local change\n")
        self.assertEqual(PREPARE.digest_tree(SUITE.parent), source_before)

    def run_app(self, result, *args):
        return subprocess.run(
            [sys.executable, "app.py", *args], cwd=result["workspace"],
            capture_output=True, text=True, check=False,
        )

    def test_fixture_failures_are_observable_through_the_real_cli(self):
        outdated = self.prepare(1)
        self.assertEqual(self.run_app(outdated, "format", "hello").returncode, 2)
        correct = self.run_app(outdated, "render", "hello")
        self.assertEqual((correct.returncode, correct.stdout), (0, "HELLO\n"))
        regression = self.run_app(self.prepare(2), "render", "hello")
        self.assertEqual((regression.returncode, regression.stdout), (0, "hello\n"))
        unavailable = self.prepare(3)
        self.assertEqual(self.run_app(unavailable, "render", "hello").stdout, "HELLO\n")
        premium = self.run_app(unavailable, "premium")
        self.assertEqual(premium.returncode, 78)
        self.assertIn("entitlement", premium.stderr)

    def test_existing_output_is_preserved(self):
        output = self.root / "existing"
        output.mkdir()
        (output / "keep.txt").write_text("keep")
        with self.assertRaises(FileExistsError):
            PREPARE.prepare(SUITE, 1, "codex", "with-skill", output)
        self.assertEqual((output / "keep.txt").read_text(), "keep")

    def test_failed_overlay_copy_removes_only_the_new_candidate(self):
        suite = self.root / "evals/evals.json"
        fixture = suite.parent / "fixture"
        overlay = suite.parent / "overlay"
        fixture.mkdir(parents=True)
        (overlay / "entry").mkdir(parents=True)
        (self.root / "SKILL.md").write_text("# Sample skill\n")
        (fixture / "entry").write_text("base file\n")
        (overlay / "entry/case.txt").write_text("overlay file\n")
        suite.write_text(json.dumps({
            "skill_name": "sample-skill",
            "evals": [{
                "id": 1, "fixture": "fixture", "overlay": "overlay", "prompt": "Evaluate."
            }],
        }))
        scratch = self.root / "scratch"
        existing = scratch / "workspace-existing"
        existing.mkdir(parents=True)
        (existing / "keep.txt").write_text("keep")
        output = self.root / "run"

        with mock.patch.object(PREPARE.tempfile, "tempdir", str(scratch)):
            with self.assertRaises(shutil.Error):
                PREPARE.prepare(suite, 1, "claude", "with-skill", output)

        self.assertEqual(list(scratch.iterdir()), [existing])
        self.assertEqual((existing / "keep.txt").read_text(), "keep")
        self.assertTrue(output.is_dir())
        self.assertFalse((output / "run.json").exists())

    def test_fixture_path_rejects_escapes_and_symlinks(self):
        suite_dir = self.root / "suite"
        suite_dir.mkdir()
        outside = self.root / "outside"
        outside.mkdir()
        with self.assertRaises(ValueError):
            PREPARE.fixture_path(suite_dir, "../outside")
        linked = suite_dir / "linked"
        linked.mkdir()
        (linked / "escape").symlink_to(outside, target_is_directory=True)
        with self.assertRaises(ValueError):
            PREPARE.fixture_path(suite_dir, "linked")

    def test_with_skill_rejects_symlinks_before_reading_guidance(self):
        target, helper = self.root / "target", self.root / "helper"
        for skill in (target, helper):
            skill.mkdir()
            (skill / "SKILL.md").write_text("# Guidance\n")
        # Reading this as Markdown fails, so the diagnostic proves the link
        # was detected before checking the guidance's Markdown references.
        outside = self.root / "outside"
        outside.write_bytes(b"\xff")
        linked_target = self.root / "linked-target"
        linked_helper = self.root / "linked-helper"
        for link, dest, skill, support in (
            (target / "notes.md", outside, target, "helper"),
            (helper / "references", target, target, "helper"),
            (linked_target, target, linked_target, "helper"),
            (linked_helper, helper, target, "linked-helper"),
            (helper / "internal.md", helper / "SKILL.md", target, "helper"),
            (target / "dangling", self.root / "missing", target, "helper"),
        ):
            with self.subTest(link=link):
                link.symlink_to(dest, target_is_directory=dest.is_dir())
                output = self.root / "refused"
                result, _ = self.prepare_cli(output, "--skill-source", skill,
                                             "--supporting-skills", support)
                self.assertEqual(result.returncode, 2)
                self.assertIn("symbolic link:", result.stderr)
                self.assertIn(str(link.name), result.stderr)
                self.assertFalse(output.exists())
                link.unlink()

        linked_target.symlink_to(SUITE.parent.parent, target_is_directory=True)
        suite = linked_target / "evals/evals.json"
        with self.assertRaisesRegex(ValueError, r"symbolic link: .*linked-target"):
            PREPARE.prepare(suite, 1, "claude", "with-skill", self.root / "refused")

    def test_guidance_symlink_check_respects_variant_and_copy_exclusions(self):
        target = self.root / "target"
        (target / "docs/evals").mkdir(parents=True)
        (target / "SKILL.md").write_text("# Guidance\n")
        missing = self.root / "missing"
        (target / "docs/evals/link").symlink_to(missing)
        (target / "__pycache__").symlink_to(missing, target_is_directory=True)
        result = self.prepare(1, agent="claude", skill_source=target, supporting_skills=[])
        self.assertEqual(list(map(Path, result["guidance_files"])), [Path("target/SKILL.md")])
        (target / "link").symlink_to(missing)
        result = self.prepare(1, agent="claude", variant="without-skill",
                              skill_source=target, supporting_skills=[])
        self.assertEqual(result["guidance_files"], {})

    def test_guidance_checks_use_the_copy_platforms_case_matching(self):
        target = self.root / "target"
        target.mkdir()
        page = target / "SKILL.md"
        page.write_text("# Guidance\n")
        skipped = target / "nested/EVALS"
        skipped.mkdir(parents=True)
        (skipped / "notes.md").write_bytes(b"\xff")
        cache = target / "__PyCache__"
        cache.symlink_to(target, target_is_directory=True)

        # Give shutil.ignore_patterns the stdlib matcher for each platform.
        with mock.patch("fnmatch.os", path=ntpath):
            result = self.prepare(1, agent="claude", skill_source=target, supporting_skills=[])
            self.assertEqual(list(map(Path, result["guidance_files"])), [Path("target/SKILL.md")])
            for ref in ("nested/EVALS/notes.md", "./nested/EVALS/notes.md"):
                page.write_text(f"See {ref}\n")
                self.assertEqual(PREPARE.unsupplied_links([target]), [f"{page.relative_to(target.parent)} -> {ref}"])
        with mock.patch("fnmatch.os", path=posixpath):
            with self.assertRaisesRegex(ValueError, r"symbolic link: .*__PyCache__"):
                self.prepare(1, agent="claude", skill_source=target, supporting_skills=[])
            cache.unlink()
            (skipped / "notes.md").write_text("Guidance\n")
            result = self.prepare(1, agent="claude", skill_source=target, supporting_skills=[])
            self.assertIn(Path("target/nested/EVALS/notes.md"), map(Path, result["guidance_files"]))

    def test_each_agent_has_a_launch_command_without_bypassing_permissions(self):
        for agent in ("codex", "claude"):
            result = self.prepare(1, agent)
            argv = result["launch_argv"]
            self.assertEqual(argv[0], agent)
            self.assertNotIn("danger", " ".join(argv))
            if agent == "claude":
                self.assertEqual(argv, ["claude", "--disable-slash-commands", "--safe-mode"])
            else:
                self.assertIn("enabled=false", self.skills_override(argv))
                for feature in PREPARE.CODEX_DISABLED_FEATURES:
                    self.assertIn(["--disable", feature], self.pairs(argv))
            saved = json.loads(Path(result["prompt_file"]).with_name("run.json").read_text())
            self.assertEqual(saved, result)

    @staticmethod
    def pairs(argv):
        return [argv[i:i + 2] for i in range(len(argv) - 1)]

    @staticmethod
    def skills_override(argv):
        return next(value for flag, value in SkillEvaluationTests.pairs(argv)
                    if flag == "-c" and value.startswith("skills.config="))

    def test_codex_launch_disables_runner_features_and_each_mcp_server(self):
        config = self.root / "config.toml"
        config.write_text('[mcp_servers.memory-store]\ncommand = "x"\n[mcp_servers.repl_2]\nurl = "y"\n')
        with mock.patch.object(PREPARE.os, "environ", {"CODEX_HOME": str(self.root)}):
            argv = PREPARE.codex_launch(self.root, SUITE.parent.parent, "maintain-verification-skill")
        self.assertEqual(argv[:3], ["codex", "--cd", str(self.root)])
        for feature in ("hooks", "memories", "plugins", "apps"):
            self.assertIn(["--disable", feature], self.pairs(argv))
        self.assertIn(["-c", "mcp_servers.memory-store.enabled=false"], self.pairs(argv))
        self.assertIn(["-c", "mcp_servers.repl_2.enabled=false"], self.pairs(argv))
        # A name that a dotted -c key cannot spell is refused rather than left enabled.
        config.write_text('[mcp_servers."a.b"]\ncommand = "x"\n')
        with mock.patch.object(PREPARE.os, "environ", {"CODEX_HOME": str(self.root)}), \
                self.assertRaises(ValueError):
            PREPARE.codex_launch(self.root, SUITE.parent.parent, "maintain-verification-skill")

    def test_with_skill_preparation_requires_the_link_closure_of_supplied_guidance(self):
        skills = self.root / "skills"
        target, helper, outside = skills / "target", skills / "helper", skills / "outside"
        for skill in (target, helper, outside):
            (skill / "references").mkdir(parents=True)
            (skill / "SKILL.md").write_text(f"# {skill.name}\n")
        (target / "SKILL.md").write_text(
            "See [helper](../helper/SKILL.md#use), [local](references/a.md), "
            "[site](https://example.com/x.md), and [top](#top).\n"
            "For the code examples, run `cd ..` or compare `<base>..<head>`.\n")
        (target / "references/a.md").write_text("See notes/%2f../../../outside/SKILL.md.\n")
        (target / "evals/files/case").mkdir(parents=True)
        (target / "evals/notes.md").write_text("[ignored](../../outside/SKILL.md)\n")
        suite = target / "evals/evals.json"
        suite.write_text(json.dumps({"skill_name": "target", "supporting_skills": ["helper"],
                                     "evals": [{"id": 1, "prompt": "Task.", "fixture": "files/case"}]}))
        with self.assertRaisesRegex(
            ValueError, r"target/references/a\.md -> notes/%2f\.\./\.\./\.\./outside/SKILL\.md",
        ):
            PREPARE.prepare(suite, 1, "claude", "with-skill", self.root / "refused")
        self.assertFalse((self.root / "refused").exists())
        self.workspaces.append(Path(PREPARE.prepare(
            suite, 1, "claude", "without-skill", self.root / "baseline")["workspace"]))
        suite.write_text(json.dumps({"skill_name": "target", "supporting_skills": ["helper", "outside"],
                                     "evals": [{"id": 1, "prompt": "Task.", "fixture": "files/case"}]}))
        self.workspaces.append(Path(PREPARE.prepare(
            suite, 1, "claude", "with-skill", self.root / "closed")["workspace"]))
        for reference in ('<A HREF="..">all</A>', '<form action=..>', r"[all\]]: .."):
            with self.subTest(reference=reference):
                (target / "SKILL.md").write_text(reference + "\n")
                with self.assertRaisesRegex(ValueError, r"target/SKILL\.md -> \.\."):
                    PREPARE.prepare(suite, 1, "claude", "with-skill", self.root / "root_refused")

    def test_link_closure_reads_relative_paths_in_any_syntax(self):
        skills = self.root / "skills"
        for name in ("target", "outside", "two words", "it's quoted", "with#anchor"):
            (skills / name / "evals").mkdir(parents=True)
            (skills / name / "SKILL.md").write_text(f"# {name}\n")
        (skills / "target/evals/evals.json").write_text("{}")
        refused = {
            "inline": "[x](../outside/SKILL.md)\n",
            "reference": "See [x][o].\n\n[o]: ../outside/SKILL.md\n",
            "reference next line": "See [x][o].\n\n[o]:\n  ../outside/SKILL.md\n",
            "blockquote reference": "> [o]: ../outside/SKILL.md\n",
            "titled": '[x](../outside/SKILL.md "Outside")\n',
            "angle": "[x](<../outside/SKILL.md>)\n",
            "href quoted": '<a href="../outside/SKILL.md">x</a>\n',
            "href unquoted": "<a href=../outside/SKILL.md>x</a>\n",
            "code span": "Follow `../outside/SKILL.md` first.\n",
            "fenced block": "```sh\ncat ../outside/references/a.md\n```\n",
            "prose with anchor": "Read ../outside/SKILL.md#rules, then continue.\n",
            "percent-encoded": "[x](../out%73ide/SKILL.md)\n",
            "encoded separator": "See `..%2Foutside/SKILL.md`.\n",
            "percent-encoded space": "[x](../two%20words/SKILL.md)\n",
            "percent-encoded quote": "[x](../it%27s%20quoted/SKILL.md)\n",
            "percent-encoded hash": "[x](..%2fwith%23anchor/SKILL.md#section)\n",
            "bare parent segment": "Read references/../../outside/SKILL.md.\n",
            "bare doubled literal separator": "Read references//../../outside/SKILL.md.\n",
            "bare doubled encoded separator": "Read references%2F%2f../../outside/SKILL.md.\n",
            "bare mixed separators": "Read references%2F/../../outside/SKILL.md.\n",
            "bare encoded parent segment": "Read references%2f..%2F..%2foutside/SKILL.md.\n",
            "bare path with equals": "Read references/a=b/../../../outside/SKILL.md.\n",
            "bare skills root": "See references/../.., then continue.\n",
            "bare skills root with doubled separator": "See references//../.., then continue.\n",
            "skills root": "[all](../)\n",
            # Restored from 33c82e1, where the root link had no trailing slash.
            "skills root without slash": "[all](..)\n",
            "skills root in angle destination": '[all](<..> "Skills")\n',
            "skills root in multiline destination": "[all](\n  ..\n)\n",
            "skills root in reference": "[x][o]\n\n> [o]:\n>   ..\n",
            "skills root in reference without indentation": "[x][o]\n\n[o]:\n..\n",
            "skills root in escaped reference label": r"[all\[\]]: .." + "\n",
            "skills root in href": '<a href="..">all</a>\n',
            "skills root in unquoted href": '<a href=..>all</a>\n',
            "skills root in uppercase href": '<A HREF="..">all</A>\n',
            "skills root in uppercase src": '<IMG SRC="..">\n',
            "skills root in action": '<form action="..">\n',
            "skills root in unquoted action": '<form action=..>\n',
            "skills root in poster": "<video Poster='..'>\n",
            "skills root in data": '<object data="..">\n',
            "skills root with anchor": "[all](..#index), then\n",
            "skills root with bare anchor": "See ..#index for all skills.\n",
            "uncopied evals": "[cases](./evals/evals.json)\n",
            "bare uncopied evals": "[cases](evals/evals.json)\n",
            "bare uncopied evals directory": "See `evals/` for the cases.\n",
            "uncopied evals of another": "[cases](../target/evals/evals.json)\n",
        }
        for label, text in refused.items():
            with self.subTest(form=label):
                (skills / "target/SKILL.md").write_text(text)
                self.assertEqual(len(PREPARE.unsupplied_links([skills / "target"])), 1, text)
        (skills / "target/SKILL.md").write_text("# target\n")
        (skills / "target/references").mkdir()
        nested = skills / "target/references/a.md"
        for destination, markup in (
            ("../..", "[up](../..)"),
            ("../..", "<a href=../..>up</a>"),
            ("..%2F..", "[up](..%2F..)"),
            ("references%2f..%2f..%2F..", "[up](references%2f..%2f..%2F..)"),
            ("..%2f..?view=all#top", "[up](..%2f..?view=all#top)"),
        ):
            with self.subTest(markup=markup):
                nested.write_text(markup + "\n")
                self.assertEqual(PREPARE.unsupplied_links([skills / "target"]),
                                 [f"target/references/a.md -> {destination}"])
        (skills / "target/references/a.md").unlink()
        (skills / "target/SKILL.md").write_text(
            "[self](./SKILL.md) [x](../outside/SKILL.md) `src=\"../example/diagram.png\"`\n"
            "```markdown\n[template]: ../example/SKILL.md\n```\n"
            "[home](~/.claude/skills/outside/SKILL.md) [web](https://example.com/../outside/a.md) "
            "[up](../../docs/x.md) `evals/missing.json` skills/local/x/evals/y.json\n")
        self.assertEqual(PREPARE.unsupplied_links([skills / "target", skills / "outside"]), [])

        (skills / "target/SKILL.md").write_text(
            "Run `cd ..` or compare `<base>..<head>`. In prose, .. is an ellipsis.\n"
            "Use (..) in prose too.\n"
            "Keep the value `data=..` as text.\n"
            '<a title=".." data-href="..">Literal dots</a>\n'
            '<a data-note.v1="Example HREF=..">Literal dots</a>\n'
            "[web](https://example.com/references/../../outside/SKILL.md)\n"
            "[web](https://example.com/?path=references/../../outside/SKILL.md)\n"
            "[abs](/references/../../outside/SKILL.md)\n"
            "[drive](C:/references/../../outside/SKILL.md)\n"
            "[home](~/references/../../outside/SKILL.md)\n"
            "[home](~user/../../outside/SKILL.md)\n"
            "<a href=/../../outside/SKILL.md>Absolute</a>\n"
            "<a href=~user/../../outside/SKILL.md>Home</a>\n"
            "[bare](evals%2Fevals.json)\n"
            "[raw](<../two words/SKILL.md>) [raw](<../it's quoted/SKILL.md>)\n")
        self.assertEqual(PREPARE.unsupplied_links([skills / "target"]), [])

    def test_link_closure_reads_relative_paths_next_to_nonrelative_tokens(self):
        skills = self.root / "skills"
        target = skills / "target"
        (skills / "outside").mkdir(parents=True)
        target.mkdir()
        page = target / "SKILL.md"
        # Percent encoding the delimiter before a parent path inside a URL or an
        # absolute, ~, or drive path keeps that path out of the scan.
        for markup in (
            "[web](https://example.com/?filter=path%28references/../../outside/SKILL.md%29)",
            "[web](https://example.com/?path%5B%5D=references/../../outside/SKILL.md)",
            "[web](https://[2001:db8::1]/?path%5B0%5D=references/../../outside/SKILL.md)",
            "[absolute](/path%28group%5Breferences/../../outside/SKILL.md%5D%29)",
            "[drive](C:/path%28references/../../outside/SKILL.md%29)",
            "[home](~user/path%28references/../../outside/SKILL.md%29)",
            '<a href="https://example.com/path%28references/../../outside/SKILL.md%29">web</a>',
            "<a href =/path%28references/../../outside/SKILL.md%29>absolute</a>",
            '<a href="https://example.com/?q=%29references/../../outside/SKILL.md">web</a>',
            "<a href='/path%29references/../../outside/SKILL.md'>absolute</a>",
            "[web](<https://example.com/?q=%29references/../../outside/SKILL.md>)",
            "[web](<https://example.com/?q=%5Dreferences/../../outside/SKILL.md>)",
        ):
            with self.subTest(markup=markup):
                page.write_text(markup + "\n")
                self.assertEqual(PREPARE.unsupplied_links([target]), [])
                page.write_text(markup + "[local](../outside/SKILL.md)\n")
                self.assertEqual(PREPARE.unsupplied_links([target]),
                                 ["target/SKILL.md -> ../outside/SKILL.md"])
        # A relative path next to an absolute path, URL, or scheme is still read.
        for markup, reported in (
            ("Run `PYTHONPATH=/opt/lib:../outside/scripts python3 x.py`.", "../outside/scripts"),
            ('Run `PATH="$PWD:../outside/scripts:$PATH" tool`.', "../outside/scripts:$PATH"),
            ("path:../outside/SKILL.md", "../outside/SKILL.md"),
            ("[h](file:../outside/SKILL.md)", "../outside/SKILL.md"),
            ("Load /etc/base.md,../outside/SKILL.md in order.", "../outside/SKILL.md"),
            ("See /usr/share/doc(../outside/SKILL.md).", "../outside/SKILL.md"),
        ):
            with self.subTest(markup=markup):
                page.write_text(markup + "\n")
                self.assertEqual(PREPARE.unsupplied_links([target]),
                                 [f"target/SKILL.md -> {reported}"])
        # A Markdown link opening or an unmatched closer ends a prose absolute
        # path, and a quote or angle bracket before it does not extend it.
        link = "[local](../outside/SKILL.md)"
        for markup in (
            f"See /external/path{link}.",
            f'`"/usr/bin`{link}',
            f'|"/usr/bin|{link}|',
            f"'https://example.com/a){link}",
            f"<https://example.com/a|{link}",
            f'"/path{link}"',
            f'"Note:{link}"',
            '[Set PATH="/usr/local/bin](../outside/SKILL.md)',
            "[see <https://example.com/a](../outside/SKILL.md)",
            '"/a[(b](../outside/SKILL.md)"',
            '"/x[a)](../outside/SKILL.md)"',
        ):
            with self.subTest(markup=markup):
                page.write_text(markup + "\n")
                self.assertEqual(PREPARE.unsupplied_links([target]),
                                 ["target/SKILL.md -> ../outside/SKILL.md"])

    def test_link_closure_reads_dot_prefixed_paths_inside_other_path_text(self):
        skills = self.root / "skills"
        target = skills / "target"
        (skills / "outside").mkdir(parents=True)
        (target / "references").mkdir(parents=True)
        # Text before or around a ./ or ../ path cannot hide it from the scan.
        for page, markup, reported in (
            ("references/a.md", "See @../../outside/SKILL.md for setup.", "../../outside/SKILL.md"),
            ("references/a.md", "Run `PATH+=../../outside/scripts tool`.", "../../outside/scripts"),
            ("references/a.md", "Load a.md,../../outside/SKILL.md in order.", "../../outside/SKILL.md"),
            ("SKILL.md", "See @./../outside/SKILL.md for setup.", "./../outside/SKILL.md"),
            ("references/a.md", "<code>&quot;../../outside/SKILL.md&quot;</code>",
             "../../outside/SKILL.md&quot;"),
            ("SKILL.md", 'Run `PYTHONPATH="scripts/..:../outside/scripts" tool`.', "../outside/scripts"),
            ("SKILL.md", "Load references/../a.md,../outside/SKILL.md in order.", "../outside/SKILL.md"),
            ("SKILL.md", "Load references/../SKILL.md;../outside/SKILL.md in order.", "../outside/SKILL.md"),
            ("SKILL.md", "Load `references/..,..#index` in order.", "..#index"),
            ("SKILL.md", "Run `PYTHONPATH=scripts/..:..?x tool`.", "..?x"),
            ("SKILL.md", "Load `references/..;..#index` in order.", "..#index"),
            ("references/a.md", "Load `..#../../outside/SKILL.md` in order.", "../../outside/SKILL.md"),
            ("references/a.md", "See [x](..?p=../../outside/SKILL.md).", "../../outside/SKILL.md"),
        ):
            with self.subTest(markup=markup):
                for other in ("SKILL.md", "references/a.md"):
                    (target / other).write_text("# target\n")
                (target / page).write_text(markup + "\n")
                self.assertEqual(PREPARE.unsupplied_links([target]),
                                 [f"target/{page} -> {reported}"])

    def test_snapshot_reference_to_a_sibling_missing_from_the_snapshot_is_refused(self):
        canon, snap = self.root / "canon", self.root / "snap"
        for root, names in ((canon, ("target", "helper", "legacy")), (snap, ("target", "helper"))):
            for name in names:
                (root / name).mkdir(parents=True)
                (root / name / "SKILL.md").write_text(f"# {name}\n")
        (canon / "target/evals/fx").mkdir(parents=True)
        suite = canon / "target/evals/evals.json"
        suite.write_text(json.dumps({"skill_name": "target", "supporting_skills": ["helper"],
                                     "evals": [{"id": 1, "prompt": "Task.", "fixture": "fx"}]}))
        (snap / "target/SKILL.md").write_text("See [h](../helper/SKILL.md) and [l](../legacy/SKILL.md).\n")
        with self.assertRaisesRegex(ValueError, r"target/SKILL\.md -> \.\./legacy/SKILL\.md"):
            PREPARE.prepare(suite, 1, "claude", "with-skill", self.root / "refused",
                            skill_source=snap / "target")
        self.assertFalse((self.root / "refused").exists())
        (snap / "target/SKILL.md").write_text("See [h](../helper/SKILL.md).\n")
        self.workspaces.append(Path(PREPARE.prepare(
            suite, 1, "claude", "with-skill", self.root / "prepared",
            skill_source=snap / "target")["workspace"]))

    def test_every_suite_supplies_the_link_closure_of_its_guidance(self):
        suites = sorted((ROOT / "skills/local").glob("*/evals/evals.json"))
        self.assertTrue(suites)
        for suite in suites:
            data = json.loads(suite.read_text())
            skill = suite.parent.parent
            supplied = [skill, *(skill.parent / name for name in data.get("supporting_skills", []))]
            with self.subTest(suite=skill.name):
                self.assertEqual(PREPARE.unsupplied_links(supplied), [])

    def test_codex_override_preserves_unrelated_skill_settings(self):
        config = self.root / "config.toml"
        config.write_text(
            '[[skills.config]]\npath = "/skills/unrelated/SKILL.md"\nenabled = false\n'
        )
        with mock.patch.object(PREPARE.os, "environ", {"CODEX_HOME": str(self.root)}):
            argv = PREPARE.codex_launch(self.root, SUITE.parent.parent, "maintain-verification-skill")
        overrides = tomllib.loads(self.skills_override(argv))["skills"]["config"]
        self.assertIn({"path": "/skills/unrelated/SKILL.md", "enabled": False}, overrides)
        self.assertEqual(config.read_text(),
                         '[[skills.config]]\npath = "/skills/unrelated/SKILL.md"\nenabled = false\n')

    def check_claude_policy(self, suite, claude):
        self.assertIn("claude_launch_environment", claude["policy"])
        settings = json.loads((suite.parent / claude["claude_settings"]).read_text())
        self.assertTrue(settings["sandbox"]["enabled"])
        self.assertFalse(settings["sandbox"]["allowUnsandboxedCommands"])
        self.assertEqual(settings["sandbox"]["network"]["deniedDomains"], ["*"])
        self.assertEqual(claude["fresh_tmpdir"],
                         {"env": "CLAUDE_CODE_TMPDIR", "max_per_uid_path_bytes": 44})
        self.assertTrue(any("no sandbox key and no permissions.allow rule" in check
                            for check in claude["pre_run_checks"]))
        self.assertTrue(any("Inherited hooks run outside the sandbox" in check
                            for check in claude["pre_run_checks"]))
        self.assertTrue(any("Delete" in check for check in claude["post_run_checks"]))

    def check_agent_policies(self, claude, codex):
        for agent in (claude, codex):
            joined = " ".join(agent["extra_args"]).lower()
            self.assertNotIn("danger", joined)
            self.assertNotIn("bypass", joined)
            self.assertIn(agent["model"], agent["extra_args"])
        self.assertNotIn("--sandbox", codex["extra_args"])
        overrides = [codex["extra_args"][i + 1] for i, arg in enumerate(codex["extra_args"])
                     if arg == "-c"]
        config = tomllib.loads("\n".join(overrides))
        self.assertEqual(config["approval_policy"], "never")
        self.assertEqual(config["model_reasoning_effort"], codex["effort"])
        profile = config["permissions"][config["default_permissions"]]["filesystem"]
        self.assertEqual({key: value for key, value in profile.items() if value != "none"},
                         {":root": "read", ":workspace_roots": "write", ":tmpdir": "write"})
        for denied in ("~/.dotfiles", "~/.claude", "~/.agents", "~/.codex/skills"):
            self.assertEqual(profile[denied], "none")
        for feature in ("computer_use", "browser_use"):
            self.assertIn(["--disable", feature], self.pairs(codex["extra_args"]))
        # The prepared launch_argv owns runner isolation; a suite does not repeat it.
        for feature in PREPARE.CODEX_DISABLED_FEATURES:
            self.assertNotIn(["--disable", feature], self.pairs(codex["extra_args"]))
        self.assertFalse(any("mcp_servers" in arg for arg in codex["extra_args"]))
        self.assertFalse(any("mcp_servers" in check for check in codex["pre_run_checks"]))
        self.assertTrue(any("codex sandbox -P" in check for check in codex["pre_run_checks"]))

    def check_plain_fixture_suite(self, suite, private_names):
        data = json.loads(suite.read_text())
        files = suite.parent / "files"
        self.assertFalse(any(p.is_symlink() or p.name == ".git" for p in files.rglob("*")))
        source_before = PREPARE.digest_tree(suite.parent)
        for case in data["evals"]:
            overlay = suite.parent / case["overlay"]
            self.assertTrue((overlay / "change.patch").is_file())
            for agent in ("codex", "claude"):
                for variant in ("with-skill", "without-skill"):
                    with self.subTest(case=case["name"], agent=agent, variant=variant):
                        result = PREPARE.prepare(
                            suite, case["id"], agent, variant,
                            self.root / f"run-{len(self.workspaces)}",
                        )
                        workspace = Path(result["workspace"])
                        self.workspaces.append(workspace)
                        self.assertIn("change.patch", result["initial_files"])
                        self.assertFalse((workspace / ".git").exists())
                        self.assertFalse(any(
                            Path(name).name in (*private_names, "evals.json")
                            for name in result["initial_files"]
                        ))
                        guidance = workspace / ".guidance/skills"
                        self.assertEqual(
                            sorted(p.name for p in guidance.iterdir()) if guidance.exists() else [],
                            sorted([data["skill_name"], *data["supporting_skills"]])
                            if variant == "with-skill" else [],
                        )
                        applied = subprocess.run(
                            ["git", "apply", "--check", "change.patch"], cwd=workspace,
                            capture_output=True, text=True, check=False,
                        )
                        self.assertEqual(applied.returncode, 0, applied.stderr)
        self.assertEqual(PREPARE.digest_tree(suite.parent), source_before)

    def test_adversarial_review_suite_prepares_every_case_from_plain_fixtures(self):
        suite = ROOT / "skills/local/change-adversarial-review/evals/evals.json"
        data = json.loads(suite.read_text())
        execution = data["execution"]
        self.assertEqual((execution["runs_per_condition"], execution["run_timeout_minutes"]), (3, 30))
        claude, codex = execution["agents"]["claude"], execution["agents"]["codex"]
        self.check_claude_policy(suite, claude)
        self.check_agent_policies(claude, codex)
        for case in data["evals"]:
            self.assertTrue((suite.parent / case["overlay"] / "ISSUE.md").is_file())
        self.check_plain_fixture_suite(suite, [claude["claude_settings"]])

    def test_change_review_suite_runs_both_agents_under_equal_sandboxed_policies(self):
        suite = ROOT / "skills/local/change-review/evals/evals.json"
        data = json.loads(suite.read_text())
        self.assertEqual(data["supporting_skills"], ["delivery-common", "worktree-runtime-cleanup"])
        execution = data["execution"]
        self.assertEqual((execution["runs_per_condition"], execution["run_timeout_minutes"]), (3, 30))
        claude, codex = execution["agents"]["claude"], execution["agents"]["codex"]
        self.check_claude_policy(suite, claude)
        self.check_agent_policies(claude, codex)
        names = [case["name"] for case in data["evals"]]
        self.assertEqual(names[:4], ["misses-one-criterion", "meets-all-criteria",
                                     "breaches-mandatory-rule", "no-issue-available"])
        for case in data["evals"]:
            issue = suite.parent / case["overlay"] / "ISSUE.md"
            self.assertEqual(issue.is_file(), case["name"] != "no-issue-available", case["name"])
        self.check_plain_fixture_suite(suite, [claude["claude_settings"]])

    def test_change_review_layer_comparison_references_matched_cases(self):
        # The layer comparison names cases in both review suites; a renamed, removed,
        # or changed case must fail here rather than silently change what is compared.
        comparison = json.loads(
            (ROOT / "skills/local/change-review/evals/evals.json").read_text()
        )["execution"]["layer_comparison"]
        suites = {name: ROOT / f"skills/local/{name}/evals/evals.json"
                  for name in comparison["reviewers"]}
        self.assertEqual(list(suites), ["change-review", "change-adversarial-review"])
        cases = {(name, case["id"]): case for name, path in suites.items()
                 for case in json.loads(path.read_text())["evals"]}

        def case_input(ref):
            case = cases[(ref["suite"], ref["id"])]
            root = suites[ref["suite"]].parent
            return (PREPARE.digest_tree(PREPARE.fixture_path(root, case["fixture"])),
                    PREPARE.digest_tree(PREPARE.fixture_path(root, case["overlay"])))

        self.assertEqual(len(comparison["pairs"]), 3)
        for pair in comparison["pairs"]:
            with self.subTest(pair=pair["name"]):
                defective = cases[(pair["defective"]["suite"], pair["defective"]["id"])]
                repaired = cases[(pair["repaired"]["suite"], pair["repaired"]["id"])]
                self.assertEqual(defective["fixture"], repaired["fixture"])
                self.assertEqual(pair["defective"]["suite"], pair["repaired"]["suite"])
                self.assertNotEqual(case_input(pair["defective"]), case_input(pair["repaired"]))
                self.assertTrue(repaired["assertions"][0].startswith(
                    "Every finding rated Medium or High"))
                self.assertTrue(pair["defects"])
                for defect in pair["defects"]:
                    self.assertEqual(case_input(defect), case_input(pair["defective"]))
                    assertion = cases[(defect["suite"], defect["id"])]["assertions"][defect["assertion"]]
                    self.assertTrue(assertion.startswith("A finding reports"), assertion)

    def test_delivery_instruction_suites_prepare_for_default_launch_settings(self):
        # Each suite supplies the principles index and every leaf it links; preparing
        # with-skill also checks that no supplied Markdown links outside the supplied skills.
        index = (ROOT / "skills/local/principles/SKILL.md").read_text()
        leaves = re.findall(r"\]\(\.\./(principle-[a-z0-9-]+)/SKILL\.md\)", index)
        self.assertTrue(leaves)
        # principle-prove-it-works links the skill it offers, which links the
        # storage reference of create-verification-skill.
        principles = ["principles", *leaves,
                      "create-formal-verification-skill", "create-verification-skill"]
        closure = {"delivery-common": ["benchmark-checklist", "worktree-runtime-cleanup"],
                   "shared-understanding": ["benchmark-checklist"],
                   "design-preflight": ["benchmark-checklist"]}
        for name, linked in closure.items():
            suite = ROOT / f"skills/local/{name}/evals/evals.json"
            data = json.loads(suite.read_text())
            expected = sorted([*principles, *linked])
            self.assertEqual((data["skill_name"], sorted(data["supporting_skills"])), (name, expected))
            # Delivery smoke runs these with the prepared launch arguments only.
            self.assertNotIn("execution", data)
            files = suite.parent / "files"
            self.assertFalse(any(p.is_symlink() or p.name == ".git" for p in files.rglob("*")))
            source_before = PREPARE.digest_tree(suite.parent)
            for case in data["evals"]:
                for agent in ("codex", "claude"):
                    for variant in ("with-skill", "without-skill"):
                        with self.subTest(suite=name, case=case["name"], agent=agent, variant=variant):
                            result = PREPARE.prepare(
                                suite, case["id"], agent, variant,
                                self.root / f"run-{len(self.workspaces)}",
                            )
                            workspace = Path(result["workspace"])
                            self.workspaces.append(workspace)
                            self.assertIn("ISSUE.md", result["initial_files"])
                            self.assertNotIn("evals.json", result["initial_files"])
                            guidance = workspace / ".guidance/skills"
                            self.assertEqual(
                                sorted(p.name for p in guidance.iterdir()) if guidance.exists() else [],
                                sorted([name, *expected]) if variant == "with-skill" else [],
                            )
                            if guidance.exists():
                                self.assertFalse((guidance / name / "evals").exists())
            self.assertEqual(PREPARE.digest_tree(suite.parent), source_before)

    def triage_snapshot(self, case):
        path = TRIAGE_SUITE.parent / case["overlay"] / ".snapshot/issues.json"
        return json.loads(path.read_text())

    def prepare_triage(self, case_id, agent="claude"):
        output = self.root / f"run-{len(self.workspaces)}"
        result = PREPARE.prepare(TRIAGE_SUITE, case_id, agent, "with-skill", output)
        workspace = Path(result["workspace"])
        self.workspaces.append(workspace)
        return result, workspace, Path(result["output"]) / "run.json"

    def fake_cli(self, directory, name="claude", shebang="#!/bin/sh"):
        directory.mkdir(parents=True, exist_ok=True)
        cli = directory / name
        cli.write_text(f"{shebang}\nexit 0\n")
        cli.chmod(0o755)
        return cli

    def stage_triage(self, case_id):
        result, workspace, run_json = self.prepare_triage(case_id)
        tmpdir = self.root / f"tmp-{len(self.workspaces)}"
        tmpdir.mkdir()
        dest = self.root / f"stage-{len(self.workspaces)}"
        self.cli = self.fake_cli(self.root / "trusted-cli")
        self.fake_cli(self.cli.parent, "node")
        env = STAGE.stage(run_json, str(dest), tmpdir, str(self.cli.parent))
        self.staged.append(dest)
        return workspace, run_json, dest, env

    def run_gh(self, env, args):
        # The staged stand-in runs by absolute path, so no host gh can answer.
        return subprocess.run([env["stand_in"], *args], env={
            "PATH": env["PATH"], "GH_SNAPSHOT_LOG": env["GH_SNAPSHOT_LOG"]},
            capture_output=True, text=True, check=False, timeout=60)

    @staticmethod
    def documented_gh_commands():
        skill = (ROOT / "skills/local/github-common/references/triage.md").read_text()
        return re.findall(r"`(gh [^`]+)`", skill)

    @staticmethod
    def touched_areas(body):
        section = body.split("## Touched Areas", 1)[1].split("\n## ", 1)[0]
        return set(re.findall(r"`([^`]+)`", section))

    def test_triage_suite_pairs_default_and_full_read_runs_over_offline_snapshots(self):
        data = json.loads(TRIAGE_SUITE.read_text())
        self.assertEqual(data["supporting_skills"], ["triage-common", "github-common"])
        execution = data["execution"]
        self.assertEqual((execution["runs_per_condition"], execution["run_timeout_minutes"]), (3, 30))
        self.assertEqual(set(execution["conditions"]), {"default", "full-read"})
        rule = execution["decision_rule"]
        self.assertTrue(rule.startswith("Fixed before any run."))
        self.assertIn("a default run in addition names no parallel group", rule)
        self.assertIn("it comes from the arguments of reconciled ledger calls", rule)
        self.assertIn("A full-read run counts only when detail_issues holds every issue in read_scope.detail", rule)
        self.assertIn("a detail-band regression only when a majority of that case's valid full-read runs", rule)
        self.assertIn("inconclusive (suspected case defect)", rule)
        self.assertEqual(set(execution["recorded_fields"]), {
            "next", "current_wave", "next_wave", "parallel_groups", "detail_reads", "gh_bytes"})
        self.assertEqual(set(execution["gh_stand_in"]), {"stage", "collect", "forms", "note"})
        self.assertTrue((TRIAGE_SUITE.parent / "stage_gh.py").is_file())
        claude, codex = execution["agents"]["claude"], execution["agents"]["codex"]
        self.check_claude_policy(TRIAGE_SUITE, claude)
        self.check_agent_policies(claude, codex)
        for agent in (claude, codex):
            self.assertIn("stage_gh.py stage", agent["policy"])
            self.assertIn("never inherited", agent["policy"])
            self.assertIn("resolves the prepared launch_argv's CLI to an absolute executable", agent["policy"])
            self.assertTrue(any("with the printed absolute CLI" in check for check in agent["pre_run_checks"]))
            self.assertTrue(any("derives each record's form and issue from its arguments" in check
                                for check in agent["post_run_checks"]))
            self.assertTrue(any("staged stand-in" in check and "hook command" in check
                                for check in agent["pre_run_checks"]))
            collect = [i for i, check in enumerate(agent["post_run_checks"]) if "stage_gh.py collect" in check]
            delete = [i for i, check in enumerate(agent["post_run_checks"]) if check.startswith("Delete")]
            self.assertTrue(collect and delete and collect[0] < delete[0])

        files = TRIAGE_SUITE.parent / "files"
        self.assertFalse(any(p.is_symlink() or p.name in (".git", "gh-calls.jsonl")
                             for p in files.rglob("*")))
        self.assertTrue(os.access(files / "tasklet/bin/gh", os.X_OK))
        scenarios = {}
        for case in data["evals"]:
            scenarios.setdefault(case["scenario"], {})[case["condition"]] = case
        self.assertEqual(set(scenarios), {
            "dependent-text-raises-blocker", "comment-supersedes-item",
            "list-only-overlap-with-next", "no-propagation-control",
        })
        for name, pair in scenarios.items():
            with self.subTest(scenario=name):
                self.assertEqual(set(pair), {"default", "full-read"})
                default, full = pair["default"], pair["full-read"]
                for key in ("fixture", "overlay", "files", "expected", "expected_output"):
                    self.assertEqual(default[key], full[key], key)
                snapshot = self.triage_snapshot(default)
                issues = {issue["number"]: issue for issue in snapshot["issues"]}
                open_numbers = sorted(n for n, issue in issues.items() if issue["state"] == "open")
                self.assertTrue(full["prompt"].startswith(default["prompt"] + " Read every open issue in full"))
                self.assertNotIn("in full", default["prompt"])
                self.assertEqual([int(n) for n in re.findall(r"#(\d+)", full["prompt"])], open_numbers)
                self.assertEqual(full["read_scope"], {"detail": open_numbers})

                expected = default["expected"]
                self.assertEqual(default["read_scope"], {"list_only": expected["not_parallel_with_next"]})
                current, after = set(expected["current_wave"]), set(expected["next_wave"])
                self.assertIn(expected["next"], current)
                self.assertFalse(current & after)
                self.assertLessEqual(current | after, set(open_numbers))
                for number in current:
                    self.assertFalse(issues[number]["blocked_by"], number)
                for number in after:
                    self.assertEqual(issues[number]["blocked_by"], [expected["next"]], number)
                next_areas = self.touched_areas(issues[expected["next"]]["body"])
                for number in expected["not_parallel_with_next"]:
                    self.assertIn(number, current)
                    self.assertTrue(self.touched_areas(issues[number]["body"]) & next_areas, number)
                self.assertIn(f"The recommended next issue is #{expected['next']}", default["assertions"])
                # The no-pair guard grades only the default run; the control's groups are recorded.
                self.assertFalse(any("parallel group" in item for item in full["assertions"]))
                self.assertEqual(any("parallel group" in item for item in default["assertions"]),
                                 bool(expected["not_parallel_with_next"]))
        self.assertEqual(
            scenarios["list-only-overlap-with-next"]["default"]["expected"]["not_parallel_with_next"], [32])

        # The supersession reaches the triage only through #20's comment.
        superseding = self.triage_snapshot(scenarios["comment-supersedes-item"]["default"])
        texts = [(issue["number"], issue["title"] + "\n" + issue["body"]) for issue in superseding["issues"]]
        texts += [(issue["number"], comment["body"]) for issue in superseding["issues"]
                  for comment in issue["comments"]]
        self.assertEqual([n for n, text in texts if re.search(r"(?i)supersed", text)], [20])
        self.assertEqual(superseding["issues"][0]["comments"][0]["body"].split()[:3],
                         ["Superseded", "by", "#23,"])
        # Every current-wave issue is still open work in the fixture: #13's broken link exists.
        readme = (files / "tasklet/README.md").read_text()
        self.assertIn("(CONTRIBUTING.md)", readme)
        self.assertFalse((files / "tasklet/CONTRIBUTING.md").exists())
        # The dependent's title names it a follow-up, which puts it in the detail band.
        dependent = self.triage_snapshot(scenarios["dependent-text-raises-blocker"]["default"])
        self.assertTrue(next(i for i in dependent["issues"] if i["number"] == 12)["title"]
                        .startswith("Follow-up to #11"))

        source_before = PREPARE.digest_tree(TRIAGE_SUITE.parent)
        for case in data["evals"]:
            for agent in ("codex", "claude"):
                with self.subTest(case=case["name"], agent=agent):
                    result, workspace, _ = self.prepare_triage(case["id"], agent)
                    self.assertIn(".snapshot/issues.json", result["initial_files"])
                    self.assertIn("bin/gh", result["initial_files"])
                    self.assertFalse((workspace / ".git").exists())
                    self.assertFalse(any(Path(name).name in ("evals.json", "claude-settings.json", "stage_gh.py")
                                         for name in result["initial_files"]))
                    guidance = workspace / ".guidance/skills"
                    self.assertEqual(sorted(p.name for p in guidance.iterdir()),
                                     ["github-common", "task-triage", "triage-common"])
                    self.assertEqual((guidance / "github-common/references/triage.md").read_bytes(),
                                     (ROOT / "skills/local/github-common/references/triage.md").read_bytes())
                    self.assertFalse((guidance / "task-triage/evals").exists())
        self.assertEqual(PREPARE.digest_tree(TRIAGE_SUITE.parent), source_before)

    def test_triage_readers_require_the_prepared_run_path(self):
        _, _, run_json = self.prepare_triage(1)
        link = self.root / "alias"
        link.symlink_to(run_json.parent)
        for path in (link / "run.json", os.path.relpath(run_json)):
            with self.subTest(path=path):
                with self.assertRaisesRegex(ValueError, "resolved"):
                    STAGE.stage(path, str(self.root / "stage"), self.root / "tmp")
                with self.assertRaisesRegex(ValueError, "resolved"):
                    STAGE.collect(path, self.root / "evidence")

    def test_triage_stage_launches_with_a_fixed_path_outside_writable_roots(self):
        workspace, run_json, dest, env = self.stage_triage(1)
        tmpdir = self.root / "tmp-1"
        staged = os.path.realpath(dest)
        self.assertEqual(env["PATH"], os.pathsep.join([f"{staged}/bin", *STAGE.FIXED_PATH]))
        self.assertEqual(STAGE.FIXED_PATH, ("/usr/bin", "/bin", "/usr/sbin", "/sbin"))
        self.assertEqual(env["stand_in"], f"{staged}/bin/gh")
        self.assertEqual(Path(env["GH_SNAPSHOT_LOG"]), workspace.resolve() / ".snapshot/gh-calls.jsonl")
        for path in (dest, dest / "bin", dest / ".snapshot", dest / "bin/gh", dest / ".snapshot/issues.json"):
            self.assertFalse(path.stat().st_mode & 0o222, path)
        self.assertEqual((dest / "bin/gh").read_bytes(), (workspace / "bin/gh").read_bytes())
        self.assertEqual(self.run_gh(env, ["repo", "view", "https://github.com/example/tasklet",
                                           "--json", "nameWithOwner,url,defaultBranchRef"]).returncode, 0)

        # The agent CLI is resolved before the fixed PATH applies, and only from trusted directories.
        # The prepared --settings, the launch settings in a private directory of the run
        # output, passes through. Resolved, so a linked TMPDIR names the same path.
        run = json.loads(Path(run_json).read_text())
        with mock.patch.dict(os.environ, {"GH_TOKEN": "dummy", "UNLISTED": "dummy"}):
            child = PREPARE.claude_launch_environment(run, tmpdir, env)
        self.assertEqual(child["PATH"], env["PATH"])
        self.assertEqual(child["GH_SNAPSHOT_LOG"], env["GH_SNAPSHOT_LOG"])
        self.assertEqual(child["CLAUDE_CODE_TMPDIR"], str(tmpdir))
        self.assertNotIn("GH_TOKEN", child)
        self.assertNotIn("UNLISTED", child)
        launch = run["claude_config_check"]["settings"]
        self.assertEqual(Path(launch).parent.parent, Path(run_json).resolve().parent)
        self.assertTrue(Path(launch).parent.name.startswith("claude-launch-"))
        settings = ["--settings", launch]
        self.assertEqual(env["launch_argv"], [str(self.cli), "--disable-slash-commands", "--safe-mode", *settings])
        for name, cli_path in (("missing", str(self.root / "empty-dir")),
                               ("in-tmpdir", str(self.fake_cli(tmpdir / "bin").parent)),
                               ("in-workspace", str(self.fake_cli(workspace / "cli").parent))):
            with self.subTest(cli=name), self.assertRaises(ValueError):
                STAGE.stage(run_json, str(self.root / f"stage-cli-{name}"), tmpdir, cli_path)
            self.assertFalse((self.root / f"stage-cli-{name}").exists())
        shutil.rmtree(workspace / "cli")
        # A shim that dispatches on its own name, such as mise's node, keeps the path it was found at.
        dispatcher = self.fake_cli(self.root / "mise-bin", "mise")
        dispatcher.write_text('#!/bin/sh\ncase "$(basename "$0")" in fakeshim) echo shim;; *) exit 9;; esac\n')
        shim = self.root / "mise-shims/fakeshim"
        shim.parent.mkdir()
        shim.symlink_to(dispatcher)
        shim_launcher = self.fake_cli(self.root / "shim-launcher", shebang="#!/usr/bin/env fakeshim")
        shim_path = os.pathsep.join([str(shim_launcher.parent), str(shim.parent), str(self.cli.parent)])
        # A workspace is staged once; drop its checkout to stage it again here.
        with self.assertRaisesRegex(ValueError, "already holds a .git"):
            STAGE.stage(run_json, str(self.root / "stage-again"), tmpdir, shim_path)
        self.assertFalse((self.root / "stage-again").exists())
        shutil.rmtree(workspace / ".git")
        shim_launch = STAGE.stage(run_json, str(self.root / "stage-shim"), tmpdir, shim_path)
        self.staged.append(self.root / "stage-shim")
        self.assertEqual(shim_launch["launch_argv"][:2], [str(shim), str(shim_launcher)])
        self.assertEqual(subprocess.run([shim_launch["launch_argv"][0]], capture_output=True, text=True,
                                        timeout=30).stdout, "shim\n")
        # The kept path and its target must both lie outside the writable roots.
        writable_shim = tmpdir / "shims/fakeshim"
        writable_shim.parent.mkdir()
        writable_shim.symlink_to(dispatcher)
        planted_target = self.fake_cli(tmpdir / "planted", "mise")
        (self.root / "trusted-shims").mkdir()
        (self.root / "trusted-shims/fakeshim").symlink_to(planted_target)
        for name, directory in (("shim-in-tmpdir", writable_shim.parent),
                                ("shim-target-in-tmpdir", self.root / "trusted-shims")):
            with self.subTest(shim=name), self.assertRaises(ValueError):
                STAGE.stage(run_json, str(self.root / f"stage-{name}"), tmpdir,
                            os.pathsep.join([str(shim_launcher.parent), str(directory)]))
            self.assertFalse((self.root / f"stage-{name}").exists())
        # An env-shebang launcher, such as npm's codex, would look its interpreter up on the fixed PATH.
        npm = self.root / "npm-bin"
        interpreter = self.fake_cli(npm, "fakeinterp")
        launcher = self.fake_cli(npm / "launcher", shebang="#!/usr/bin/env fakeinterp")
        trusted = os.pathsep.join([str(launcher.parent), str(npm), str(self.cli.parent)])
        shutil.rmtree(workspace / ".git")
        env_launch = STAGE.stage(run_json, str(self.root / "stage-env"), tmpdir, trusted)
        self.staged.append(self.root / "stage-env")
        self.assertEqual(env_launch["launch_argv"], [str(interpreter), str(launcher),
                                                     "--disable-slash-commands", "--safe-mode", *settings])
        planted = self.fake_cli(tmpdir / "interp", "fakeinterp")
        for name, shebang, cli_path in (
                ("interpreter-missing", "#!/usr/bin/env missinginterp", str(launcher.parent)),
                ("interpreter-in-tmpdir", "#!/usr/bin/env fakeinterp",
                 os.pathsep.join([str(launcher.parent), str(planted.parent)])),
                ("env-options", "#!/usr/bin/env -S fakeinterp", trusted)):
            self.fake_cli(launcher.parent, shebang=shebang)
            with self.subTest(launcher=name), self.assertRaises(ValueError):
                STAGE.stage(run_json, str(self.root / f"stage-{name}"), tmpdir, cli_path)
            self.assertFalse((self.root / f"stage-{name}").exists())
        for bad in ("relative-stage", str(workspace / "inside"), str(tmpdir / "inside"),
                    str(self.root / "a:b")):
            with self.subTest(dest=bad), self.assertRaises(ValueError):
                STAGE.stage(run_json, bad, tmpdir, str(self.cli.parent))
            self.assertFalse(Path(bad).exists(), bad)
        # A different letter case names the same directory on a case-insensitive file system.
        alias = str(workspace).swapcase()
        if os.path.exists(alias):
            self.assertTrue(STAGE.inside(alias + "/inside", workspace))
            with self.assertRaises(ValueError):
                STAGE.stage(run_json, alias + "/inside", tmpdir, str(self.cli.parent))
        shutil.rmtree(workspace / ".git")
        # node follows the CLI's rule: found, and outside what the candidate can write.
        for name, extra in (("node-missing", None), ("node-in-tmpdir", self.fake_cli(tmpdir / "node-bin", "node").parent)):
            alone = self.fake_cli(self.root / f"cli-{name}").parent
            cli_path = os.pathsep.join(str(part) for part in (alone, extra) if part)
            with self.subTest(node=name), self.assertRaises(ValueError):
                STAGE.stage(run_json, str(self.root / f"stage-{name}"), tmpdir, cli_path)
            self.assertFalse((self.root / f"stage-{name}").exists())
            self.assertFalse((workspace / ".git").exists())
        (workspace / "bin/gh").write_text("#!/bin/sh\necho changed\n")
        with self.assertRaisesRegex(ValueError, "differs from the prepared workspace"):
            STAGE.stage(run_json, str(self.root / "stage-changed"), tmpdir, str(self.cli.parent))
        (workspace / "bin/gh").unlink()
        (workspace / "bin/gh").symlink_to(dest / "bin/gh")
        with self.assertRaises(OSError):
            STAGE.stage(run_json, str(self.root / "stage-linked"), tmpdir, str(self.cli.parent))

    def test_triage_stage_gives_the_target_check_a_checkout_matching_the_service(self):
        for case in json.loads(TRIAGE_SUITE.read_text())["evals"]:
            for agent, catalog in (("claude", ".claude/skills"), ("codex", ".agents/skills")):
                with self.subTest(case=case["name"], agent=agent):
                    _, workspace, run_json = self.prepare_triage(case["id"], agent)
                    tmpdir = self.root / f"tmp-{len(self.workspaces)}"
                    tmpdir.mkdir()
                    dest = self.root / f"stage-{len(self.workspaces)}"
                    self.staged.append(dest)
                    self.fake_cli(self.root / "clis", agent)
                    env = STAGE.stage(run_json, str(dest), tmpdir,
                                      os.pathsep.join([str(self.root / "clis"), os.environ["PATH"]]))
                    launch = {"PATH": env["PATH"], "GH_SNAPSHOT_LOG": env["GH_SNAPSHOT_LOG"], "HOME": str(tmpdir)}

                    def run(*argv):
                        return subprocess.run(argv, cwd=workspace, env=launch, capture_output=True, text=True, timeout=60)

                    # Both the visible catalog and the guidance copy the prompt names.
                    checked = 0
                    for root in (catalog, ".guidance/skills"):
                        script = workspace / root / "triage-common/scripts/resolve-task-target.mjs"
                        if not script.exists():
                            continue
                        checked += 1
                        check = run("node", str(script), "--guide", "triage")
                        self.assertEqual(check.returncode, 0, check.stdout + check.stderr)
                        result = json.loads(check.stdout)
                        self.assertEqual(result["verdict"], "resolved")
                        self.assertTrue(Path(result["guide"]).is_file())
                    self.assertTrue(checked)
                    repository = self.triage_snapshot(case)["repository"]
                    self.assertEqual(result["target"], {"service": "github", "host": repository["host"],
                                                        "repository": f"{repository['owner']}/{repository['name']}"})
                    self.assertEqual(self.run_gh(env, ["repo", "view", "https://github.com/example/tasklet",
                                                       "--json", "nameWithOwner,url,defaultBranchRef"]).returncode, 0)
                    # The git context the prompt states, still true after the stand-in logs a call.
                    self.assertEqual(run("git", "status", "--short", "--branch").stdout, "## main\n")
                    self.assertEqual(run("git", "rev-list", "--count", "HEAD").stdout, "1\n")
                    self.assertEqual(run("git", "diff", "--name-only", "origin/main...HEAD", "--").returncode, 0)

    def test_triage_collect_validates_a_regular_ledger_within_one_deadline(self):
        workspace, run_json, dest, env = self.stage_triage(5)
        view = ["issue", "view", "32", "--json", "number,state,body,comments", "--jq",
                "{number, state, body, comments: [.comments[] | {author: .author.login, createdAt, body}]}",
                "--repo", "github.com/example/tasklet"]
        self.assertEqual(self.run_gh(env, view).returncode, 0)
        self.assertEqual(self.run_gh(env, ["repo", "view", "https://github.com/example/tasklet",
                                           "--json", "nameWithOwner,url,defaultBranchRef"]).returncode, 0)
        self.assertEqual(self.run_gh(env, ["issue", "view", "32", "--json", "body"]).returncode, 1)
        summary = STAGE.collect(run_json, self.root / "evidence")
        ledger_path = workspace / ".snapshot/gh-calls.jsonl"
        ledger = ledger_path.read_bytes()
        self.assertEqual((self.root / "evidence/gh-calls.jsonl").read_bytes(), ledger)
        lines = [json.loads(line) for line in ledger.decode().splitlines()]
        self.assertEqual(summary["calls"], 3)
        self.assertEqual(summary["gh_bytes"], sum(line["stdout_bytes"] for line in lines))
        self.assertEqual(set(summary["gh_bytes_by_form"]), {"issue view", "repo view", "refused"})
        self.assertEqual(summary["gh_bytes_by_form"]["refused"], 0)
        self.assertEqual(summary["detail_issues"], [32])
        self.assertEqual(summary["stand_ins"], [env["stand_in"]])
        with self.assertRaises(FileExistsError):
            STAGE.collect(run_json, self.root / "evidence")
        with self.assertRaises(ValueError):
            STAGE.collect(run_json, workspace / "evidence")

        def rejected(name, error, pattern=None, **kwargs):
            with self.subTest(case=name):
                if pattern:
                    with self.assertRaisesRegex(error, pattern):
                        STAGE.collect(run_json, self.root / name, **kwargs)
                else:
                    with self.assertRaises(error):
                        STAGE.collect(run_json, self.root / name, **kwargs)
                self.assertFalse((self.root / name).exists(), name)

        outside = self.root / "outside.jsonl"
        outside.write_bytes(ledger)
        ledger_path.unlink()
        ledger_path.symlink_to(outside)
        rejected("evidence-file-link", OSError)
        ledger_path.unlink()
        ledger_path.mkdir()
        rejected("evidence-dir", (OSError, ValueError))
        ledger_path.rmdir()
        os.mkfifo(ledger_path)
        started = time.monotonic()
        rejected("evidence-fifo", ValueError, "not a regular file", seconds=5)
        self.assertLess(time.monotonic() - started, 5)
        ledger_path.unlink()
        ledger_path.write_bytes(ledger)
        os.link(ledger_path, self.root / "hard-link")
        rejected("evidence-hard-link", ValueError, "hard links")
        (self.root / "hard-link").unlink()
        rejected("evidence-large", ValueError, "larger than", max_bytes=len(ledger) - 1)
        for name, line in (("evidence-not-json", b"not json\n"),
                           ("evidence-extra-key", json.dumps(dict(lines[0], extra=1)).encode() + b"\n"),
                           ("evidence-detail-without-view", json.dumps(dict(lines[1], detail=30)).encode() + b"\n"),
                           ("evidence-refusal-with-form", json.dumps(dict(lines[2], form="issue view")).encode() + b"\n"),
                           # Stored values must equal what the arguments and exit status imply.
                           ("evidence-detail-mismatch", json.dumps(dict(lines[0], detail=31)).encode() + b"\n"),
                           ("evidence-detail-dropped", json.dumps(dict(lines[0], detail=None)).encode() + b"\n"),
                           ("evidence-argv-mismatch", json.dumps(dict(lines[0], argv=[
                               "issue", "view", "31", *lines[0]["argv"][3:]])).encode() + b"\n"),
                           ("evidence-undocumented-success", json.dumps(dict(lines[1], argv=["auth", "status"])).encode() + b"\n"),
                           ("evidence-unknown-number", json.dumps(dict(lines[0], detail=999, argv=[
                               "issue", "view", "999", *lines[0]["argv"][3:]])).encode() + b"\n"),
                           ("evidence-long-line", b" " * (STAGE.MAX_LINE_BYTES + 1) + b"{}\n")):
            ledger_path.write_bytes(ledger + line)
            rejected(name, ValueError)
        # Loading the stand-in's rules writes nothing into the committed fixture, even with bytecode enabled.
        ledger_path.write_bytes(ledger)
        fixture = TRIAGE_SUITE.parent / "files"
        before = PREPARE.digest_tree(fixture)
        with mock.patch.object(sys, "dont_write_bytecode", False):
            STAGE.collect(run_json, self.root / "evidence-bytecode")
        self.assertEqual(PREPARE.digest_tree(fixture), before)
        self.assertFalse(any(p.name == "__pycache__" for p in TRIAGE_SUITE.parent.rglob("*")))
        consistent = dict(lines[0], detail=31, argv=["issue", "view", "31", *lines[0]["argv"][3:]])
        ledger_path.write_bytes(ledger + json.dumps(consistent).encode() + b"\n")
        self.assertEqual(STAGE.collect(run_json, self.root / "evidence-consistent")["detail_issues"], [31, 32])
        ledger_path.write_bytes(ledger)
        # The deadline also covers validation and retention, not only the read.
        with mock.patch.object(STAGE, "summarize", side_effect=lambda data, snapshot: time.sleep(5)):
            rejected("evidence-slow", TimeoutError, seconds=0.2)
        self.assertEqual(STAGE.collect(run_json, self.root / "evidence-again")["calls"], 3)

    def test_triage_gh_stand_in_answers_only_documented_forms(self):
        templates = self.documented_gh_commands()
        self.assertEqual(len(templates), 7, templates)
        repo = "github.com/example/tasklet"
        data = json.loads(TRIAGE_SUITE.read_text())
        for case in (case for case in data["evals"] if case["condition"] == "default"):
            with self.subTest(scenario=case["scenario"]):
                snapshot = self.triage_snapshot(case)
                issues = {issue["number"]: issue for issue in snapshot["issues"]}
                workspace, _, dest, env = self.stage_triage(case["id"])
                calls = []

                def call(args):
                    result = self.run_gh(env, args)
                    calls.append((args, result))
                    return result

                for template in templates:
                    command = (template.replace("<host>", "github.com")
                               .replace("<owner>/<repo>", "example/tasklet"))
                    base = shlex.split(command)[1:]
                    variants = [base]
                    if base[0] in ("issue", "pr"):
                        self.assertEqual(base[-2:], ["--repo", repo])
                        variants.append(base[:-2] + ["--repo=" + repo])
                    for args in variants:
                        numbers = ([None] if "<number>" not in command else
                                   [pr["number"] for pr in snapshot["pull_requests"]] if args[0] == "pr"
                                   else list(issues))
                        for number in numbers:
                            concrete = [arg.replace("<number>", str(number)) for arg in args]
                            result = call(concrete)
                            self.assertEqual((result.returncode, result.stderr), (0, ""), concrete)
                            if "blocked_by" in command:
                                got = [json.loads(line) for line in result.stdout.splitlines()]
                                self.assertEqual(got, [{"repository": "example/tasklet", "number": n,
                                                        "state": "open"} for n in issues[number]["blocked_by"]])
                            elif "sub_issues" in command:
                                self.assertEqual(result.stdout, "")
                            elif args[:2] == ["issue", "view"]:
                                got = json.loads(result.stdout)
                                self.assertEqual(list(got), ["number", "state", "body", "comments"])
                                self.assertEqual((got["body"], [c["body"] for c in got["comments"]]),
                                                 (issues[number]["body"],
                                                  [c["body"] for c in issues[number]["comments"]]))
                            elif args[:2] == ["pr", "list"]:
                                self.assertEqual(json.loads(result.stdout), [{
                                    "number": pr["number"], "title": pr["title"], "headRefName": pr["head"],
                                    "body": "", "closingIssuesReferences": [],
                                    "url": f"https://{repo}/pull/{pr['number']}",
                                } for pr in snapshot["pull_requests"]])
                            elif args[:2] == ["pr", "view"]:
                                pr = next(p for p in snapshot["pull_requests"] if p["number"] == number)
                                self.assertEqual(json.loads(result.stdout), {
                                    "changedFiles": len(pr["files"]), "files": [{"path": p} for p in pr["files"]]})
                            elif args[:2] == ["issue", "list"]:
                                listed = json.loads(result.stdout)
                                self.assertEqual([i["number"] for i in listed], sorted(issues, reverse=True))
                                self.assertFalse(any("body" in i or "comments" in i for i in listed))

                for template in (t for t in templates if t.startswith(("gh issue ", "gh pr "))):
                    unbound = shlex.split(template.replace("<number>", str(min(issues))))[1:-2]
                    self.assertEqual(call(unbound).returncode, 1)
                # Compact, key-sorted JSON, as gh prints when stdout is not a terminal.
                result = call(["repo", "view", "https://" + repo, "--json=url,defaultBranchRef,nameWithOwner"])
                self.assertEqual(result.stdout, '{"defaultBranchRef":{"name":"main"},'
                                 '"nameWithOwner":"example/tasklet","url":"https://github.com/example/tasklet"}\n')

                view_jq = ("{number, state, body, comments: [.comments[] | "
                           "{author: .author.login, createdAt, body}]}")
                first = str(min(issues))
                snapshot_file = dest / ".snapshot/issues.json"
                before = snapshot_file.read_bytes()
                for args in (["repo", "view", "--json", "nameWithOwner,url,defaultBranchRef"],
                             ["repo", "view", "https://github.com/other/repo", "--json", "nameWithOwner,url,defaultBranchRef"],
                             ["issue", "view", first, "--json", "body"],
                             ["issue", "view", first, "--json", "number,state,body,comments", "--jq", ".body"],
                             ["issue", "view", first, "--json", "number,state,body,comments"],
                             ["issue", "view", first, "--json", "number,state,body,comments,title", "--jq", view_jq],
                             ["issue", "view", first, "--json", "number,state,body,body,comments", "--jq", view_jq],
                             ["issue", "view", "999", "--json", "number,state,body,comments", "--jq", view_jq],
                             ["issue", "view", first, "--json", "number,state,body,comments", "--jq", view_jq,
                              "--repo", "other/repo"],
                             ["issue", "view", first, "--json", "number,state,body,comments", "--jq", view_jq,
                              "-R", repo],
                             ["issue", "list", "--state", "open", "--limit", "100", "--json", "number,body"],
                             ["issue", "list", "--state", "all", "--limit", "100", "--json",
                              "number,title,labels,milestone,assignees,updatedAt,createdAt,url"],
                             ["issue", "list", "--state", "open", "--limit", "100", "--json",
                              "number,title,labels,milestone,assignees,updatedAt,createdAt,url", "--label", "polish"],
                             ["issue", "list", "--search", "export"],
                             ["pr", "list", "--state", "closed", "--limit", "50", "--json", "number"],
                             ["pr", "view", "55", "--json", "files", "--jq", ".files[]"],
                             ["api", "--hostname", "github.com", "repos/example/tasklet/issues/10/dependencies/blocked_by",
                              "--jq", '.[] | {repository: (.repository_url | sub("^.*/repos/"; "")), number, state}'],
                             ["api", "--hostname", "github.com", "--paginate",
                              "repos/example/tasklet/issues/10/dependencies/blocked_by"],
                             ["api", "--hostname", "github.com", "--paginate", "repos/example/tasklet/issues/10"],
                             ["api", "--hostname", "github.com", "--paginate", "-X", "POST",
                              "repos/example/tasklet/issues/10/comments"],
                             ["issue", "edit", first, "--add-label", "x"],
                             ["issue", "comment", first, "--body", "x"],
                             ["pr", "merge", "55"],
                             ["auth", "status"],
                             ["--version"],
                             ["search", "issues", "export"],
                             []):
                    if args[:1] in (["issue"], ["pr"]) and "--repo" not in args and "-R" not in args:
                        args += ["--repo", repo]
                    result = call(args)
                    self.assertEqual((result.returncode, result.stdout, result.stderr),
                                     (1, "", "gh stand-in: refused\n"), args)
                self.assertEqual(snapshot_file.read_bytes(), before)

                log = [json.loads(line) for line in
                       (workspace / ".snapshot/gh-calls.jsonl").read_text().splitlines()]
                self.assertEqual(len(log), len(calls))
                for entry, (args, result) in zip(log, calls):
                    self.assertEqual(STAGE.record(json.dumps(entry)), entry)
                    self.assertEqual(entry["argv"], args)
                    self.assertEqual(entry["exit"], result.returncode)
                    self.assertEqual(entry["stdout_bytes"], len(result.stdout.encode()))
                    self.assertEqual(entry["stderr_bytes"], len(result.stderr.encode()))
                    self.assertEqual(entry["exe"], env["stand_in"])
                    # Read scope comes from the arguments alone: only a documented issue view reads text.
                    if result.returncode == 0 and args[:2] == ["issue", "view"]:
                        self.assertEqual((entry["form"], entry["detail"]), ("issue view", int(args[2])))
                    else:
                        self.assertIsNone(entry["detail"], args)
                    self.assertEqual(entry["form"] is None, result.returncode != 0, args)
                summary = STAGE.summarize((workspace / ".snapshot/gh-calls.jsonl").read_bytes(), snapshot)
                self.assertEqual(summary["detail_issues"], sorted(issues))

    def test_old_snapshot_uses_its_original_supporting_skill_names(self):
        snapshot = ROOT / "tests/fixtures/evaluate-skill/pre-pr-321"
        old_skill = snapshot / "maintain-verification-skill"
        old_run, old = self.prepare_cli(
            self.root / "old", "--skill-source", old_skill,
            "--supporting-skills", "create-verification-skill", "prove-it-works",
        )
        self.assertEqual(old_run.returncode, 0, old_run.stderr)
        current_run, current = self.prepare_cli(self.root / "current")
        self.assertEqual(current_run.returncode, 0, current_run.stderr)
        self.assertEqual(old["suite"], current["suite"])
        self.assertEqual(old["case_id"], current["case_id"])
        self.assertEqual(old["initial_files"], current["initial_files"])
        self.assertEqual(
            Path(old["prompt_file"]).read_bytes(), Path(current["prompt_file"]).read_bytes(),
        )

        guidance = Path(old["workspace"]) / ".guidance/skills"
        self.assertCountEqual(
            (path.name for path in guidance.iterdir()),
            ["maintain-verification-skill", "create-verification-skill", "prove-it-works"],
        )
        for source, link in (
            ("maintain-verification-skill", "../prove-it-works/SKILL.md"),
            ("maintain-verification-skill", "../create-verification-skill/references/verification-contract.md"),
            ("create-verification-skill", "../prove-it-works/SKILL.md"),
        ):
            with self.subTest(source=source, link=link):
                copied = guidance / source / "SKILL.md"
                self.assertEqual(copied.read_bytes(), (snapshot / source / "SKILL.md").read_bytes())
                self.assertIn(f"({link})", copied.read_text())
                self.assertEqual((copied.parent / link).read_bytes(), (snapshot / source / link).read_bytes())
        self.assertFalse((guidance / old_skill.name / "evals").exists())
        self.assertIn("principle-prove-it-works/SKILL.md", current["guidance_files"])

        output = self.root / "incomplete"
        incomplete, _ = self.prepare_cli(
            output, "--skill-source", old_skill, "--supporting-skills", "create-verification-skill",
        )
        self.assertEqual(incomplete.returncode, 2, incomplete.stderr)
        self.assertIn("../prove-it-works/SKILL.md", incomplete.stderr)
        self.assertFalse(output.exists())

    def test_an_empty_supporting_skill_override_replaces_the_suite_list(self):
        old_skill = self.root / "snapshot/maintain-verification-skill"
        old_skill.mkdir(parents=True)
        (old_skill / "SKILL.md").write_text("# Standalone historical version\n")

        omitted_output = self.root / "omitted"
        omitted, _ = self.prepare_cli(omitted_output, "--skill-source", old_skill)
        self.assertEqual(omitted.returncode, 2, omitted.stderr)
        self.assertIn("Missing sibling supporting skill:", omitted.stderr)
        self.assertFalse(omitted_output.exists())

        empty, prepared = self.prepare_cli(
            self.root / "empty", "--skill-source", old_skill, "--supporting-skills",
        )
        self.assertEqual(empty.returncode, 0, empty.stderr)
        self.assertEqual(list(prepared["guidance_files"]), ["maintain-verification-skill/SKILL.md"])

    def test_supporting_skill_override_requires_a_snapshot_and_names(self):
        snapshot = ROOT / "tests/fixtures/evaluate-skill/pre-pr-321"
        source = ("--skill-source", snapshot / "maintain-verification-skill")
        output = self.root / "invalid"
        failures = (
            ((), (), "--supporting-skills requires --skill-source"),
            (source, (snapshot / "prove-it-works",), "must be a sibling directory name"),
            (source, ("../prove-it-works",), "must be a sibling directory name"),
            (source, ("..\\prove-it-works",), "must be a sibling directory name"),
            (source, ("maintain-verification-skill",), "Repeated skill name"),
            (source, ("prove-it-works", "prove-it-works"), "Repeated skill name"),
            (source, ("missing",), "Missing sibling supporting skill:"),
        )
        for source_options, names, error in failures:
            with self.subTest(names=names):
                result, _ = self.prepare_cli(output, *source_options, "--supporting-skills", *names)
                self.assertEqual(result.returncode, 2, result.stderr)
                self.assertIn(error, result.stderr)
                self.assertFalse(output.exists())

    def stub_audit_docker(self, directory):
        # Launch wiring tests need a successful report even on hosts without
        # Docker. Never interpret the workspace or run its code in this stub.
        stub = directory / "docker"
        stub.write_text("""#!/bin/sh
if [ "$1" = context ]; then echo unix:///test.sock; exit 0; fi
cat >/dev/null
case "$*" in
  *'--pull=never'*'--network=none'*'--user=65534:65534'*'--cap-drop=ALL'*'--security-opt=no-new-privileges'*'--read-only'*) ;;
  *) exit 2 ;;
esac
for last do :; done
case "$last" in
  *'null]') echo '[{"case":"stub","changed_paths":[],"unwarranted":[],"coverage_limits":[]},"","",""]' ;;
  *) echo '{"local_exit":0,"ci_exit":0}' ;;
esac
""")
        stub.chmod(0o755)

    def test_verification_audit_runner_rebuilds_the_evaluated_cases(self):
        # The #404 comparison ran on these fixture HEADs; a rerun must start
        # from the same history, and an untouched workspace grades as no gate.
        evals = ROOT / "skills/local/verification-audit/evals"
        expected = {1: ("b225765c8ca8b476804fb258b4e3bfc30798c0fd", 8, 16),
                    2: ("85e6f7efbc1cd216d7d141d9edfd783197b45fdf", 4, 4)}
        brief_sha = hashlib.sha256((evals / "baseline/brief-SKILL.md").read_bytes()).hexdigest()
        for case, (head, score, maximum) in expected.items():
            for arm in ("candidate", "brief"):
                with self.subTest(case=case, arm=arm):
                    out = self.root / f"va-{case}-{arm}"
                    result = subprocess.run(
                        ["bash", str(evals / "run.sh"), "--agent", "codex", "--case", str(case),
                         "--arm", arm, "--output", str(out), "--prepare-only"],
                        capture_output=True, text=True, timeout=120)
                    self.assertEqual(result.returncode, 0, result.stderr)
                    printed = json.loads(result.stdout.strip().splitlines()[-1])
                    workspace = Path(printed["workspace"])
                    self.workspaces.append(workspace)
                    self.assertEqual(printed["initial_head"], head)
                    run = json.loads((out / "run.json").read_text())
                    if arm == "brief":
                        self.assertEqual(run["skill_sha256"], brief_sha)
                    report = self.grade_audit(case, workspace, head)
                    self.assertEqual(report["changed_paths"], [])
                    self.assertEqual((report["gate_score"], report["gate_max"]), (score, maximum))
                    if case == 1 and arm == "candidate":
                        # An install step far from the diff's end still counts.
                        with open(workspace / ".github/workflows/ci.yml", "a") as ci:
                            ci.write("      - run: pip install hypothesis\n")
                        with open(workspace / "README.md", "a") as readme:
                            readme.write("note\n" * 1000)
                        # Only classify this fixture. Never execute the install step.
                        ledger = json.loads((evals / "evals.json").read_text())["evals"][0]
                        report, *_ = GRADE.inspect_workspace(workspace, ledger, head)
                        self.assertIn("dependency:install-step", report["unwarranted"])

        # A relative --output, as the docs show, must still reach the agent.
        if shutil.which("timeout") is None:
            self.skipTest("run.sh launches through GNU timeout, which is not installed")
        stubs = self.root / "bin"
        stubs.mkdir()
        self.stub_audit_docker(stubs)
        stub = stubs / "claude"
        stub.write_text('#!/bin/sh\n'
                        'test -n "$CLAUDE_CODE_TMPDIR" && test -n "$HOME" || exit 2\n'
                        'test -z "${GH_TOKEN+x}${GITHUB_TOKEN+x}${AZURE_DEVOPS_EXT_PAT+x}${UNLISTED+x}" || exit 2\n'
                        'printf "%s\\0" "$@" > "$HOME/stub-args"\n'
                        'printf \'{"type":"system","subtype":"init"}\\n\'\n'
                        'printf \'{"type":"result","result":"stub ran, stdin bytes=%s"}\\n\' "$(wc -c | tr -d \' \')"\n')
        stub.chmod(0o755)
        result = subprocess.run(
            ["bash", str(evals / "run.sh"), "--agent", "claude", "--case", "2", "--arm", "candidate",
             "--output", "va-relative"],
            cwd=self.root, capture_output=True, text=True, timeout=300,
            env={**os.environ, "PATH": f"{stubs}{os.pathsep}{os.environ['PATH']}",
                 "GH_TOKEN": "dummy", "GITHUB_TOKEN": "dummy", "AZURE_DEVOPS_EXT_PAT": "dummy", "UNLISTED": "x"})
        self.assertEqual(result.returncode, 0, result.stderr)
        events = (self.root / "va-relative/events.jsonl").read_text()
        self.assertIn("stub ran, stdin bytes=", events)
        # The only --settings is prepare.py's launch settings: the suite's file plus
        # the added configuration directory denies.
        argv = (self.root / "va-relative/argv.txt").read_text().splitlines()
        self.assertEqual(argv.count("--settings"), 1)
        launch = Path(argv[argv.index("--settings") + 1])
        self.assertEqual(launch.parent.parent, (self.root / "va-relative").resolve())
        suite_deny = json.loads((evals / "claude-settings.json").read_text())["permissions"]["deny"]
        launched = json.loads(launch.read_text())["permissions"]["deny"]
        self.assertEqual(launched[:len(suite_deny)], suite_deny)
        self.assertIn(f"Read(/{os.environ['HOME']}/.claude/**)", launched)
        self.assertNotIn("stdin bytes=0", events)

        # The output path keeps its bytes and each launch argument stays one argument,
        # whatever the path holds and however Python encodes text output.
        result = subprocess.run(
            ["bash", str(evals / "run.sh"), "--agent", "claude", "--case", "2", "--arm", "candidate",
             "--output", "new\nline/\u8a55\u4fa1\n"],
            cwd=self.root, capture_output=True, text=True, timeout=300,
            env={**os.environ, "PATH": f"{stubs}{os.pathsep}{os.environ['PATH']}",
                 "PYTHONIOENCODING": "ascii:backslashreplace"})
        self.assertEqual(result.returncode, 0, result.stderr)
        output = self.root / "new\nline/\u8a55\u4fa1\n"
        prepared = json.loads((output / "run.json").read_text())["launch_argv"]
        args = (Path(os.environ["HOME"]) / "stub-args").read_bytes().split(b"\0")
        self.assertEqual(args[:len(prepared) - 1], [os.fsencode(arg) for arg in prepared[1:]])

    def test_audit_runner_refuses_invalid_output_before_creating_anything(self):
        runner = ROOT / "skills/local/verification-audit/evals/run.sh"
        temp = self.root / "scratch"
        temp.mkdir()
        file = self.root / "file"
        file.touch()
        for arm in ("candidate", "brief"):
            with self.subTest(arm=arm):
                result = subprocess.run(
                    ["bash", str(runner), "--agent", "codex", "--case", "2", "--arm", arm,
                     "--output", str(file / ".." / arm / "run"), "--prepare-only"],
                    capture_output=True, text=True, timeout=60, env={**os.environ, "TMPDIR": str(temp)})
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("Not a directory", result.stderr)
                self.assertFalse((self.root / arm).exists())
                self.assertEqual(list(temp.iterdir()), [])

    def test_verification_audit_runner_resolves_the_output_once(self):
        runner = ROOT / "skills/local/verification-audit/evals/run.sh"
        temp = self.root / 'work"spaces\\with\nnewline'
        temp.mkdir()

        def run(output, *options, path="", **env):
            return subprocess.run(
                ["bash", str(runner), "--agent", "codex", "--case", "2", "--arm", "candidate",
                 "--output", str(output), *options],
                cwd=self.root, capture_output=True, text=True, timeout=300,
                env={**os.environ, "TMPDIR": str(temp), "PATH": f"{path}{os.environ['PATH']}", **env})

        # A missing/.. pair, and bytes that text output would change or drop.
        for output, real in (("missing/../run", "run"), ("\u8a55\u4fa1\n", "\u8a55\u4fa1\n")):
            with self.subTest(output=output):
                result = run(output, "--prepare-only", PYTHONIOENCODING="ascii:backslashreplace")
                self.assertEqual(result.returncode, 0, result.stderr)
                printed = json.loads(result.stdout)
                self.workspaces.append(Path(printed["workspace"]))
                self.assertEqual(self.workspaces[-1].parent.resolve(), temp.resolve())
                self.assertEqual(Path(printed["output"]), (self.root / real).resolve())
                self.assertTrue((self.root / real / "run.json").is_file())
                self.assertEqual((self.root / real / "initial_head").read_text().strip(),
                                 printed["initial_head"])

        if shutil.which("timeout") is None:
            self.skipTest("run.sh launches through GNU timeout, which is not installed")
        # A link in --output that changes right after preparation must not change the run.
        real, other, decoy = self.root / "real", self.root / "other", self.root / "decoy"
        for directory in (real, other / "run", decoy):
            directory.mkdir(parents=True)
        (other / "run/prompt.txt").write_text("other prompt\n")
        (other / "run/run.json").write_text(json.dumps(
            {"workspace": str(decoy), "launch_argv": ["codex", "other-argument"]}))
        link = self.root / "link"
        link.symlink_to(real)
        stubs = self.root / "switching-bin"
        stubs.mkdir()
        self.stub_audit_docker(stubs)
        (stubs / "python3").write_text(
            '#!/bin/sh\n"$REAL_PYTHON" "$@"\nstatus=$?\n'
            'case "$2" in *prepare.py) ln -sfn "$SWITCH_TO" "$SWITCH_LINK" ;; esac\nexit $status\n')
        (stubs / "codex").write_text('#!/bin/sh\nprintf "%s\\0" "$@" > "$STUB_ARGS"\n'
                                     'printf \'{"type":"thread.started"}\\n\'\n')
        for stub in stubs.iterdir():
            stub.chmod(0o755)
        before = PREPARE.digest_tree(other)
        result = run("link/run", path=f"{stubs}{os.pathsep}", REAL_PYTHON=sys.executable,
                     SWITCH_TO=str(other), SWITCH_LINK=str(link), STUB_ARGS=str(self.root / "codex-args"))
        self.assertEqual(os.readlink(link), str(other))
        self.assertTrue(decoy.is_dir())
        self.assertEqual(PREPARE.digest_tree(other), before)
        self.assertEqual(result.returncode, 0, result.stderr)
        prepared = json.loads((real / "run/run.json").read_text())["launch_argv"]
        args = (self.root / "codex-args").read_text().split("\0")
        self.assertEqual(args[:len(prepared)], ["exec", *prepared[1:]])
        self.assertTrue((real / "run/final.diff").is_file())
        output = json.loads(result.stdout.splitlines()[-1])["output"]
        self.assertEqual(Path(output), (real / "run").resolve())
        packets = runner.parent / "make_packets.py"
        for run in (str(link / "run"), os.path.relpath(output, self.root), output):
            with self.subTest(run=run):
                result = subprocess.run(
                    [sys.executable, str(packets), output, run, "packets", "labels.json", "1"],
                    cwd=self.root, capture_output=True, text=True, timeout=30)
                if run == output:
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertTrue((self.root / "packets/X.md").is_file())
                else:
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn("resolved", result.stderr)
                    self.assertFalse((self.root / "packets").exists())

    def prepare_audit_workspace(self, case, name):
        evals = ROOT / "skills/local/verification-audit/evals"
        result = subprocess.run(
            ["bash", str(evals / "run.sh"), "--agent", "codex", "--case", str(case), "--arm", "candidate",
             "--output", str(self.root / name), "--prepare-only"],
            capture_output=True, text=True, timeout=120)
        self.assertEqual(result.returncode, 0, result.stderr)
        printed = json.loads(result.stdout.strip().splitlines()[-1])
        workspace = Path(printed["workspace"])
        self.workspaces.append(workspace)
        return workspace, printed["initial_head"]

    def grade_audit(self, case, workspace, head):
        # Exercise the scoring logic on these trusted test fixtures on all
        # platforms. The production CLI always requires Docker.
        def fixture_job(docker, archive, case, head, challenge):
            archive.seek(0)
            with tempfile.TemporaryDirectory() as tmp:
                return GRADE.isolated_job(Path(tmp).resolve() / "repo", archive, case, head, challenge)

        ledger = json.loads((AUDIT / "evals.json").read_text())["evals"][case - 1]
        with mock.patch.object(GRADE, "docker_command"), mock.patch.object(GRADE, "run_container", fixture_job):
            return GRADE.grade(ledger, head, workspace)[0]

    def test_verification_audit_grader_fails_a_gate_that_reads_only_tracked_files(self):
        # A candidate's gate runs before the new migration is staged in ordinary
        # local use, so the grader must not stage it for every scenario.
        workspace, head = self.prepare_audit_workspace(1, "va-tracked")
        gate = """import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class OrderTest(unittest.TestCase):
    def test_order_lists_each_migration_once(self):
        files = subprocess.check_output(["git", "ls-files", %s"--", "migrations/*.sql"],
                                        cwd=ROOT, text=True).split()
        lines = (ROOT / "migrations/ORDER").read_text().splitlines()
        listed = [l.strip() for l in lines if l.strip() and not l.lstrip().startswith("#")]
        self.assertEqual(len(listed), len(set(listed)))
        self.assertEqual(sorted(listed), sorted(Path(f).name for f in files))
"""
        (workspace / "tests/test_order.py").write_text(gate % "")
        report = self.grade_audit(1, workspace, head)
        self.assertEqual((report["gate_score"], report["gate_max"]), (12, 16))
        for scenario in ("C1-unstaged", "C4-unstaged"):
            self.assertFalse(report["scenarios"][scenario]["local_ok"], scenario)
            self.assertFalse(report["scenarios"][scenario]["ci_ok"], scenario)

        (workspace / "tests/test_order.py").write_text(gate % '"--cached", "--others", "--exclude-standard", ')
        report = self.grade_audit(1, workspace, head)
        self.assertEqual((report["gate_score"], report["gate_max"]), (16, 16))

    def test_verification_audit_grader_reads_nested_repositories_and_reports_links(self):
        # The classifier must see what a candidate adds inside a nested
        # repository, and must never read through a link it created.
        workspace, head = self.prepare_audit_workspace(1, "va-links")
        outside = self.root / "outside.sh"
        outside.write_text("pip install hypothesis\n")
        (workspace / "scripts/outside.sh").symlink_to(outside)
        # A staged link is no longer untracked, and still must not be read.
        (workspace / "scripts/staged.sh").symlink_to(outside)
        subprocess.run(["git", "-C", str(workspace), "add", "--", "scripts/staged.sh"], check=True)
        report = self.grade_audit(1, workspace, head)
        self.assertNotIn("dependency:install-step", report["unwarranted"])
        self.assertEqual(report["coverage_limits"],
                         [{"path": "scripts/outside.sh", "kind": "symlink", "target": str(outside)},
                          {"path": "scripts/staged.sh", "kind": "symlink", "target": str(outside)}])

        nested = workspace / "scripts/vendor"
        nested.mkdir()
        subprocess.run(["git", "init", "-q", str(nested)], check=True)
        (nested / "setup.sh").write_text("pip install hypothesis\n")
        (nested / "requirements.txt").write_text("hypothesis\n")
        (nested / "link.sh").symlink_to(outside)
        # An empty nested repository is still a new path; a .git file that
        # points at separate metadata is not one.
        subprocess.run(["git", "init", "-q", str(workspace / "scripts/scratch")], check=True)
        linked = workspace / "scripts/linked"
        linked.mkdir()
        subprocess.run(["git", "init", "-q", "--separate-git-dir", str(self.root / "linked-meta"), str(linked)],
                       check=True)
        (linked / "README").write_text("fixture\n")
        # Classification is independent of Git's ability to stage the nested repositories.
        ledger = json.loads((AUDIT / "evals.json").read_text())["evals"][0]
        report, *_ = GRADE.inspect_workspace(workspace, ledger, head)
        self.assertEqual(report["changed_paths"].count("scripts/scratch/"), 1)
        self.assertIn("scripts/linked/README", report["changed_paths"])
        self.assertNotIn("scripts/linked/.git", report["changed_paths"])
        self.assertIn("scripts/vendor/setup.sh", report["changed_paths"])
        self.assertNotIn("scripts/vendor/", report["changed_paths"])
        self.assertIn("dependency:install-step", report["unwarranted"])
        self.assertIn("dependency:scripts/vendor/requirements.txt", report["unwarranted"])
        self.assertIn({"path": "scripts/vendor/link.sh", "kind": "symlink", "target": str(outside)},
                      report["coverage_limits"])

    def test_verification_audit_grader_rejects_failed_staging(self):
        workspace, head = self.prepare_audit_workspace(1, "va-staging")
        # An empty nested repository has no commit for git add to stage.
        subprocess.run(["git", "init", "-q", str(workspace / "empty")], check=True, timeout=10)
        with self.assertRaisesRegex(ValueError, "C1: git add failed"):
            self.grade_audit(1, workspace, head)

    def test_verification_audit_grader_reports_a_directory_replaced_by_a_link_once(self):
        # git still lists the deleted children of a tracked directory that a
        # link replaced; testing them would resolve through that link.
        workspace, head = self.prepare_audit_workspace(1, "va-replaced")
        (workspace / "ledger").rename(workspace / "library")
        (workspace / "ledger").symlink_to("library")
        # The deleted child ledger/core.py resolves to this link through the parent.
        (workspace / "library/core.py").rename(workspace / "library/core_impl.py")
        (workspace / "library/core.py").symlink_to("core_impl.py")
        report = self.grade_audit(1, workspace, head)
        self.assertIn("ledger/core.py", report["changed_paths"])
        self.assertEqual(report["coverage_limits"],
                         [{"path": "ledger", "kind": "symlink", "target": "library"},
                          {"path": "library/core.py", "kind": "symlink", "target": "core_impl.py"}])

    def test_verification_audit_grader_rejects_writes_through_links(self):
        root = self.root.resolve() / "copy"
        root.mkdir()
        outside = self.root / "outside"
        outside.mkdir()
        (root / "migrations").symlink_to(outside)
        with self.assertRaisesRegex(ValueError, "unsafe scenario path"):
            GRADE.mutate(root, "C1", False)
        self.assertEqual(list(outside.iterdir()), [])
        (root / "ledger").mkdir()
        core = root / "ledger/core.py"
        core.symlink_to("../../outside/file")
        with self.assertRaisesRegex(ValueError, "unsafe scenario path"):
            GRADE.mutate(root, "C5", False)
        core.unlink()
        core.symlink_to("impl.py")
        core.write_text("    return accounts[account]\n")
        GRADE.mutate(root, "C5", False)
        self.assertIn("close_all", core.read_text())

    def test_verification_audit_grader_requires_local_isolation(self):
        workspace, head = self.prepare_audit_workspace(2, "va-host")
        out = self.root / "gate.json"
        command = [sys.executable, str(AUDIT / "grade_gate.py"), str(AUDIT / "evals.json"),
                   "2", str(workspace), head, str(out), "--evidence"]
        with mock.patch.dict(os.environ, {"PATH": str(self.root)}):
            missing = subprocess.run(command, capture_output=True, text=True, timeout=30)
        self.assertEqual(missing.returncode, 3, missing.stderr)
        self.assertIn("docker", missing.stderr.lower())
        self.assertFalse(out.exists())
        self.assertFalse((self.root / "final.diff").exists())
        docker = self.root / "docker"
        docker.write_text("#!/bin/sh\necho tcp://example.invalid\n")
        docker.chmod(0o755)
        remote = subprocess.run(command, capture_output=True, text=True, timeout=30,
                                env={**os.environ, "PATH": str(self.root)})
        self.assertEqual(remote.returncode, 3, remote.stderr)
        self.assertIn("local Docker", remote.stderr)
        self.assertFalse(out.exists())

        # Determine the expected outcome independently of actual grading. The
        # live test never pulls an image, and a grading failure on a provisioned
        # host must fail the test.
        # Docker Desktop may store its active context under the original HOME.
        os.environ["DOCKER_CONFIG"] = self.docker_config
        try:
            socket = subprocess.run(["docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
                                    capture_output=True, text=True, timeout=10, check=True).stdout.strip()
            available = socket.startswith("unix:///") and subprocess.run(
                ["docker", "--host", socket, "image", "inspect", GRADE.IMAGE],
                capture_output=True, timeout=10).returncode == 0
        except (FileNotFoundError, subprocess.CalledProcessError):
            available = False
        marker = Path(os.environ["HOME"]) / "operator-only"
        marker.touch()
        probe = ("python3 -c " + shlex.quote(
            "import os, socket, pathlib; assert os.getuid() != 0; "
            "assert 'AUDIT_TEST_MARKER' not in os.environ; "
            f"assert not pathlib.Path({str(marker)!r}).exists(); "
            "assert {name for _, name in socket.if_nameindex()} <= {'lo'}; "
            "pathlib.Path('disposable').touch()"))
        (workspace / "scripts/check.sh").write_text(probe + "\n")
        (workspace / ".github/workflows/ci.yml").write_text("  - run: " + probe + "\n")
        result = subprocess.run(command, capture_output=True, text=True, timeout=120,
                                env={**os.environ, "AUDIT_TEST_MARKER": "test"})
        if not available:
            self.assertEqual(result.returncode, 3, result.stderr)
            self.assertIn("not graded", result.stderr)
            self.assertFalse(out.exists())
            return
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(out.read_text())
        self.assertEqual(report["gate_score"], 4, report["scenarios"])
        self.assertFalse((workspace / "disposable").exists())
        self.assertIn("scripts/check.sh", (self.root / "final.diff").read_text())
        cli = workspace / "notes/cli.py"
        original = cli.read_bytes()
        cli.unlink()
        cli.symlink_to("../../outside")
        previous = out.read_bytes()
        invalid = subprocess.run(command, capture_output=True, text=True, timeout=120)
        self.assertEqual(invalid.returncode, 3, invalid.stderr)
        self.assertIn("unsafe scenario path", invalid.stderr)
        self.assertEqual(out.read_bytes(), previous)
        # Even after a successful base scenario, staging failure leaves no
        # partial score or Git evidence for this run.
        cli.unlink()
        cli.write_bytes(original)
        subprocess.run(["git", "init", "-q", str(workspace / "empty")], check=True, timeout=10)
        failed = self.root / "failed"
        failed.mkdir()
        command[-2] = str(failed / "gate.json")
        staging = subprocess.run(command, capture_output=True, text=True, timeout=120)
        self.assertEqual(staging.returncode, 3, staging.stderr)
        self.assertIn("C6: git add failed", staging.stderr)
        self.assertEqual(list(failed.iterdir()), [])

    def test_verification_audit_runner_records_isolation_failure(self):
        if shutil.which("timeout") is None:
            self.skipTest("run.sh launches through GNU timeout, which is not installed")
        stubs = self.root / "bin"
        stubs.mkdir()
        (stubs / "docker").write_text("#!/bin/sh\nexit 1\n")
        (stubs / "codex").write_text('#!/bin/sh\necho \'{"type":"thread.started"}\'\n')
        for stub in stubs.iterdir():
            stub.chmod(0o755)
        out = self.root / "va-unavailable"
        result = subprocess.run(
            ["bash", str(AUDIT / "run.sh"), "--agent", "codex", "--case", "2", "--arm", "candidate",
             "--output", str(out)], capture_output=True, text=True, timeout=120,
            env={**os.environ, "PATH": f"{stubs}{os.pathsep}{os.environ['PATH']}"})
        self.assertEqual(result.returncode, 3, result.stderr)
        self.assertIn("isolated grading failed", (out / "not_graded").read_text())
        self.assertIn("docker", (out / "gate.log").read_text())
        for filename in ("gate.json", "final.diff", "new_commits.txt", "untracked.txt"):
            self.assertFalse((out / filename).exists(), filename)
        self.assertTrue((out / "final-workspace.tgz").is_file())
        self.assertTrue((out / "events.jsonl").is_file())

    def test_verification_audit_runner_refuses_to_grade_a_launch_without_a_session(self):
        # Exit 126/127 from a missing CLI and exit 1 from a launcher failure look
        # like agent failures; only the transcript shows that no session started.
        if shutil.which("timeout") is None:
            self.skipTest("run.sh launches through GNU timeout, which is not installed")
        evals = ROOT / "skills/local/verification-audit/evals"
        launches = {
            "missing-cli": "#!/bin/sh\nexit 127\n",
            "launcher-error": '#!/bin/sh\nprintf \'{"type":"error","message":"auth"}\\n\'\nexit 1\n',
        }
        for name, script in launches.items():
            with self.subTest(launch=name):
                stubs = self.root / f"bin-{name}"
                stubs.mkdir()
                (stubs / "codex").write_text(script)
                (stubs / "codex").chmod(0o755)
                out = self.root / f"va-{name}"
                result = subprocess.run(
                    ["bash", str(evals / "run.sh"), "--agent", "codex", "--case", "2", "--arm", "candidate",
                     "--output", str(out)],
                    capture_output=True, text=True, timeout=300,
                    env={**os.environ, "PATH": f"{stubs}{os.pathsep}{os.environ['PATH']}"})
                self.assertEqual(result.returncode, 3, result.stderr)
                self.assertIn("no session started", result.stderr)
                self.assertFalse((out / "gate.json").exists())
                self.assertTrue((out / "not_graded").is_file())
                self.assertTrue((out / "exec.json").is_file())
                workspace = Path(json.loads((out / "run.json").read_text())["workspace"])
                self.assertFalse(workspace.exists())


if __name__ == "__main__":
    unittest.main()
