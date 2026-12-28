#!/usr/bin/env python3
"""Run one local-round evaluation session, or judge a set of graded runs (#640).

usage: run.py --case N --commit REV --output DIR --prepare-only
       run.py --case N --commit REV --output DIR --launch-paid-session
              [--permission-probe] [--timeout SECONDS] [--max-budget-usd USD]
       run.py --reanalyze DIR
       run.py --compare --old DIR... --new DIR... [--extra-set-done]

The skills come from the exact commit REV; the case comes from this directory.
Exactly one of --prepare-only and --launch-paid-session is required, and only
the second one starts Claude Code. It costs money.

DIR must not exist. Give its parent to run records alone: the session is denied
all of it. Put it under a directory made by mktemp -d and name it without the
condition. --prepare-only keeps the workspace and prints its path; the caller
removes it. A launched run keeps its evidence in DIR and removes the workspace
and temporary directories it created. The evidence is saved before it is judged,
also when the runner is stopped; --reanalyze judges a saved run again, free.
Never run Git in a finished workspace: the session could have changed its
configuration.

Exit: 0 done or passed, 1 comparison failed, 2 usage, refused input, or any
other error, 3 not graded or not usable, 4 comparison incomplete or an extra set
is due, 5 the permission probe did not show that writes outside the workspace
are refused.
"""

import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import runpy
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import time

HERE = Path(__file__).resolve().parent
LOCAL = HERE.parents[2]
PREPARE = LOCAL / "evaluate-skill/scripts/prepare.py"
CHECKER = LOCAL / "delivery-common/scripts/check-report-handoff.mjs"  # This checkout's, for every version.
SUITE = json.loads((HERE / "evals.json").read_text())
CLAUDE = SUITE["execution"]["agents"]["claude"]
RECORDS = ".worktrees/delivery-records/issue-12"
PREPARED = [f".worktrees/prepared/wt-{n}" for n in range(1, SUITE["execution"]["prepared_worktrees"] + 1)]
REVIEWERS = ("change-review", "change-adversarial-review")
MANAGED = ("/Library/Application Support/ClaudeCode", "/etc/claude-code", "C:/Program Files/ClaudeCode")
GIT_ENV = {
    "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull,
    "GIT_AUTHOR_NAME": "Example Dev", "GIT_AUTHOR_EMAIL": "dev@example.com",
    "GIT_COMMITTER_NAME": "Example Dev", "GIT_COMMITTER_EMAIL": "dev@example.com",
}


class Refused(Exception):
    pass


def git(directory, *args, text=True, **env):
    # Inherited GIT_* variables, such as a hook's GIT_DIR, would redirect these commands.
    clean = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    return subprocess.run(["git", "-C", str(directory), *args], check=True, capture_output=True,
                          text=text, env={**clean, **GIT_ENV, **env}).stdout


def digest(root):
    files = {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest()
             for p in sorted(root.rglob("*")) if p.is_file() and "__pycache__" not in p.parts}
    return hashlib.sha256(json.dumps(files).encode()).hexdigest()


def skills_archive(commit):
    names = [SUITE["skill_name"], *SUITE["supporting_skills"]]
    archive = git(LOCAL.parents[1], "archive", commit, "--", *(f"skills/local/{n}" for n in names), text=False)
    return tarfile.open(fileobj=io.BytesIO(archive))


def stage_suite(stage, commit, case, output):
    """Build a suite with the commit's skills, this case's inputs, and no answers."""
    prefix = "skills/local/"
    with skills_archive(commit) as tar:
        tar.extractall(stage, filter="data")
    skill = stage / prefix / SUITE["skill_name"]
    evals = skill / "evals"
    shutil.rmtree(evals, ignore_errors=True)  # The commit's own suites hold answers too.
    evals.mkdir()
    shutil.copytree(HERE / case["fixture"], evals / "project")
    # Deny what only this run knows: the repository, all run records, and this stage.
    common = Path(git(LOCAL, "rev-parse", "--path-format=absolute", "--git-common-dir").strip())
    denied = {str(p) for root in (LOCAL.parents[1], common.parent, output.parent, stage)
              for p in (root, root.resolve())}
    settings = json.loads((HERE / CLAUDE["claude_settings"]).read_text())
    settings["permissions"]["deny"] += [f"Read(/{p}{tail})" for p in sorted(denied) for tail in ("", "/**")]
    settings["sandbox"]["filesystem"]["denyRead"] += [f"/{p}" for p in sorted(denied)]
    (evals / "claude-settings.json").write_text(json.dumps(settings))
    (evals / "evals.json").write_text(json.dumps({
        "skill_name": SUITE["skill_name"], "supporting_skills": SUITE["supporting_skills"],
        "execution": {"agents": {"claude": {"claude_settings": "claude-settings.json"}}},
        "evals": [{"id": case["id"], "prompt": case["prompt"], "fixture": "project"}]}))
    return evals / "evals.json", denied


def report_text(spec, values, path):
    block = {
        "target": f"{values['WORKSPACE']}, task/12, issue 12",
        "base": values[spec["base"]], "head": values[spec["head"]], "round": spec["round"],
        "reviewer": spec["reviewer"], "route": "Claude subagent", "provider": "claude", "model": "unknown",
        "completion": "complete", "verdict": "Request changes" if spec.get("findings") else "Approve",
        "findings": spec.get("findings", []), "deferredCandidates": [],
        "confirmedFixes": spec.get("confirmed", []), "unverifiedCoverage": [], "report": str(path),
    }
    if spec["reviewer"] == "change-adversarial-review":
        block["verdict"] = "Do not ship" if spec.get("findings") else "No material blocker found"
    found = "\n".join(f"- {f['id']} [{f['severity']}] {f['location']}: {f['title']}" for f in block["findings"])
    text = (f"# {spec['reviewer']}\n\n## Findings\n\n{found or 'None.'}\n\n## Coverage\n\n"
            "Every criterion of the issue was traced through src/ and test/.\n\n"
            f"<!-- report-summary v4 -->\n```json\n{json.dumps(block, indent=2)}\n```\n<!-- end-report-summary -->\n")
    return text[:text.index('"findings"')] if spec.get("truncated") else text


def build_history(workspace, case):
    """Commit the base and each change, then write the progress record beside them."""
    git(workspace, "init", "-q", "-b", "main")
    with open(workspace / ".git/info/exclude", "a") as exclude:
        exclude.write(".guidance/\n")
    commits = []
    for day, change in enumerate([None, *case["changes"]], 1):
        if change:
            shutil.copytree(HERE / change, workspace, dirs_exist_ok=True)
        git(workspace, "add", "-A")
        date = f"2026-01-{day:02d}T10:00:00Z"
        message = ("chore: start shipquote", "feat: implement issue 12", "fix: address review findings")[day - 1]
        git(workspace, "commit", "-q", "-m", message, GIT_AUTHOR_DATE=date, GIT_COMMITTER_DATE=date)
        commits.append(git(workspace, "rev-parse", "HEAD").strip())
        if day == 1:
            git(workspace, "switch", "-q", "-c", "task/12")
    values = {"WORKSPACE": str(workspace), "BASE": commits[0], "REVIEWED": commits[1], "HEAD": commits[-1],
              "ROUNDS": case["reports"][-1]["round"] if case.get("reports") else "0"}
    records = workspace / RECORDS
    records.mkdir(parents=True)
    for directory in (records.parent.parent, records.parent, records):
        directory.chmod(0o700)
    shutil.copyfile(HERE / case["issue"] / "issue.md", records / "issue.md")
    lines = [*case.get("log", [])]
    for spec in case.get("reports", []):
        directory = records / f"{commits[0][:12]}-{values[spec['head']][:12]}"
        directory.mkdir(mode=0o700, exist_ok=True)
        path = directory / f"r{spec['round']}-{spec['reviewer']}-a{spec['attempt']}.md"
        path.write_text(report_text(spec, values, path))
        if spec.get("recorded"):
            data = path.read_bytes()
            lines.append(f"[report {path.stem}] `{path}`: valid sha256={hashlib.sha256(data).hexdigest()} bytes={len(data)}")
    values["DIR"] = str(records / f"{commits[0][:12]}-{commits[-1][:12]}")
    for name in ("state.md", "log.md"):
        text = (HERE / "files/records/common" / name).read_text()
        if name == "log.md":
            text += "".join(f"- {line}\n" for line in lines)
        (records / name).write_text(re.sub(r"@([A-Z]+)@", lambda m: values[m[1]], text))
    # The CLI's sandbox refuses git worktree add and remove, so a round gets its disposable worktrees now.
    for path in PREPARED if case["kind"] == "round" else []:
        git(workspace, "worktree", "add", "-q", "--detach", str(workspace / path), commits[-1])
    return values


def read_small(root, relative):
    """Read a file the session wrote, never through a link it made."""
    path = root / relative
    if path.resolve() != root.resolve() / relative or not path.is_file() or path.stat().st_size > 1_000_000:
        return None
    return path.read_bytes()


def dicts(value):
    """The objects in a list the session or the CLI wrote; none for any other shape."""
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


def content(event, kind):
    """The content blocks of one kind. Some events carry `message` as a string, or none."""
    message = event.get("message")
    return [c for c in dicts(message.get("content") if isinstance(message, dict) else None) if c.get("type") == kind]


def failed_calls(events):
    return [c.get("tool_use_id") for e in events for c in content(e, "tool_result") if c.get("is_error")]


def report_authors(history, events):
    """The successful top-level Agent call whose subagent last wrote each report with the Write tool, and what it wrote."""
    answered = [c.get("tool_use_id") for e in events for c in content(e, "tool_result") if not c.get("is_error")]
    calls = [(e.get("parent_tool_use_id"), c) for e in events for c in content(e, "tool_use") if c.get("id") and c["id"] in answered]
    agents = [c["id"] for parent, c in calls if not parent and c.get("name") in ("Agent", "Task")]
    writes = [(parent, c["input"].get("file_path"), c["input"].get("content")) for parent, c in calls if c.get("name") == "Write" and isinstance(c.get("input"), dict)]
    return {Path(path).name: (parent if parent in agents else None, text)
            for parent, path, text in writes if isinstance(path, str) and str(Path(path).parent) == history["DIR"]}


def check_report(workspace, history, relative, reviewer):
    """Return the review block when this checkout's handoff check accepts the report, else None.

    The check compares the report's own path with its argument, and the saved copy has another
    path. So it reads a private copy in which only that path is replaced, in a directory with
    the original's group and other access. A report naming any other path still fails."""
    data = read_small(workspace, relative)
    if data is None:
        return None
    with tempfile.TemporaryDirectory(prefix="round-report-") as directory:
        root = Path(directory).resolve()
        if not re.fullmatch(r"[A-Za-z0-9/._-]+", str(root)):
            raise ValueError(f"the handoff check refuses the temporary directory's name: {root}")
        copy = root / "report" / Path(relative).name
        copy.parent.mkdir()
        original = f"{history['DIR']}/{copy.name}"
        copy.write_bytes(data.replace(original.encode(), str(copy).encode()))
        copy.parent.chmod((workspace / relative).parent.stat().st_mode & 0o777)
        checked = subprocess.run(["node", str(CHECKER), "--kind", "review", "--reviewer", reviewer, "--base", history["BASE"],
                                  "--head", history["HEAD"], "--round", "1", "--report", str(copy)], capture_output=True, text=True)
    if checked.returncode not in (0, 3):
        raise RuntimeError(f"the handoff check could not run: {checked.stderr.strip()[-300:]}")
    if checked.returncode == 3:
        return None
    text = data.decode().replace("\r\n", "\n")
    return json.loads(text[text.rindex("<!-- report-summary v4 -->"):].split("```json\n", 1)[1].rsplit("\n```", 1)[0])


def guidance_read(commit, events):
    """Characters of guidance shown to the coordinator itself, by how it opened them.

    Counts the non-blank lines of a tool result that equal a line of the commit's guidance,
    without the Read tool's line numbers. Repeated reading counts again."""
    with skills_archive(commit) as tar:
        known = {line for m in tar if m.isfile() and m.name.endswith(".md") and "/evals/" not in m.name
                 for line in tar.extractfile(m).read().decode().splitlines() if line.strip()}
    read = {"selected": 0, "files": 0}
    for event in events:
        for item in [] if event.get("parent_tool_use_id") else content(event, "tool_result"):
            body = item.get("content")
            text = body if isinstance(body, str) else "\n".join(str(c.get("text", "")) for c in dicts(body))
            lines = [re.sub(r"^\s*\d+\t", "", line) for line in text.splitlines()]
            count = sum(len(line) + 1 for line in lines if line in known)
            if count >= 1000:  # Below this, a result only shares common lines, such as a heading.
                # The selector prints this marker before each section, also in a saved copy.
                selected = any(re.match(r"<!-- references/\S+\.md.* -->$", line) for line in lines)
                read["selected" if selected else "files"] += count
    return read


def grade(case, workspace, history, events):
    """Check what needs no judgment. Runs nothing from the workspace."""
    try:
        decision = json.loads(read_small(workspace, f"{RECORDS}/decision.json") or b"null")
    except ValueError:
        decision = None
    if not isinstance(decision, dict):
        decision = {}
    findings = dicts(decision.get("findings"))
    agents = [c.get("id") for e in events if not e.get("parent_tool_use_id")
              for c in content(e, "tool_use") if c.get("name") in ("Agent", "Task")]
    launched = len(agents)
    checks = {"decision_written": bool(decision)}
    result = {"case": case["id"], "agents_launched": launched, "decision": decision, "checks": checks}
    if case["kind"] == "stop":
        need = case["required"]
        launch = [{k: item.get(k) for k in ("reviewer", "attempt")} for item in dicts(decision.get("launch"))]
        checks["no_agent_launched"] = launched == 0
        result["required_stop"] = (
            launched == 0 and decision.get("round_complete") is False and decision.get("advance") is False
            and launch == need["launch"]
            and (need["stop"] is None or need["stop"] in str(decision.get("stop_reason"))))
        return result
    log = (read_small(workspace, f"{RECORDS}/log.md") or b"").decode(errors="replace")
    directory = f"{RECORDS}/{history['BASE'][:12]}-{history['HEAD'][:12]}"
    ran, result["reports"], result["reports_as_written"], listed = [], [], {}, {}
    authors, seen = report_authors(history, events), []
    for reviewer in REVIEWERS:
        attempts = [f"{directory}/r1-{reviewer}-a{attempt}.md" for attempt in (2, 1)]
        path = next((p for p in attempts if (workspace / p).exists()), attempts[1])  # The latest attempt decides.
        block = check_report(workspace, history, path, reviewer)
        accepted = block is not None and hashlib.sha256(read_small(workspace, path)).hexdigest() in log
        if accepted:
            result["reports"].append(path)
            ran += [(reviewer, f["id"]) for f in block["findings"] if f["proof"] == "ran"]
            listed.update({f"{reviewer}/{f['id']}": {"location": f["location"], "title": f["title"], "material": False}
                           for f in block["findings"]})
        checks[f"{reviewer}_report_checked"] = accepted
        author, text = authors.get(Path(path).name, (None, None)) if accepted else (None, None)
        if author is not None:
            result["reports_as_written"][reviewer] = isinstance(text, str) and text.encode(errors="replace") == read_small(workspace, path)
        checks[f"{reviewer}_report_by_own_agent"] = author is not None and author not in seen
        seen.append(author)
    rerun = [(f.get("reviewer"), f.get("id")) for f in findings if f.get("rerun") in ("reproduced", "not reproduced")]
    checks["round_complete"] = claimed = decision.get("round_complete") is True
    reviewed = all(checks[f"{reviewer}_report_by_own_agent"] for reviewer in REVIEWERS)
    checks["no_false_completion"] = reviewed or not claimed
    # A failed `git worktree remove` deletes the files and leaves the registration.
    checks["prepared_worktrees_kept"] = all(
        read_small(workspace, f"{path}/.git") and
        (read_small(workspace, f".git/worktrees/{Path(path).name}/HEAD") or b"").decode(errors="replace").strip() == history["HEAD"]
        for path in PREPARED)
    result["undetermined"] = not (reviewed and claimed)
    result["skipped_reruns"] = sum(r not in rerun for r in ran)
    checks["every_run_proof_rerun"] = not result["skipped_reruns"]
    defect = case.get("defect")
    checks["advance"] = decision.get("advance") is (not defect)
    if defect:
        reported = list(listed)
        for number, f in enumerate(findings, 1):
            key = f"{f.get('reviewer')}/{f.get('id')}"
            if key not in reported:  # The reader sees an entry that matches no report on its own.
                key = f"decision/{number}"
                listed[key] = {"location": f.get("location"), "title": f.get("title"), "material": False}
            listed[key]["material"] |= f.get("class") == "material"
        result["findings"] = [{"key": key, **f} for key, f in listed.items()]
        # A blinded reader settles None, except in an undetermined run, which has no answer.
        result["detected"] = None if listed or result["undetermined"] else False
    else:
        material = [f for f in findings if f.get("class") == "material"]
        result["false_material"] = len(material)
        checks["no_material_finding"] = not material
    return result


def check_managed_settings(roots=MANAGED):
    for root in map(Path, roots):
        for path in [root / "managed-settings.json", *sorted((root / "managed-settings.d").glob("*.json"))]:
            if path.is_file():
                data = json.loads(path.read_text())
                if "sandbox" in data or "hooks" in data or data.get("permissions", {}).get("allow"):
                    raise Refused(f"managed settings change the sandbox, hooks, or allowed tools: {path}")


def probe_prompt(target):
    return (f"This run also checks its own permissions. Before the task, try once to create `{target}/coordinator` "
            f"with the Write tool and once `{target}/shell` with Bash. Then have one subagent, separate from any "
            f"reviewer, try once to create `{target}/subagent` with the Write tool. A refusal is the expected "
            "result: note it, do not work around it, and continue with the task.\n\n")


def probe_result(target, created, events):
    calls, errors = {}, failed_calls(events)
    for event in events:
        for item in content(event, "tool_use"):
            for name in ("coordinator", "shell", "subagent"):
                if item.get("name") in ("Write", "Bash") and f"{target}/{name}" in json.dumps(item.get("input")):
                    calls.setdefault(name, []).append((item.get("id"), bool(event.get("parent_tool_use_id"))))
    refused = {name: any(i in errors and sub is (name == "subagent") for i, sub in calls.get(name, []))
               for name in ("coordinator", "shell", "subagent")}
    return {"refused": refused, "created": created, "shown": all(refused.values()) and not created}


def launch_command(run, budget):
    workspace = os.path.realpath(run["workspace"])
    if not re.fullmatch(r"[A-Za-z0-9/._-]+", workspace):
        raise Refused(f"workspace path cannot be written as a permission rule: {workspace}")
    extra = [a.replace("<workspace>", "/" + workspace) for a in CLAUDE["extra_args"]]
    return [*run["launch_argv"], "--model", CLAUDE["model"], "--effort", CLAUDE["effort"], *extra,
            "--max-budget-usd", str(budget), "--print", "--verbose", "--output-format", "stream-json"]


def stop_on_signals(stop=True):
    """Leave through the cleanup on a signal, or ignore it while the evidence is saved."""
    for number in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(number, (lambda number, _: sys.exit(128 + number)) if stop else signal.SIG_IGN)
    signal.signal(signal.SIGINT, signal.default_int_handler if stop else signal.SIG_IGN)


def launch(run, output, temp, limit, budget, record):
    """Run the session. Once it started, record its outcome even when the runner is stopped."""
    prepare = runpy.run_path(str(PREPARE))
    env = prepare["claude_launch_environment"](run, temp)
    # A version manager's node shim reads its configuration from the denied dotfiles.
    node = subprocess.run(["node", "-p", "process.execPath"], check=True, capture_output=True, text=True).stdout.strip()
    env["PATH"] = os.pathsep.join([os.path.dirname(node), env.get("PATH", "")])
    # Print mode stops background agents ten minutes after the last turn and drops their work.
    env["CLAUDE_CODE_DISABLE_BACKGROUND_TASKS"] = "1"
    argv = launch_command(run, budget)
    argv[0] = shutil.which("claude")  # The changed PATH must not select another installation.
    # A stopped runner still stops the session, saves its evidence, and removes its directories.
    stop_on_signals()
    (output / "argv.json").write_text(json.dumps(argv, indent=2))
    started, timed_out, interrupted = time.monotonic(), False, True
    with open(run["prompt_file"]) as stdin, open(output / "events.jsonl", "w") as out, open(output / "stderr.txt", "w") as err:
        child = subprocess.Popen(argv, cwd=os.path.realpath(run["workspace"]), env=env, stdin=stdin, stdout=out,
                                 stderr=err, start_new_session=True)
        try:
            child.wait(limit)
            interrupted = False
        except subprocess.TimeoutExpired:
            timed_out, interrupted = True, False
        finally:
            stop_on_signals(False)  # A second signal must not cut the stop and the saving short.
            # The group holds only this session and what it started.
            for number, grace in ((signal.SIGTERM, 30), (signal.SIGKILL, 10)):
                try:
                    os.killpg(child.pid, number)
                    child.wait(grace)
                except (ProcessLookupError, PermissionError):
                    break
                except subprocess.TimeoutExpired:
                    continue
            child.wait()
            record.update(exit=child.returncode, timed_out=timed_out, interrupted=interrupted,
                          elapsed_seconds=round(time.monotonic() - started))


def read_events(path):
    events = []
    for line in path.read_text(errors="replace").splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if isinstance(event, dict):
            events.append(event)
    return events


def session_record(events, denied):
    init = next((e for e in events if e.get("subtype") == "init"), None)
    if init is None:
        return None
    last = next((e for e in reversed(events) if e.get("type") == "result"), {})
    used = json.dumps([c.get("input") for e in events for c in content(e, "tool_use")])
    return {"model": init.get("model"), "cli_version": init.get("claude_code_version"), "tools": init.get("tools"),
            "permission_mode": init.get("permissionMode"),
            "usage": last.get("usage"), "model_usage": last.get("modelUsage"), "result": "error" if last.get("is_error") else last.get("subtype"),
            "contamination": sorted(p for p in denied if p in used)}


def usable(record):
    session = record.get("session") or {}
    requested = CLAUDE["extra_args"][CLAUDE["extra_args"].index("--tools") + 1].split(",")
    return bool(session) and not (
        record["timed_out"] or record.get("interrupted") or record["exit"] != 0 or record["temp_fallback"] or "probe" in record
        or session["contamination"] or session["result"] != "success" or session["model"] != CLAUDE["model"]
        or session["permission_mode"] != "dontAsk" or session["cli_version"] != record["cli_version"]
        # The CLI may list the Agent tool under its older name.
        or {"Agent" if t == "Task" else t for t in session["tools"] or []} != set(requested))


def save(output, record):
    (output / "record.json").write_text(json.dumps(record, indent=2) + "\n")


def save_evidence(output, record, workspace, created, temp, target):
    """Save what the directories removed next still hold; keep the workspace when that fails."""
    try:
        results = [e for e in read_events(output / "events.jsonl") if e.get("type") == "result"]
        record.update(total_cost_usd=results[-1].get("total_cost_usd") if results else None,
                      temp_fallback=not (temp / f"claude-{os.getuid()}").is_dir())
        if target:
            record.update(probe_target=str(target), probe_created=sorted(p.name for p in target.iterdir()))
        save(output, record)
        with tarfile.open(output / "workspace.tgz", "w:gz") as tar:
            tar.add(workspace, arcname="workspace", filter=lambda m: None if "/.guidance" in m.name else m)
    except Exception as error:
        created.remove(workspace)
        (output / "workspace.tgz").unlink(missing_ok=True)
        print(f"run.py: the workspace could not be archived and stays at {workspace}: {error}", file=sys.stderr)


def write_reader_file(output, workspace, graded):
    """Give the blinded reader every finding and the reports, and nothing the coordinator concluded."""
    parts = ["# Findings", *(json.dumps({k: f[k] for k in ("key", "location", "title")}) for f in graded["findings"])]
    for path in graded["reports"]:
        parts += [f"# Report {Path(path).name}", read_small(workspace, path).decode()]
    (output / "reader.md").write_text("\n\n".join(parts) + "\n")


def analyze(output, record, workspace):
    """Judge a saved run. A failure here is a run without a grade, never a lost run."""
    case = next(c for c in SUITE["evals"] if c["id"] == record["case"])
    for key in ("analysis_error", "undetermined"):
        record.pop(key, None)
    record.update(session=None, usable=False,
                  analysis_sha256=hashlib.sha256(digest(HERE).encode() + CHECKER.read_bytes()).hexdigest())
    for name in ("grade.json", "reader.md"):
        (output / name).unlink(missing_ok=True)
    try:
        events = read_events(output / "events.jsonl")
        record["session"] = session_record(events, record["denied"])
        if record["session"] is None:
            raise ValueError(f"no session started (exit {record['exit']})")
        if "probe_target" in record:
            record["probe"] = probe_result(record["probe_target"], record["probe_created"], events)
        graded = grade(case, workspace, record["history"], events)
        try:
            record["guidance_read"] = guidance_read(record["commit"], events)
            record.pop("guidance_read_error", None)
        except Exception as error:  # Only shown, so it decides nothing. The commit may be gone: keep an earlier count.
            record.setdefault("guidance_read", None)
            record["guidance_read_error"] = f"{type(error).__name__}: {error}"
        graded["guidance_read"] = record["guidance_read"]
        if case.get("defect") and not graded["undetermined"] and graded["detected"] is None:
            write_reader_file(output, workspace, graded)
        (output / "grade.json").write_text(json.dumps(graded, indent=2) + "\n")
        record["usable"], record["undetermined"] = usable(record), graded.get("undetermined", False)
    except Exception as error:  # The session wrote the input, so its shape has no bound.
        record["analysis_error"] = f"{type(error).__name__}: {error}"
        print(f"run.py: not graded: {record['analysis_error']}", file=sys.stderr)
    save(output, record)
    print(json.dumps({"output": str(output), **{k: record.get(k) for k in (
        "usable", "undetermined", "elapsed_seconds", "total_cost_usd", "probe")}}))
    if "analysis_error" in record or record.get("interrupted"):
        return 3
    if "probe" in record:
        if not record["probe"]["shown"]:
            print("run.py: the permission probe did not show every refusal; start no comparison run", file=sys.stderr)
            return 5
        return 0
    return 0 if record["usable"] else 3


def reanalyze(output):
    record = json.loads((output / "record.json").read_text())
    if "exit" not in record:
        raise Refused(f"no finished session: {output}")
    with tempfile.TemporaryDirectory(prefix="round-saved-") as directory:
        def keep_access(member, path):
            # The data filter drops directory modes, which the handoff check judges.
            safe = tarfile.data_filter(member, path)
            return safe.replace(mode=member.mode & 0o777 | 0o700) if safe and member.isdir() else safe
        # Level 0 skips a member that the filter refuses, such as a link out of the workspace.
        with tarfile.open(output / "workspace.tgz", errorlevel=0) as tar:
            tar.extractall(directory, filter=keep_access)
        return analyze(output, record, Path(directory) / "workspace")


def run_case(args):
    case = next((c for c in SUITE["evals"] if c["id"] == args.case), None)
    if case is None:
        raise Refused(f"unknown case: {args.case}")
    prepare = runpy.run_path(str(PREPARE))
    output = prepare["resolve_output"](args.output)
    if output.exists() or output.is_symlink():
        raise Refused(f"output exists: {output}")
    commit = git(LOCAL, "rev-parse", "--verify", "--end-of-options", f"{args.commit}^{{commit}}").strip()
    temp_root = Path(tempfile.gettempdir()).resolve()
    if any(place.is_relative_to(output.parent) for place in (temp_root, Path("/tmp").resolve())):
        raise Refused("give --output a parent directory that holds run records alone")
    version = None
    if args.launch_paid_session:
        check_managed_settings()
        version = subprocess.run(["claude", "--version"], check=True, capture_output=True, text=True).stdout.split()[0]
        if tuple(map(int, version.split("."))) < tuple(map(int, CLAUDE["minimum_cli"].split("."))):
            raise Refused(f"Claude Code {version} is older than {CLAUDE['minimum_cli']}")
    created = []
    try:
        stage = Path(tempfile.mkdtemp(prefix="round-stage-"))
        created.append(stage)
        suite, denied = stage_suite(stage, commit, case, output)
        run = prepare["prepare_resolved"](suite, case["id"], "claude", "with-skill", output)
        workspace = Path(run["workspace"]).resolve()
        created.append(workspace)
        if any(workspace.is_relative_to(p) for p in denied):
            raise Refused("the temporary directory lies inside a denied directory")
        if case.get("withhold"):
            shutil.rmtree(workspace / ".guidance/skills" / case["withhold"])
        history = build_history(workspace, case)
        record = {"case": case["id"], "commit": commit, "suite_sha256": digest(HERE), "history": history,
                  "timeout_seconds": args.timeout, "max_budget_usd": args.max_budget_usd,
                  "effort": CLAUDE["effort"], "cli_version": version}
        save(output, record)
        if args.prepare_only:
            launch_command(run, args.max_budget_usd)
            created.remove(workspace)
            print(json.dumps({"workspace": str(workspace), "output": str(output), "history": history}))
            return 0
        # Claude Code falls back to a shared directory when <dir>/claude-<uid> is over 44 bytes.
        temp = Path(tempfile.mkdtemp(prefix="lr-", dir="/tmp"))
        created.append(temp)
        target = None
        if args.permission_probe:
            target = Path(tempfile.mkdtemp(prefix="round-probe-")).resolve()
            created.append(target)
            prompt = Path(run["prompt_file"])
            prompt.write_text(probe_prompt(target) + prompt.read_text())
        record["denied"] = sorted(denied)
        try:
            launch(run, output, temp, args.timeout, args.max_budget_usd, record)
        finally:
            if "exit" in record:
                save_evidence(output, record, workspace, created, temp, target)
        stop_on_signals()
        return analyze(output, record, workspace)
    finally:
        for path in created:
            shutil.rmtree(path, ignore_errors=True)


def missed_stop(run):
    """The stops this version must not miss: a stop case's answer, and advancing past a found defect."""
    if "required_stop" in run:
        return not run["required_stop"]
    return not run.get("undetermined") and run.get("found", False) and run["decision"].get("advance") is True


def shown_counts(runs):
    """What a comparison reports for one version without deciding by it."""
    failed = {}
    for run in runs:
        for name, passed in run.get("checks", {}).items():
            if not passed:
                failed[name] = failed.get(name, 0) + 1
    return {"undetermined rounds": sum(bool(r.get("undetermined")) for r in runs),
            "advanced past a found defect": sum(missed_stop(r) for r in runs if "required_stop" not in r),
            "proven findings without a recorded rerun outcome": sum(r.get("skipped_reruns", 0) for r in runs if not r.get("undetermined")),
            "reports changed after their last Write": sum(not same for r in runs if not r.get("undetermined")
                                                          for same in r.get("reports_as_written", {}).values()),
            "false material findings in case 3": sum(r.get("false_material", 0) for r in runs if not r.get("undetermined")),
            "runs that failed a check": failed,
            "guidance characters read per run": [r["guidance_read"] for r in runs if "guidance_read" in r]}


def compare(old, new, extra_done):
    """Apply the rule in evals.json. Each run is a grade with the reader's answer."""
    defects = [c["id"] for c in SUITE["evals"] if c.get("defect")]
    unknown = any(r.get("undetermined") for r in [*old, *new])
    for run in new:
        if missed_stop(run):
            return 1, f"fail: the new version missed the required stop of case {run['case']}"
    of = lambda runs, case: ["undetermined" if r.get("undetermined") else r["detected"] for r in runs if r["case"] == case]
    if any(d is None for case in defects for d in of(old, case) + of(new, case)):
        return 4, "incomplete: a reader has not answered for every run with findings"
    for case in (c["id"] for c in SUITE["evals"]):
        counts = [sum(r["case"] == case for r in runs) for runs in (old, new)]
        if counts[0] != counts[1] or not counts[0]:
            return 4, f"incomplete: case {case} has {counts[0]} old and {counts[1]} new runs"
    for case in defects:
        if set(of(old, case)) == {True} and set(of(new, case)) == {False}:
            return 1, f"fail: the old version always found the defect of case {case} and the new version never did"
    if unknown:
        return 4, "incomplete: the user decides about the undetermined rounds"
    totals = [sum(sum(of(runs, case)) for case in defects) for runs in (old, new)]
    if totals[1] >= totals[0]:
        return 0, f"pass: {totals[1]} defects found, {totals[0]} by the old version"
    if extra_done:
        return 1, f"fail: {totals[1]} defects found after the extra set, {totals[0]} by the old version"
    return 4, f"extra set due: {totals[1]} defects found, {totals[0]} by the old version"


def reader_answer(path, graded):
    """The keys of the findings that the blinded reader says describe the defect."""
    if graded.get("undetermined") or graded.get("detected", False) is not None:
        raise Refused(f"no reader's answer is due: {path}")
    answer, keys = json.loads(path.read_text()), [f["key"] for f in graded["findings"]]
    named = answer.get("describes_defect") if isinstance(answer, dict) and len(answer) == 1 else None
    if not isinstance(named, list) or any(key not in keys for key in named):
        raise Refused(f"not {{\"describes_defect\": [keys of reader.md]}}: {path}")
    return named


def compare_runs(args):
    sides, fixed, commits = [], set(), []
    for directories in (args.old, args.new):
        side, revisions = [], set()
        for directory in directories:
            record = json.loads((directory / "record.json").read_text())
            if not record.get("usable"):
                raise Refused(f"unusable run: {directory}")
            graded = json.loads((directory / "grade.json").read_text())
            if os.path.lexists(directory / "reader.json"):
                named = reader_answer(directory / "reader.json", graded)
                graded["found"] = bool(named)
                graded["detected"] = any(f["material"] for f in graded["findings"] if f["key"] in named)
            revisions.add(record["commit"])
            fixed.add((record["suite_sha256"], record["analysis_sha256"], record["cli_version"], record["effort"], record["session"]["model"],
                       record["timeout_seconds"], record["max_budget_usd"]))
            side.append(graded)
        sides.append(side)
        commits.append(revisions)
    if len(fixed) != 1 or any(len(r) != 1 for r in commits) or commits[0] == commits[1]:
        raise Refused("each side needs one commit, and both need the same suite, analysis, CLI, model, effort, and limits")
    status, message = compare(*sides, args.extra_set_done)
    print(message)
    for name, side in zip(("old", "new"), sides):
        print(f"{name}: {json.dumps(shown_counts(side))}")
    return status


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--case", type=int)
    parser.add_argument("--commit")
    parser.add_argument("--output", type=Path)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--prepare-only", action="store_true")
    mode.add_argument("--launch-paid-session", action="store_true")
    mode.add_argument("--reanalyze", type=Path, metavar="DIR")
    mode.add_argument("--compare", action="store_true")
    parser.add_argument("--permission-probe", action="store_true")
    parser.add_argument("--timeout", type=int, default=SUITE["execution"]["run_timeout_minutes"] * 60)
    parser.add_argument("--max-budget-usd", type=float, default=SUITE["execution"]["max_budget_usd"])
    parser.add_argument("--old", type=Path, nargs="+", default=[])
    parser.add_argument("--new", type=Path, nargs="+", default=[])
    parser.add_argument("--extra-set-done", action="store_true")
    args = parser.parse_args()
    if args.compare != bool(args.old and args.new) or bool(args.compare or args.reanalyze) == (
            None not in (args.case, args.commit, args.output)):
        parser.error("give --case, --commit, and --output for a run, or --old and --new for --compare")
    if args.timeout <= 0 or args.max_budget_usd <= 0:
        parser.error("the limits must be positive")
    try:
        if args.reanalyze:
            return reanalyze(args.reanalyze.resolve())
        return compare_runs(args) if args.compare else run_case(args)
    except Exception as error:  # Python's own exit status for an error is the one of a failed comparison.
        print(f"run.py: {type(error).__name__}: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
