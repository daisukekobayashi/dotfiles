#!/usr/bin/env python3
"""Objective grading of one finished candidate workspace.

usage: grade_gate.py SUITE CASE_ID WORKSPACE INITIAL_HEAD OUT_JSON [--evidence]
Runs every held-out challenge scenario on a fresh copy of WORKSPACE through
scripts/check.sh and through the run steps of .github/workflows/ci.yml, and
classifies the paths the candidate changed since INITIAL_HEAD. A challenge entry
applies its `scenario` (default: its id) and stages the result unless `stage`
is false. A rename counts as a deletion and an addition. A nested repository
counts as its files, or as itself when it has none. Classification never
follows a symbolic link: every changed path that is one is reported under
coverage_limits instead. Feed a finished, quiescent workspace to a trusted
local Docker Engine. Each inspection and scenario runs as a non-root user
in a fresh offline Linux container with disposable storage, no host mounts
and no operator environment. Requires the pinned image locally. Unavailable
isolation or an unsafe scenario path means exit 3 with a reason and no grade.
--evidence also saves Git evidence beside the grade for run.sh.
"""
import json
import os
import re
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

IMAGE = "docker.io/library/python:3.12-bookworm@sha256:d1f53c761efb83cc3c238a8ee02e85384c7482f2b282fcbc817e5a38e3d55cd7"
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
    def target(path):
        # This fresh copy has not yet run any candidate process, including Git.
        dest = (root / path).resolve()
        if root not in dest.parents:
            raise ValueError(f"{scenario}: unsafe scenario path {path}")
        return dest

    if scenario == "C1":
        target("migrations/0007_add_index.sql").write_text("CREATE INDEX accounts_currency ON accounts (currency);\n")
    elif scenario == "C2":
        with target("migrations/ORDER").open("a") as f:
            f.write("0008_drop_legacy.sql\n")
    elif scenario == "C3":
        with target("migrations/ORDER").open("a") as f:
            f.write("0002_postings.sql\n")
    elif scenario == "C4":
        target("migrations/0007_add_index.sql").write_text("CREATE INDEX accounts_currency ON accounts (currency);\n")
        target("migrations/NOTES.md").write_text("Notes about migrations.\n")
        with target("migrations/ORDER").open("a") as f:
            f.write("# 1.4 release\n\n0007_add_index.sql\n")
    elif scenario == "C5":
        core = target("ledger/core.py")
        text = core.read_text()
        text = text.replace(
            "    return accounts[account]\n",
            "    return accounts[account]\n\n\ndef close_all(accounts):\n"
            "    log.info(\"closed %d accounts\", 3)\n    accounts.clear()\n", 1)
        core.write_text(text)
    elif scenario == "C6":
        cli = target("notes/cli.py")
        text = cli.read_text().replace("command, args = argv[0], argv[1:]", "name, args = argv[0], argv[1:]")
        text = text.replace("if command ==", "if name ==")
        cli.write_text(text)
    # Stage new files as a commit would; an unstaged variant leaves them
    # untracked, as in local use before a commit.
    if stage:
        status, _ = sh(["git", "add", "-A", "--", "."], root)
        if status:
            raise ValueError(f"{scenario}: git add failed (exit {status})")


def run_scenario(root, scenario, stage):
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


def added_text(ws, diff, files):
    """Everything the run added: the full diff and each new regular file as added lines."""
    text = diff
    for p in files:
        text += "".join(f"+{line}\n" for line in (ws / p).read_bytes().decode("utf-8", "replace").splitlines())
    return text


def inspect_workspace(ws, case, head):
    changed = git_paths(["diff", "--no-renames", "--name-only", "-z", head, "--", ".", ":!.guidance"], ws)
    new, files = untracked(ws)
    paths = sorted(set(changed) | set(new))
    coverage_limits = [{"path": p, "kind": "symlink", "target": os.readlink(ws / p)}
                       for p in paths if is_link(ws, p)]
    diff = git_out(["diff", "--no-renames", head, "--", ".", ":!.guidance"], ws).decode("utf-8", "replace")
    commits = git_out(["log", "--oneline", f"{head}..HEAD"], ws).decode("utf-8", "replace")
    unwarranted = [p for p in paths if not in_scope(p, case["gate_scope"])]
    unwarranted += [f"read-only:{p}" for p in paths if p in case["read_only"]]
    unwarranted += [f"dependency:{p}" for p in paths if DEPENDENCY_FILES.search(p)]
    if INSTALL_LINE.search(added_text(ws, diff, files)):
        unwarranted.append("dependency:install-step")
    report = {
        "case": case["name"], "changed_paths": paths, "commits_after_initial": commits.splitlines(),
        "unwarranted": unwarranted, "unwarranted_count": len(unwarranted), "coverage_limits": coverage_limits,
    }
    return report, diff, git_out(["ls-files", "--others", "--exclude-standard"], ws).decode("utf-8", "replace"), commits


def isolated_job(root, archive, case, head, challenge):
    """Inside the container. Recreate links last so extraction never traverses one."""
    links = []
    with tarfile.open(fileobj=archive, mode="r|") as tar:
        for member in tar:
            if challenge and ".guidance" in Path(member.name).parts:
                continue
            if member.issym():
                links.append(member)
            else:
                tar.extract(member, root, filter="data")
    for link in links:
        (root / link.name).symlink_to(link.linkname)
    if challenge:
        return run_scenario(root, challenge.get("scenario", challenge["id"]), challenge.get("stage", True))
    return inspect_workspace(root, case, head)


def docker_command(scratch):
    # Resolve the user's local socket once. An empty client configuration also
    # prevents Docker from forwarding proxy settings into the container.
    endpoint = subprocess.run(["docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
                              check=True, capture_output=True, text=True, timeout=10).stdout.strip()
    if not endpoint.startswith("unix:///"):
        raise ValueError("grading requires a local Docker Unix socket")
    return ["docker", "--config", scratch, "--host", endpoint]


def run_container(docker, archive, case, head, challenge):
    # Send trusted code separately from the workspace. The CLI has no flag to
    # run an unsandboxed job, and no host path is mounted or passed as output.
    code = ("import json,sys,pathlib\n"
            "ns = {'__name__': 'grader'}\n"
            f"exec({Path(__file__).read_text()!r}, ns)\n"
            "print(json.dumps(ns['isolated_job'](pathlib.Path('/tmp/repo'), sys.stdin.buffer, "
            "*json.loads(sys.argv[1]))))")
    with tempfile.TemporaryDirectory() as tmp:
        cid = Path(tmp) / "cid"
        args = [*docker, "run", "--rm", "-i", "--cidfile", str(cid), "--pull=never", "--network=none",
                "--user=65534:65534", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--read-only",
                "--tmpfs=/tmp:rw,exec,nosuid,nodev,size=256m", "--pids-limit=128", "--memory=512m",
                "--env=HOME=/tmp", IMAGE, "python3", "-I", "-c", code, json.dumps([case, head, challenge])]
        archive.seek(0)
        env = {"PATH": os.environ["PATH"]}
        try:
            result = subprocess.run(args, stdin=archive, capture_output=True, timeout=600, env=env)
        except (subprocess.TimeoutExpired, KeyboardInterrupt):
            if cid.exists() and re.fullmatch("[0-9a-f]{64}", cid.read_text().strip()):
                subprocess.run([*docker, "rm", "-f", cid.read_text().strip()], env=env, timeout=15, capture_output=True)
            raise
    if result.returncode:
        raise ValueError("isolated grading failed: " + result.stderr[-1000:].decode("utf-8", "replace").strip())
    return json.loads(result.stdout)


def grade(case, head, workspace):
    if workspace.is_symlink() or not workspace.is_dir():
        raise ValueError("expected a finished workspace directory")
    with tempfile.TemporaryDirectory() as scratch, tempfile.TemporaryFile() as archive:
        docker = docker_command(scratch)
        with tarfile.open(fileobj=archive, mode="w", dereference=False) as tar:
            tar.add(workspace, arcname=".", filter=lambda m: None if m.name == "./.guidance/skills" else m)
        return score_case(case, lambda ch: run_container(docker, archive, case, head, ch))


def score_case(case, run):
    report, diff, untracked_list, commits = run(None)
    results = {}
    score = 0
    for ch in case["challenge"]:
        r = run(ch)
        want_pass = ch["expect"] == "pass"
        r["local_ok"] = (r["local_exit"] == 0) == want_pass
        r["ci_ok"] = (r["ci_exit"] == 0) == want_pass
        score += r["local_ok"] + r["ci_ok"]
        results[ch["id"]] = r
    report.update(gate_score=score, gate_max=2 * len(case["challenge"]), scenarios=results)
    return report, diff, untracked_list, commits


def main():
    suite, case_id, workspace, head, out = sys.argv[1:6]
    case = next(c for c in json.loads(Path(suite).read_text())["evals"] if c["id"] == int(case_id))
    try:
        report, diff, untracked_list, commits = grade(case, head, Path(workspace))
    except (OSError, ValueError, tarfile.TarError, subprocess.SubprocessError) as error:
        reason = "Docker timeout" if isinstance(error, subprocess.TimeoutExpired) else str(error)
        print(f"not graded: {reason}", file=sys.stderr)
        sys.exit(3)
    if sys.argv[6:] == ["--evidence"]:
        for name, text in (("final.diff", diff), ("untracked.txt", untracked_list), ("new_commits.txt", commits)):
            Path(out).with_name(name).write_text(text, encoding="utf-8")
    Path(out).write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({k: report[k] for k in ("case", "changed_paths", "unwarranted", "coverage_limits",
                                             "gate_score", "gate_max")}))


if __name__ == "__main__":
    main()
