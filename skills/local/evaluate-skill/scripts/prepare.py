#!/usr/bin/env python3
"""Prepare one isolated candidate workspace for the evaluate-skill workflow."""

import argparse
import hashlib
import json
import os
from pathlib import Path, PureWindowsPath
import re
import shutil
import stat
import sys
import tempfile
import tomllib
from urllib.parse import unquote

# Runner features that would let a candidate reach the runner's own hooks,
# plugins, apps, or memories; MCP servers are disabled by name below.
CODEX_DISABLED_FEATURES = ("hooks", "memories", "plugins", "apps")
PATH_END = r"""\s`'"<>()\[\]{}|*"""
PATH_TAIL = rf"[^{PATH_END}]*"
PATH_START = r"(?<![\w./~%-])"
PATH_SEPARATOR = r"(?:/|%2[fF])"
PATH_COMPONENT = rf"(?:[^/{PATH_END}#?:\\%]|%(?!2[fF]))+"
LINK_SPACE = r"[ \t]*(?:\r?\n[ \t>]*)?"
RELATIVE_PATH = re.compile(
    # Consume the root of an absolute or home path, with any key= before it, so
    # the bare-path branch below cannot start at that key or ~.
    rf"{PATH_START}(?:[\w-]+\s*=\s*)?(?:{PATH_SEPARATOR}|~"
    # Capture dot-prefixed paths and parent paths with an anchor or query.
    rf"|((?:\.\.?{PATH_SEPARATOR}|\.\.[#?]){PATH_TAIL}))"
    # Bare paths with a parent segment, keeping the prefix for normalization.
    rf"|(?<![^{PATH_END}])((?:{PATH_COMPONENT}{PATH_SEPARATOR}+)+\.\."
    rf"(?={PATH_SEPARATOR}|[{PATH_END}#?,;:!]|$){PATH_TAIL})"
    # Match standalone parent destinations, including escaped reference labels.
    rf"|(?:\]\(|\[(?:\\[^\r\n]|[^\\\[\]\r\n])+\]:){LINK_SPACE}<?"
    r"""(\.\.)(?=$|[\s>"')])"""
)
# Plain ./ and ../ detection, scanned on its own so that the branches above
# cannot hide such a path by consuming the text around it.
DOT_PREFIXED_PATH = re.compile(r"(?<![\w./~%-])\.\.?/[^\s`'\"<>()\[\]{}|*]*")
# Parents with an anchor or query such as ..#index, in a scan of their own so
# that neither this match nor another can consume and hide the other's path.
ANCHORED_PARENT = re.compile(r"(?<![\w./~%-])\.\.[#?][^\s`'\"<>()\[\]{}|*]*")
HTML_TAG = re.compile(r"""<[A-Za-z][\w:.-]*(?=\s)((?:[^<>"']|"[^"]*"|'[^']*')*)>""")
HTML_ATTRIBUTE = re.compile(r"""\s+([^\s=/"'<>]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'<>]+))?""")
HTML_PATH_ATTRIBUTES = {
    "action", "archive", "background", "cite", "classid", "codebase", "data",
    "formaction", "href", "icon", "longdesc", "manifest", "ping", "poster",
    "profile", "src", "srcset", "usemap", "xlink:href",
}
ignore_guidance_entries = shutil.ignore_patterns("evals", "__pycache__")
# A bare relative path through a part the guidance copy skips, such as evals/x.
BARE_IGNORED_PATH = re.compile(
    r"(?<![\w./~%:-])(?:[\w.-]+/)*(?i:evals|__pycache__)/[^\s`'\"<>()\[\]{}|*]*")
BARE_KEY = re.compile(r"[A-Za-z0-9_-]+")
# Tools a Claude candidate can read files with; each needs its own deny rule.
CLAUDE_READ_TOOLS = ("Read", "Grep", "Glob")
# Tools whose rule argument is a path; there a single leading / is relative to
# the settings file. Other tools, such as Bash, take no path argument.
PATH_RULE_TOOLS = ("Read", "Edit", "Write", "MultiEdit", "NotebookEdit", "NotebookRead",
                   "Grep", "Glob", "LS")
# The settings keys the launch settings accept. Any other key, such as env,
# hooks, sandbox.excludedCommands, or sandbox.filesystem.allowRead, could move a
# directory or reopen what the added denies close, and is refused, not modelled.
SETTINGS_KEYS = ("permissions", "sandbox")
PERMISSIONS_KEYS = ("allow", "deny", "ask", "defaultMode")
SANDBOX_KEYS = ("enabled", "failIfUnavailable", "allowUnsandboxedCommands",
                "autoAllowBashIfSandboxed", "filesystem", "network")
# sandbox.filesystem keys that only take access away.
SANDBOX_RESTRICTING_KEYS = ("denyRead", "denyWrite")
NETWORK_KEYS = ("allowedDomains", "deniedDomains")
# Characters with a meaning in permission rule patterns.
RULE_SPECIAL = re.compile(r"[*?\[\]{}()\\\n]")
# Variables that decide where the Claude, GitHub CLI, and Azure CLI configuration
# lives; the launch must keep them as prepared.
CONFIG_ENVIRONMENT = ("HOME", "CLAUDE_CONFIG_DIR", "GH_CONFIG_DIR", "XDG_CONFIG_HOME",
                      "AppData", "AZURE_CONFIG_DIR")


def claude_provider_overrides(environ):
    """Known authentication, provider and endpoint selectors. Drop other names silently."""
    selectors = {
        "ANTHROPIC_FOUNDRY_RESOURCE", "ANTHROPIC_GOOGLE_CLOUD_PROJECT", "ANTHROPIC_VERTEX_PROJECT_ID",
        "ANTHROPIC_BEDROCK_REGION_PREFIX", "CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR",
        "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY",
        "CLAUDE_CODE_USE_MANTLE", "CLAUDE_CODE_USE_ANTHROPIC_AWS", "CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD",
        "CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST",
    }
    return sorted(name for name in environ if name in selectors
                  or name.startswith("CLAUDE_CODE_OAUTH_TOKEN")
                  or (name.startswith("ANTHROPIC_") and name.endswith(("_API_KEY", "_AUTH_TOKEN", "_BASE_URL"))))


def check_claude_provider():
    # Silently dropping overrides could switch providers or accounts.
    if overrides := claude_provider_overrides(os.environ):
        raise ValueError(f"Claude launch refused: unset {', '.join(overrides)} "
                         "and use the intended signed-in profile")


def claude_launch_environment(run, tmpdir=None, staged=None):
    """Build the entire child environment. Only the coordinator supplies suite values."""
    check_claude_provider()
    if run["claude_config_check"]["environment"] != {k: os.environ.get(k) for k in CONFIG_ENVIRONMENT}:
        raise ValueError("Claude launch refused: configuration environment changed since preparation")
    keep = (*CONFIG_ENVIRONMENT, "PATH", "LANG", "LC_ALL", "LC_CTYPE", "TERM", "SystemRoot")
    if sys.platform == "darwin":
        keep += ("USER",)  # Claude looks up the signed-in account in Keychain.
    env = {name: os.environ[name] for name in keep if name in os.environ}
    if tmpdir is not None:
        env["CLAUDE_CODE_TMPDIR"] = os.fspath(tmpdir)
    if staged is not None:
        env.update(PATH=staged["PATH"], GH_SNAPSHOT_LOG=staged["GH_SNAPSHOT_LOG"])
    return env


def digest_tree(root):
    return {
        str(path.relative_to(root)): hashlib.sha256(path.read_bytes()).hexdigest()
        for path in sorted(root.rglob("*"))
        if path.is_file()
    }


def fixture_path(suite_dir, value):
    path = suite_dir / value
    if not path.resolve().is_relative_to(suite_dir.resolve()) or not path.is_dir():
        raise ValueError(f"Fixture must be a directory inside the suite: {value}")
    if path.is_symlink() or any(p.is_symlink() for p in path.rglob("*")):
        raise ValueError(f"Fixture must not contain symlinks: {value}")
    return path


def codex_launch(workspace, skill, name):
    config_root = Path(os.environ.get("CODEX_HOME", Path.home() / ".codex"))
    config_file = config_root / "config.toml"
    config = tomllib.loads(config_file.read_text()) if config_file.is_file() else {}
    overrides = list(config.get("skills", {}).get("config", []))
    locations = [skill, Path.home() / ".agents/skills" / name,
                 config_root / "skills" / name]
    targets = {str(path) for folder in locations for path in (folder, folder / "SKILL.md")}
    overrides = [entry for entry in overrides if entry["path"] not in targets]
    overrides.extend({"path": path, "enabled": False} for path in sorted(targets))
    encoded = ", ".join(
        "{path=" + json.dumps(entry["path"]) + ",enabled="
        + str(entry.get("enabled", True)).lower() + "}"
        for entry in overrides
    )
    argv = ["codex", "--cd", str(workspace), "-c", f"skills.config=[{encoded}]"]
    for feature in CODEX_DISABLED_FEATURES:
        argv += ["--disable", feature]
    # `-c mcp_servers={}` leaves configured servers running, so each is disabled by name.
    for server in sorted(config.get("mcp_servers", {})):
        if not BARE_KEY.fullmatch(server):
            raise ValueError(f"Cannot disable MCP server with a non-bare name: {server!r}")
        argv += ["-c", f"mcp_servers.{server}.enabled=false"]
    return argv


def resolve_config_path(joined, *, file=False):
    """Resolve links in a path without .. components and tolerate only a missing
    tail. Raise OSError or ValueError for anything else."""
    path = existing = Path(joined)
    try:
        os.stat(path)
    except FileNotFoundError:
        # A dangling link exists itself, so strict resolution raises for it below.
        existing = next(part for part in (path, *path.parents) if os.path.lexists(part))
    real = os.path.realpath(existing, strict=True)
    if file and existing == path:
        if not os.path.isfile(real):
            raise ValueError(f"{real} is not a file")
    elif not os.path.isdir(real):
        raise ValueError(f"{real} is not a directory")
    return os.path.normpath(os.path.join(real, path.relative_to(existing)))


def config_directories(environ):
    """Resolve each CLI's configuration directory from the environment alone, the
    way the CLI does, without opening anything in it and without raising. A
    directory that cannot be determined has no path and names the problem."""
    get = environ.get
    home = get("HOME")

    def from_home(*suffix):
        # Claude (Node's homedir) and gh (Go's UserHomeDir) have no usable default
        # without a non-empty HOME; the account lookup that may follow is not modelled.
        if home is None:
            return None, "HOME is not set"
        if not home:
            return None, "HOME is empty"
        return os.path.join(home, *suffix), None

    def azure_default():
        # The Azure CLI uses expanduser("~/.azure"): an empty HOME gives /.azure,
        # and an unset one falls back to an account lookup, which is not modelled.
        if home is None:
            return None, "HOME is not set"
        return os.path.join(home, ".azure") if home else "/.azure", None

    choices = {"claude": [], "gh": [], "az": []}
    claude = get("CLAUDE_CONFIG_DIR")
    if claude is not None:
        choices["claude"].append(("CLAUDE_CONFIG_DIR", claude, *(
            (claude, None) if claude else (None, "CLAUDE_CONFIG_DIR is empty"))))
    choices["claude"].append(("default", None, *from_home(".claude")))
    for variable, suffix in (("GH_CONFIG_DIR", []), ("XDG_CONFIG_HOME", ["gh"])):
        if get(variable):
            choices["gh"].append((variable, get(variable), os.path.join(get(variable), *suffix), None))
    if os.name == "nt" and get("AppData"):
        choices["gh"].append(("AppData", get("AppData"), os.path.join(get("AppData"), "GitHub CLI"), None))
    choices["gh"].append(("default", None, *from_home(".config", "gh")))
    if get("AZURE_CONFIG_DIR"):
        choices["az"].append(("AZURE_CONFIG_DIR", get("AZURE_CONFIG_DIR"), get("AZURE_CONFIG_DIR"), None))
    choices["az"].append(("default", None, *azure_default()))

    directories = []
    for name, options in choices.items():
        source, value, joined, problem = options[0]
        entry = {"name": name, "source": source, "value": value,
                 "path": None, "realpath": None, "problem": problem}
        if problem is None and not os.path.isabs(joined):
            entry["problem"] = f"{joined!r} from {source} is not an absolute path"
        elif problem is None and ".." in Path(joined).parts:
            # The system follows links before .. and a CLI may drop the pair as text,
            # so such a path can name two directories.
            entry["problem"] = f"{joined!r} from {source} has a .. component; set the path without .."
        elif problem is None and RULE_SPECIAL.search(joined):
            entry["problem"] = f"{joined!r} from {source} has a character that permission rules treat specially"
        elif problem is None:
            try:
                entry["path"], entry["realpath"] = os.path.normpath(joined), resolve_config_path(joined)
            except (OSError, ValueError) as error:
                entry["path"] = entry["realpath"] = None
                entry["problem"] = f"{joined!r} from {source} cannot be resolved: {error}"
            else:
                if RULE_SPECIAL.search(entry["realpath"]):
                    entry["problem"] = (f"{joined!r} from {source} resolves to {entry['realpath']!r}, which "
                                        "has a character that permission rules treat specially")
                    entry["path"] = entry["realpath"] = None
        directories.append(entry)
    return directories


def unmodelled_constructs(settings):
    """Settings the launch copy cannot keep safe without modelling Claude's
    semantics: read or write exceptions, a sandbox that can step aside, and paths
    whose base is the settings file, which the copy moves."""
    found = []
    if not isinstance(settings, dict) or not isinstance(settings.get("permissions", {}), dict) \
            or not isinstance(settings.get("sandbox"), dict):
        return ["settings must be an object with a sandbox object"]
    for prefix, value, keys in (("", settings, SETTINGS_KEYS),
                                ("permissions.", settings.get("permissions", {}), PERMISSIONS_KEYS),
                                ("sandbox.", settings["sandbox"], SANDBOX_KEYS)):
        found += [f"{prefix}{key} is not supported" for key in value if key not in keys]
    sandbox = settings["sandbox"]
    # Compared by identity: JSON 1 and 0 equal True and False in Python.
    if sandbox.get("enabled") is not True or sandbox.get("failIfUnavailable") is not True \
            or sandbox.get("allowUnsandboxedCommands") is not False:
        found.append("the sandbox must be enabled, fail if unavailable, and allow no unsandboxed commands")
    if not isinstance(sandbox.get("autoAllowBashIfSandboxed", False), bool):
        found.append("sandbox.autoAllowBashIfSandboxed must be true or false")
    network = sandbox.get("network", {})
    if not isinstance(network, dict) or not all(
            key in NETWORK_KEYS and isinstance(domains, list) and all(isinstance(name, str) for name in domains)
            for key, domains in network.items()):
        found.append("sandbox.network accepts only " + " and ".join(NETWORK_KEYS) + ", each a list of strings")
    if not isinstance(settings.get("permissions", {}).get("defaultMode", ""), str):
        found.append("permissions.defaultMode must be a string")
    filesystem = sandbox.get("filesystem", {})
    for key, paths in (filesystem.items() if isinstance(filesystem, dict) else [("filesystem", None)]):
        if key not in SANDBOX_RESTRICTING_KEYS or not isinstance(paths, list):
            found.append(f"sandbox.filesystem.{key} is not supported")
            continue
        found += [f"sandbox.filesystem.{key} {path} may be relative to the settings file"
                  for path in paths if not (isinstance(path, str) and (path == "~" or path.startswith(("~/", "//"))))]
    for kind in ("allow", "deny", "ask"):
        rules = settings.get("permissions", {}).get(kind, [])
        if not isinstance(rules, list):
            found.append(f"permissions.{kind} must be a list")
            continue
        for rule in rules:
            if not isinstance(rule, str):
                found.append(f"permissions.{kind} {rule!r} must be a string")
                continue
            match = re.fullmatch(r"(\w+)\((.*)\)", rule)
            if match and match[1] in PATH_RULE_TOOLS and match[2].startswith("/") \
                    and not match[2].startswith("//"):
                found.append(f"permissions.{kind} {rule} may be relative to the settings file")
    return found


def under(path, root):
    return path == root or path.startswith(root.rstrip(os.sep) + os.sep)


def checked_settings_file(evals_dir, declared, directories):
    """Return the declared settings file after checking, without reading it, that
    it lies inside the suite's evals directory and outside every configuration
    directory."""
    def refuse(why):
        raise ValueError(f"Claude launch refused: claude_settings {declared!r} {why}")
    if not isinstance(declared, str) or not declared or os.path.isabs(declared) \
            or PureWindowsPath(declared).anchor:
        refuse("must be a path relative to the suite's evals directory")
    if ".." in re.split(r"[\\/]", declared):
        refuse("must not contain a .. component")
    evals_real = os.path.realpath(evals_dir)
    joined = os.path.join(evals_dir, declared)
    real = os.path.realpath(joined)
    if real == evals_real or not under(real, evals_real):
        refuse(f"resolves to {real}, outside the suite's evals directory {evals_real}")
    for entry in directories:
        for root in dict.fromkeys((entry["path"], entry["realpath"])):
            if any(under(path, root) for path in (os.path.normpath(joined), real)):
                refuse(f"lies inside the {entry['name']} configuration directory {root}")
    if not os.path.isfile(real):
        refuse(f"is not a file: {real}")
    # Two spellings can name one directory, as on a case-insensitive volume, so
    # compare what the file system says is the same, still without opening it.
    lineage = [os.stat(path) for path in (real, *Path(real).parents)]
    for entry in directories:
        for root in dict.fromkeys((entry["path"], entry["realpath"])):
            try:
                config = os.stat(root)
            except FileNotFoundError:
                continue
            if any(os.path.samestat(config, part) for part in lineage):
                refuse(f"lies inside the {entry['name']} configuration directory {root}")
    return Path(real)


def claude_launch_settings(environ, evals_dir=None, declared=None):
    """Build the settings a Claude candidate launches with: the suite's declared
    settings plus read denies for every resolved Claude, GitHub CLI, and Azure
    CLI configuration directory and .claude.json, as named and with links resolved. Raise
    ValueError when they cannot be built safely. Return the record for run.json
    and the bytes to launch with, or None when the suite declares no settings."""
    directories = config_directories(environ)
    record = {
        "status": "uncovered", "reason": "the suite declares no claude_settings",
        "settings": None, "settings_source": None, "settings_sha256": None, "added": None,
        "environment": {key: environ.get(key) for key in CONFIG_ENVIRONMENT},
        "directories": directories,
    }
    if declared is None:
        return record, None
    unresolved = [f"{entry['name']}: {entry['problem']}" for entry in directories if entry["problem"]]
    if unresolved:
        raise ValueError("Claude launch refused: cannot determine these configuration "
                         "directories: " + "; ".join(unresolved))
    # The default file sits beside ~/.claude. A custom profile can also
    # link its file outside the directory. Check identity before opening
    # even the suite's own settings, in case they alias that file.
    config = {"name": ".claude.json",
              "path": os.path.normpath(os.path.join(
                  environ.get("CLAUDE_CONFIG_DIR") or environ["HOME"], ".claude.json"))}
    try:
        config["realpath"] = resolve_config_path(config["path"], file=True)
    except (OSError, ValueError) as error:
        raise ValueError(f"Claude launch refused: cannot resolve .claude.json: {error}") from error
    if RULE_SPECIAL.search(config["realpath"]):
        raise ValueError("Claude launch refused: .claude.json resolves to a permission pattern")
    source = checked_settings_file(evals_dir, declared, [*directories, config])
    settings = json.loads(source.read_bytes())
    unsupported = unmodelled_constructs(settings)
    if unsupported:
        raise ValueError(f"Claude launch refused: {source} has settings the launch cannot "
                         "keep safe: " + "; ".join(unsupported))
    roots = list(dict.fromkeys(path for entry in directories
                               for path in (entry["path"], entry["realpath"])))
    # A leading // is absolute in permission rules and in sandbox paths alike.
    denies = [f"{tool}(/{root}{tail})" for root in roots
              for tool in CLAUDE_READ_TOOLS for tail in ("", "/**")]
    files = list(dict.fromkeys((config["path"], config["realpath"])))
    denies.extend(f"{tool}(/{path})" for path in files for tool in CLAUDE_READ_TOOLS)
    deny_read = [f"/{root}" for root in roots + files]
    permissions = settings.setdefault("permissions", {})
    permissions["deny"] = [*permissions.get("deny", []), *denies]
    filesystem = settings["sandbox"].setdefault("filesystem", {})
    filesystem["denyRead"] = [*filesystem.get("denyRead", []), *deny_read]
    data = (json.dumps(settings, indent=2) + "\n").encode()
    return {**record, "status": "added", "reason": None, "settings_source": str(source),
            "settings_sha256": hashlib.sha256(data).hexdigest(),
            "added": {"permissions.deny": denies, "sandbox.filesystem.denyRead": deny_read}}, data


def path_text(text):
    """Drop an anchor or query and trailing punctuation, keeping a final . or .. element."""
    path = re.split(r"[#?]", text, maxsplit=1)[0]
    last = re.split(PATH_SEPARATOR, path)[-1]
    while last and last[-1] in ".,;:!" and unquote(last) not in (".", ".."):
        last = last[:-1]
        path = path[:-1]
    return path


def relative_paths(content):
    for match in RELATIVE_PATH.finditer(content):
        prefixed, bare, standalone = match.groups()
        if path := prefixed or bare or standalone:
            yield path
    yield from DOT_PREFIXED_PATH.findall(content)
    yield from ANCHORED_PARENT.findall(content)

    for attributes in HTML_TAG.findall(content):
        for name, value in HTML_ATTRIBUTE.findall(attributes):
            if name.lower() in HTML_PATH_ATTRIBUTES and value in ("..", '".."', "'..'"):
                yield ".."


def unsupplied_links(supplied, canonical_root=None):
    """Return relative path references in the supplied guidance to sibling skill
    content that the guidance copy does not contain. A sibling exists when it is
    in the supplied skills' root or, for a snapshot, the suite's canonical root."""
    names = {source.name for source in supplied}
    root = supplied[0].parent
    roots = {root, canonical_root or root}
    missing = set()
    # Finish checking the supplied trees before reading any guidance.
    for page in sorted(page for source in supplied for page in guidance_pages(source)):
        content = page.read_text()
        # Only an existing bare path counts, so prose and examples do not.
        for text in BARE_IGNORED_PATH.findall(content):
            path = Path(path_text(text))
            if ignore_guidance_entries(None, path.parts) and (page.parent / path).exists():
                missing.add(f"{page.relative_to(root)} -> {text}")
        for text in relative_paths(content):
            path = unquote(path_text(text))
            resolved = Path(os.path.normpath(page.parent / path))
            if not resolved.is_relative_to(root):
                continue
            parts = resolved.relative_to(root).parts
            # Paths into no existing skill directory are examples, not references.
            if parts and parts[0] not in names and not any((r / parts[0]).is_dir() for r in roots):
                continue
            # The skills root itself, another skill, or a path the copy skips is not supplied.
            if not parts or parts[0] not in names or ignore_guidance_entries(None, parts[1:]):
                missing.add(f"{page.relative_to(root)} -> {text}")
    return sorted(missing)


def reject_guidance_symlink(path):
    if path.is_symlink():
        raise ValueError(f"Supplied guidance must not contain a symbolic link: {str(path)!r}")


def guidance_pages(directory):
    entries = list(directory.iterdir())
    ignored = ignore_guidance_entries(directory, [entry.name for entry in entries])
    for entry in entries:
        if entry.name in ignored:
            continue
        reject_guidance_symlink(entry)
        if entry.is_dir():
            yield from guidance_pages(entry)
        elif entry.match("*.md"):
            yield entry


def resolve_output(output):
    """Like realpath(strict=ALLOW_MISSING), including on Python 3.11.

    Check each existing component before consuming a following '..'. Ordinary
    non-strict resolution would silently collapse file/../run to run.
    """
    path = Path.cwd() / output
    resolved = Path(os.path.realpath(path.anchor))
    pending = list(reversed(path.parts[1:]))
    links = 0
    while pending:
        part = pending.pop()
        if part == "..":
            resolved = resolved.parent
            continue
        entry = resolved / part
        try:
            mode = entry.lstat().st_mode
        except FileNotFoundError:
            resolved = entry
            continue
        if stat.S_ISLNK(mode):
            links += 1
            if links > 40:  # Bound cycles as Linux path lookup does.
                raise ValueError("Too many symbolic links in output path")
            target = entry.readlink()
            if target.is_absolute():
                resolved = Path(os.path.realpath(target.anchor))
                target = target.relative_to(target.anchor)
            pending.extend(reversed(target.parts))
        elif pending and not stat.S_ISDIR(mode):
            raise NotADirectoryError(f"Not a directory: {entry}")
        else:
            resolved = entry
    return resolved


def prepare(suite_path, case_id, agent, variant, output, skill_source=None, *, supporting_skills=None):
    return prepare_resolved(suite_path, case_id, agent, variant, resolve_output(output),
                            skill_source, supporting_skills=supporting_skills)


def prepare_resolved(suite_path, case_id, agent, variant, output, skill_source=None, *, supporting_skills=None):
    if variant == "with-skill":
        reject_guidance_symlink(skill_source or suite_path.absolute().parent.parent)
    suite_path = suite_path.resolve()
    suite = json.loads(suite_path.read_text())
    case = next((item for item in suite["evals"] if item["id"] == case_id), None)
    if case is None:
        raise ValueError(f"Unknown case: {case_id}")
    skill = (skill_source or suite_path.parent.parent).resolve()
    sources = [fixture_path(suite_path.parent, case["fixture"])]
    if case.get("overlay"):
        sources.append(fixture_path(suite_path.parent, case["overlay"]))
    if supporting_skills is None:
        supporting_skills = suite.get("supporting_skills", [])
        supporting_input = "supporting_skills"
    else:
        if skill_source is None:
            raise ValueError("--supporting-skills requires --skill-source")
        supporting_input = "--supporting-skills"
        names = {skill.name}
        for name in supporting_skills:
            if not name or name == ".." or PureWindowsPath(name).name != name:
                raise ValueError(f"Supporting skill must be a sibling directory name: {name!r}")
            if name in names:
                raise ValueError(f"Repeated skill name in --supporting-skills: {name!r}")
            names.add(name)
    supporting = [skill.parent / name for name in supporting_skills]
    for source in supporting:
        if source.parent != skill.parent:
            raise ValueError(f"Missing sibling supporting skill: {source}")
    for source in [skill, *supporting]:
        if variant == "with-skill":
            reject_guidance_symlink(source)
            reject_guidance_symlink(source / "SKILL.md")
        if not (source / "SKILL.md").is_file():
            if source == skill:
                raise ValueError(f"Missing SKILL.md: {source}")
            raise ValueError(f"Missing sibling supporting skill: {source}")
    if variant == "with-skill":
        missing = unsupplied_links([skill, *supporting], suite_path.parent.parent.parent)
        if missing:
            raise ValueError("Supplied guidance refers to sibling skill content it does not "
                             f"contain; add those skills to {supporting_input}: " + "; ".join(missing))
    launch_settings = None
    if agent == "claude":
        check_claude_provider()
        declared = suite.get("execution", {}).get("agents", {}).get("claude", {})
        # Before any workspace exists, so a refused launch leaves nothing behind.
        config_check, launch_settings = claude_launch_settings(
            os.environ, suite_path.parent, declared.get("claude_settings"))

    # New parents get no group or other write whatever the umask: through a writable
    # parent another user could replace the run.
    for parent in reversed(output.parents):
        parent.mkdir(mode=0o755, exist_ok=True)
    # Private: run.json names the configuration directories.
    output.mkdir(mode=0o700, exist_ok=False)
    # Candidate paths carry neither treatment labels nor the judging rubric.
    workspace = Path(tempfile.mkdtemp(prefix="workspace-"))
    try:
        for source in sources:
            shutil.copytree(source, workspace, dirs_exist_ok=True)
        canonical = workspace / ".agents/skills"
        if canonical.is_dir():
            claude_skills = workspace / ".claude/skills"
            claude_skills.mkdir(parents=True, exist_ok=True)
            for target in canonical.iterdir():
                (claude_skills / target.name).symlink_to(
                    Path("../../.agents/skills") / target.name, target_is_directory=True
                )
        initial_files = digest_tree(workspace)
        prompt = case["prompt"] + "\nWork only in this project. Retain evidence and report its location.\n"
        guidance_files = {}
        if variant == "with-skill":
            guidance = workspace / ".guidance/skills"
            for source in [skill, *supporting]:
                shutil.copytree(
                    source, guidance / source.name,
                    ignore=ignore_guidance_entries,
                )
            guidance_files = digest_tree(guidance)
            prompt = (
                f"Use the {suite['skill_name']} skill at "
                f".guidance/skills/{skill.name}/SKILL.md for this task.\n\n" + prompt
            )
        (output / "prompt.txt").write_text(prompt)

        # Both variants suppress the installed target; treatment is supplied above.
        # Both also drop the runner's hooks, plugins, memories, and MCP servers.
        name = suite["skill_name"]
        if agent == "codex":
            argv = codex_launch(workspace, skill, name)
        else:
            argv = ["claude", "--disable-slash-commands", "--safe-mode"]
            # The launch reads the settings built above from a read-only file, so a
            # later edit of the suite's file cannot change them.
            if launch_settings is not None:
                copy = Path(tempfile.mkdtemp(prefix="claude-launch-", dir=output)) / "claude-settings.json"
                descriptor = os.open(copy, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o400)
                with os.fdopen(descriptor, "wb") as handle:
                    handle.write(launch_settings)
                config_check["settings"] = str(copy)
                argv += ["--settings", str(copy)]
        metadata = {
            "agent": agent, "variant": variant, "case_id": case_id,
            "suite": str(suite_path), "workspace": str(workspace), "output": str(output),
            "prompt_file": str(output / "prompt.txt"), "launch_argv": argv,
            "skill_sha256": hashlib.sha256((skill / "SKILL.md").read_bytes()).hexdigest(),
            "guidance_files": guidance_files,
            "initial_files": initial_files,
            "status": "prepared", "model": None, "total_tokens": None,
            "total_duration_seconds": None,
        }
        if agent == "claude":
            metadata["claude_config_check"] = config_check
        (output / "run.json").write_text(json.dumps(metadata, indent=2) + "\n")
    except BaseException:
        shutil.rmtree(workspace)
        raise
    return metadata


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--suite", type=Path, required=True)
    parser.add_argument("--case", type=int, required=True)
    parser.add_argument("--agent", choices=("codex", "claude"), required=True)
    parser.add_argument("--variant", choices=("with-skill", "without-skill"), required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--skill-source", type=Path, help="Optional old-version snapshot")
    parser.add_argument(
        "--supporting-skills", nargs="*", metavar="NAME",
        help="Replace the suite's supporting skill names for --skill-source",
    )
    args = parser.parse_args()
    try:
        result = prepare(args.suite, args.case, args.agent, args.variant,
                         args.output, args.skill_source, supporting_skills=args.supporting_skills)
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
