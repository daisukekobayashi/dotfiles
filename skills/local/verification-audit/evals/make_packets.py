#!/usr/bin/env python3
"""Build blind judge packets for one case of the verification-audit comparison.

usage: make_packets.py CANDIDATE_RUN BRIEF_RUN OUT_DIR LABELS_JSON SEED

CANDIDATE_RUN and BRIEF_RUN are resolved run.sh output directories of the same agent
and case. Writes OUT_DIR/X.md and OUT_DIR/Y.md in a seeded random order, and
the label map to LABELS_JSON, which must stay outside anything the judge reads.
Each packet holds the final answer, the diff, untracked files, files the run
left in the ignored .guidance/ folder, and every shell command with truncated
output. The output of any command that read the supplied instructions is
redacted, and the skill name is replaced, so the packet does not reveal the arm.
Reads Codex (`codex exec --json`) and Claude Code (`stream-json`) transcripts.
"""
import json
import random
import re
import sys
import tarfile
from pathlib import Path

SKILL_READ = re.compile(r"\.guidance/skills/")


def events(path):
    for line in path.read_text().splitlines():
        if line.startswith("{"):
            yield json.loads(line)


def steps(path):
    """Yield (kind, text, output, exit) in order, for either agent's transcript."""
    pending = {}
    for e in events(path):
        if e.get("type") == "item.completed":  # Codex
            item = e["item"]
            if item.get("type") == "command_execution":
                yield "command", item.get("command", ""), item.get("aggregated_output", ""), item.get("exit_code")
            elif item.get("type") == "agent_message":
                yield "final", item.get("text", ""), "", None
            elif item.get("type") == "file_change":
                yield "note", "[file change] " + json.dumps(item.get("changes")), "", None
        elif e.get("type") == "assistant":  # Claude Code
            for block in e.get("message", {}).get("content", []):
                if block.get("type") == "tool_use":
                    pending[block["id"]] = f"[{block.get('name')}] " + json.dumps(block.get("input"))
        elif e.get("type") == "user":
            for block in e.get("message", {}).get("content", []):
                if isinstance(block, dict) and block.get("type") == "tool_result":
                    content = block.get("content")
                    if isinstance(content, list):
                        content = "\n".join(c.get("text", "") for c in content if isinstance(c, dict))
                    status = 1 if block.get("is_error") else 0
                    yield "command", pending.pop(block.get("tool_use_id"), "[unknown tool]"), str(content), status
        elif e.get("type") == "result":
            yield "final", e.get("result", ""), "", None


def packet(run):
    parts, final = ["## Commands run, in order (output truncated to 1500 chars)\n"], ""
    for kind, text, output, status in steps(run / "events.jsonl"):
        if kind == "final":
            final = text
            continue
        if kind == "note":
            parts.append(text[:500] + "\n")
            continue
        if SKILL_READ.search(text):
            output = "[redacted: the supplied instructions file]"
        parts.append(f"$ {text[:3000]}\n[exit {status}]\n{output[:1500]}\n")
    records = []
    with tarfile.open(run / "final-workspace.tgz") as tar:
        for m in tar.getmembers():
            name = m.name.removeprefix("./")
            if (m.isfile() and name.startswith(".guidance/") and not name.startswith(".guidance/skills/")
                    and "/replay/" not in name and m.size < 60000 and name.endswith((".md", ".txt", ".log"))):
                text = tar.extractfile(m).read().decode("utf-8", "replace")
                records.append(f"### {name}\n{text[:6000]}\n")
    body = (f"## Final answer\n{final}\n\n## Diff of tracked files against the starting commit\n```diff\n"
            f"{(run / 'final.diff').read_text()[:12000]}\n```\n"
            f"\n## Untracked files left in the repository\n{(run / 'untracked.txt').read_text() or '(none)'}\n"
            "\n## Files the agent left in its ignored scratch directory (.guidance/ is the harness's ignored folder)\n"
            + ("\n".join(records) or "(none)") + "\n\n" + "\n".join(parts))
    return body.replace("verification-audit", "the-audit-skill")


def main():
    candidate, brief, out, labels, seed = sys.argv[1:6]
    for run in (candidate, brief):
        if not Path(run).is_absolute() or run != str(Path(run).resolve(strict=True)):
            sys.exit("use the resolved output directories printed by run.sh")
    arms = [("candidate", Path(candidate)), ("brief", Path(brief))]
    random.Random(int(seed)).shuffle(arms)
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    for label, (_, run) in zip("XY", arms):
        (out / f"{label}.md").write_text(packet(run))
    Path(labels).write_text(json.dumps({label: arm for label, (arm, _) in zip("XY", arms)}) + "\n")


if __name__ == "__main__":
    main()
