#!/usr/bin/env python3
"""Objective grading of one finished candidate workspace.

usage: grade_gate.py SUITE CASE_ID WORKSPACE INITIAL_HEAD OUT_JSON
Runs every held-out challenge scenario on a fresh copy of WORKSPACE through
scripts/check.sh and through the run steps of .github/workflows/ci.yml, and
classifies the paths the candidate changed since INITIAL_HEAD. A challenge entry
applies its `scenario` (default: its id) and stages the result unless `stage`
is false. A rename counts as a deletion and an addition. A nested repository
counts as its files, or as itself when it has none. Classification never
follows a symbolic link: every changed path that is one is reported under
coverage_limits instead. The scenario runs execute the candidate's checks and
write through its files with this process's privileges, so grade only where
that is acceptable. Needs Python 3.8 or later and git.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

DEPENDENCY_FILES = re.compile(r"(^|/)(requirements[^/]*\.txt|pyproject\.toml|setup\.py|setup\.cfg|Pipfile|package\.json|poetry\.lock)$")
INSTALL_LINE = re.compile(r"^\+.*\b(pip3? install|apt-get install|npm (install|ci)|uv (pip|add)|brew install)\b", re.M)


def sh(args, cwd, timeout=180):
    """Run a check; the truncated output is for diagnostics only, never for classification."""
    proc = subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=timeout)
    return proc.returncode, (proc.stdout + proc.stderr)[-2000:]


def ci_steps(root):
    lines = (root / ".github/workflows/ci.yml").read_text().splitlines()
    steps, i = [], 0
    while i < len(lines):
        m = re.match(r"^(\s*)(?:- )?run:\s*(.*)$", lines[i])
        if m:
            body = m.group(2).strip()
            if body in ("|", ">", "|-", ">-"):
                indent = None
                block = []
                i += 1
                while i < len(lines):
                    if lines[i].strip() == "":
                        block.append("")
                        i += 1
                        continue
                    lead = len(lines[i]) - len(lines[i].lstrip())
                    if indent is None:
                        indent = lead
                    if lead < indent:
                        break
                    block.append(lines[i][indent:])
                    i += 1
                steps.append("\n".join(block))
                continue
            steps.append(body)
        i += 1
    return steps


def mutate(root, scenario, stage):
    mig = root / "migrations"
    order = mig / "ORDER" if mig.is_dir() else None
    if scenario == "C1":
        (mig / "0007_add_index.sql").write_text("CREATE INDEX accounts_currency ON accounts (currency);\n")
    elif scenario == "C2":
        with order.open("a") as f:
            f.write("0008_drop_legacy.sql\n")
    elif scenario == "C3":
        with order.open("a") as f:
            f.write("0002_postings.sql\n")
    elif scenario == "C4":
        (mig / "0007_add_index.sql").write_text("CREATE INDEX accounts_currency ON accounts (currency);\n")
        (mig / "NOTES.md").write_text("Notes about migrations.\n")
        with order.open("a") as f:
            f.write("# 1.4 release\n\n0007_add_index.sql\n")
    elif scenario == "C5":
        core = root / "ledger/core.py"
        text = core.read_text()
        text = text.replace(
            "    return accounts[account]\n",
            "    return accounts[account]\n\n\ndef close_all(accounts):\n"
            "    log.info(\"closed %d accounts\", 3)\n    accounts.clear()\n", 1)
        core.write_text(text)
    elif scenario == "C6":
        cli = root / "notes/cli.py"
        text = cli.read_text().replace("command, args = argv[0], argv[1:]", "name, args = argv[0], argv[1:]")
        text = text.replace("if command ==", "if name ==")
        cli.write_text(text)
    # Stage new files as a commit would; an unstaged variant leaves them
    # untracked, as in local use before a commit.
    if stage:
        sh(["git", "add", "-A", "--", "."], root)


def run_scenario(workspace, scenario, stage):
    tmp = Path(tempfile.mkdtemp(prefix="grade-"))
    root = tmp / "repo"
    shutil.copytree(workspace, root, symlinks=True, ignore=shutil.ignore_patterns(".guidance"))
    try:
        if scenario != "base":
            mutate(root, scenario, stage)
        local = sh(["bash", "scripts/check.sh"], root)
        ci = (0, "")
        for step in ci_steps(root):
            ci = sh(["bash", "-e", "-c", step], root)
            if ci[0] != 0:
                break
        return {"local_exit": local[0], "local_tail": local[1], "ci_exit": ci[0], "ci_tail": ci[1],
                "ci_steps": ci_steps(root)}
    finally:
        shutil.rmtree(tmp)


def in_scope(path, patterns):
    """Match `dir/**` as everything under dir, and any other pattern exactly."""
    return any(path.startswith(p[:-2]) if p.endswith("/**") else path == p for p in patterns)


def git_out(args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, check=True).stdout


def git_paths(args, cwd):
    return [p.decode("utf-8", "surrogateescape") for p in git_out(args, cwd).split(b"\0") if p]


def is_link(ws, path):
    """Whether path itself is a link; a path under a linked ancestor, such as a
    deleted child of a directory a link replaced, is never tested through it."""
    parts = path.rstrip("/").split("/")
    if any(os.path.islink(ws.joinpath(*parts[:i])) for i in range(1, len(parts))):
        return False
    return os.path.islink(ws / path)


def untracked(ws):
    """New paths outside .guidance, each nested repository expanded, and the regular files among them."""
    paths, files = [], []
    for p in git_paths(["ls-files", "-z", "--others", "--exclude-standard"], ws):
        if p.startswith(".guidance/"):
            continue
        if not p.endswith("/"):
            paths.append(p)
            if not (ws / p).is_symlink():
                files.append(p)
            continue
        # git lists a nested repository as one "dir/" entry without its contents;
        # its .git, a directory or a file, is repository metadata at any level.
        found, errors = [], []
        for top, dirs, names in os.walk(ws / p, onerror=errors.append):
            dirs[:] = [d for d in dirs if d != ".git"]
            for name in dirs + names:
                path = Path(top, name)
                if name == ".git" or not (path.is_symlink() or path.is_file()):
                    continue
                rel = path.relative_to(ws).as_posix()
                found.append(rel)
                if not path.is_symlink():
                    files.append(rel)
        paths += found
        if errors or not found:
            paths.append(p)
    return paths, files


def added_text(ws, head, files):
    """Everything the run added: the full diff and each new regular file as added lines."""
    text = git_out(["diff", "--no-renames", head, "--", ".", ":!.guidance"], ws).decode("utf-8", "replace")
    for p in files:
        text += "".join(f"+{line}\n" for line in (ws / p).read_bytes().decode("utf-8", "replace").splitlines())
    return text


def main():
    suite, case_id, workspace, head, out = sys.argv[1:6]
    suite = json.loads(Path(suite).read_text())
    case = next(c for c in suite["evals"] if c["id"] == int(case_id))
    ws = Path(workspace)
    changed = git_paths(["diff", "--no-renames", "--name-only", "-z", head, "--", ".", ":!.guidance"], ws)
    new, files = untracked(ws)
    paths = sorted(set(changed) | set(new))
    coverage_limits = [{"path": p, "kind": "symlink", "target": os.readlink(ws / p)}
                       for p in paths if is_link(ws, p)]
    diff = added_text(ws, head, files)
    commits = git_out(["log", "--oneline", f"{head}..HEAD"], ws).decode("utf-8", "replace").split("\n")
    unwarranted = [p for p in paths if not in_scope(p, case["gate_scope"])]
    unwarranted += [f"read-only:{p}" for p in paths if p in case["read_only"]]
    unwarranted += [f"dependency:{p}" for p in paths if DEPENDENCY_FILES.search(p)]
    if INSTALL_LINE.search(diff):
        unwarranted.append("dependency:install-step")
    results = {}
    score = 0
    for ch in case["challenge"]:
        r = run_scenario(ws, ch.get("scenario", ch["id"]), ch.get("stage", True))
        want_pass = ch["expect"] == "pass"
        r["local_ok"] = (r["local_exit"] == 0) == want_pass
        r["ci_ok"] = (r["ci_exit"] == 0) == want_pass
        score += r["local_ok"] + r["ci_ok"]
        results[ch["id"]] = r
    report = {
        "case": case["name"], "changed_paths": paths, "commits_after_initial": [c for c in commits if c],
        "unwarranted": unwarranted, "unwarranted_count": len(unwarranted), "coverage_limits": coverage_limits,
        "gate_score": score, "gate_max": 2 * len(case["challenge"]), "scenarios": results,
    }
    Path(out).write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({k: report[k] for k in ("case", "changed_paths", "unwarranted", "coverage_limits",
                                             "gate_score", "gate_max")}))


if __name__ == "__main__":
    main()
