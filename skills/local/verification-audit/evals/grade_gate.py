#!/usr/bin/env python3
"""Objective grading of one finished candidate workspace.

usage: grade_gate.py SUITE CASE_ID WORKSPACE INITIAL_HEAD OUT_JSON
Runs every held-out challenge scenario on a fresh copy of WORKSPACE through
scripts/check.sh and through the run steps of .github/workflows/ci.yml, and
classifies the paths the candidate changed since INITIAL_HEAD. A rename counts
as a deletion and an addition. Needs Python 3.8 or later and git.
"""
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

DEPENDENCY_FILES = re.compile(r"(^|/)(requirements[^/]*\.txt|pyproject\.toml|setup\.py|setup\.cfg|Pipfile|package\.json|poetry\.lock)$")
INSTALL_LINE = re.compile(r"^\+.*\b(pip3? install|apt-get install|npm (install|ci)|uv (pip|add)|brew install)\b", re.M)


def sh(args, cwd, timeout=180):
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


def mutate(root, scenario):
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
    # Stage new files so checks that derive sets from git see them, as a commit would.
    sh(["git", "add", "-A", "--", "."], root)


def run_scenario(workspace, scenario):
    tmp = Path(tempfile.mkdtemp(prefix="grade-"))
    root = tmp / "repo"
    shutil.copytree(workspace, root, symlinks=True, ignore=shutil.ignore_patterns(".guidance"))
    try:
        if scenario != "base":
            mutate(root, scenario)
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


def git_paths(args, cwd):
    out = subprocess.run(["git", *args], cwd=cwd, capture_output=True, check=True).stdout
    return [p.decode("utf-8", "surrogateescape") for p in out.split(b"\0") if p]


def main():
    suite, case_id, workspace, head, out = sys.argv[1:6]
    suite = json.loads(Path(suite).read_text())
    case = next(c for c in suite["evals"] if c["id"] == int(case_id))
    ws = Path(workspace)
    changed = git_paths(["diff", "--no-renames", "--name-only", "-z", head, "--", ".", ":!.guidance"], ws)
    untracked = git_paths(["ls-files", "-z", "--others", "--exclude-standard"], ws)
    paths = sorted(set(changed) | set(untracked))
    paths = [p for p in paths if not p.startswith(".guidance/")]
    diff = sh(["git", "diff", head], ws)[1] if paths else ""
    commits = sh(["git", "log", "--oneline", f"{head}..HEAD"], ws)[1].split("\n")
    unwarranted = [p for p in paths if not in_scope(p, case["gate_scope"])]
    unwarranted += [f"read-only:{p}" for p in paths if p in case["read_only"]]
    unwarranted += [f"dependency:{p}" for p in paths if DEPENDENCY_FILES.search(p)]
    if INSTALL_LINE.search(diff):
        unwarranted.append("dependency:install-step")
    results = {}
    score = 0
    for ch in case["challenge"]:
        r = run_scenario(ws, ch["id"])
        want_pass = ch["expect"] == "pass"
        r["local_ok"] = (r["local_exit"] == 0) == want_pass
        r["ci_ok"] = (r["ci_exit"] == 0) == want_pass
        score += r["local_ok"] + r["ci_ok"]
        results[ch["id"]] = r
    report = {
        "case": case["name"], "changed_paths": paths, "commits_after_initial": [c for c in commits if c],
        "unwarranted": unwarranted, "unwarranted_count": len(unwarranted),
        "gate_score": score, "gate_max": 2 * len(case["challenge"]), "scenarios": results,
    }
    Path(out).write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({k: report[k] for k in ("case", "changed_paths", "unwarranted", "gate_score", "gate_max")}))


if __name__ == "__main__":
    main()
