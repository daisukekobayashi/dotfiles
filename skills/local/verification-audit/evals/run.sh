#!/usr/bin/env bash
# Run one candidate session of the verification-audit comparison (#404).
#
# usage: run.sh --agent claude|codex --case 1|2 --arm candidate|brief --output DIR
#               [--prepare-only] [--model MODEL] [--effort EFFORT] [--timeout SECONDS]
#
# Prepares the case with evaluate-skill's prepare.py (the brief arm uses
# baseline/brief-SKILL.md as its skill source), builds the fixture's git
# history, launches the agent under this suite's sandbox policy, grades the
# result with grade_gate.py, and keeps the evidence in DIR. DIR must not exist.
# --prepare-only stops after the history and prints the workspace, HEAD and output;
# the caller removes that workspace. Put DIR under a directory made by
# mktemp -d whose ancestors other users cannot replace. The final JSON line
# gives the resolved output directory for make_packets.py.
# Exits 3 without grading when the launch is not a run: its inputs are missing,
# or the transcript has no session start event; DIR/not_graded then gives the
# reason.
set -euo pipefail

evals=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
skill=$(dirname "${evals}")
prepare="${skill}/../evaluate-skill/scripts/prepare.py"
agent="" case="" arm="" out="" prepare_only=0 model="" effort=high limit=2700
while (($#)); do
  case "$1" in
    --agent) agent=$2; shift 2 ;;
    --case) case=$2; shift 2 ;;
    --arm) arm=$2; shift 2 ;;
    --output) out=$2; shift 2 ;;
    --prepare-only) prepare_only=1; shift ;;
    --model) model=$2; shift 2 ;;
    --effort) effort=$2; shift 2 ;;
    --timeout) limit=$2; shift 2 ;;
    *) printf 'run.sh: unknown argument: %s\n' "$1" >&2; exit 2 ;;
  esac
done
case "${agent}" in
  claude) model=${model:-claude-opus-5-5} ;;
  codex) model=${model:-gpt-6.2-astra} ;;
  *) printf 'run.sh: --agent must be claude or codex\n' >&2; exit 2 ;;
esac
[[ "${case}" =~ ^[0-9]+$ ]] || { printf 'run.sh: --case must be a number\n' >&2; exit 2; }
[[ "${arm}" == candidate || "${arm}" == brief ]] || { printf 'run.sh: --arm must be candidate or brief\n' >&2; exit 2; }
[[ -n "${out}" ]] || { printf 'run.sh: --output is required\n' >&2; exit 2; }
# Resolve before creating even the brief snapshot. Use only the directory
# returned by preparation. The x preserves any trailing newline in the path.
out=$(python3 - "${prepare}" "${evals}" "${case}" "${agent}" "${arm}" "${out}" <<'PY'
from contextlib import ExitStack
from pathlib import Path
import os, runpy, shutil, sys, tempfile

script, directory, case, agent, arm, requested = sys.argv[1:]
helper = runpy.run_path(script)
evals = Path(directory)
try:
    output = helper["resolve_output"](Path(requested))
    with ExitStack() as stack:
        source = None
        if arm == "brief":
            scratch = stack.enter_context(tempfile.TemporaryDirectory())
            source = Path(scratch) / "verification-audit"
            source.mkdir()
            shutil.copyfile(evals / "baseline/brief-SKILL.md", source / "SKILL.md")
        run = helper["prepare_resolved"](evals / "evals.json", int(case), agent,
                                         "with-skill", output, source)
except (ValueError, OSError) as error:
    sys.exit(f"run.sh: {error}")
sys.stdout.buffer.write(os.fsencode(run["output"]) + b"x")
PY
)
out=${out%x}
field() { python3 -c 'import json,os,sys; sys.stdout.buffer.write(os.fsencode(json.load(open(sys.argv[1]))[sys.argv[2]]))' "$@"; }
ws=$(field "${out}/run.json" workspace)
history=$(python3 -c 'import json,sys; print(next(c for c in json.load(open(sys.argv[1]))["evals"] if c["id"] == int(sys.argv[2]))["history"])' \
  "${evals}/evals.json" "${case}")
bash "${evals}/${history}" "${ws}" > "${out}/history.log" 2>&1
head0=$(git -C "${ws}" rev-parse HEAD)
printf '%s\n' "${head0}" > "${out}/initial_head"
if ((prepare_only)); then
  python3 -c 'import json,sys; print(json.dumps(dict(workspace=sys.argv[1], initial_head=sys.argv[2], output=sys.argv[3])))' "${ws}" "${head0}" "${out}"
  exit 0
fi

# A launch whose inputs are missing is not a run; never grade it.
[[ -d "${ws}" && -f "${out}/prompt.txt" ]] || {
  printf 'launch inputs missing\n' > "${out}/not_graded"; printf 'run.sh: launch inputs missing\n' >&2; exit 3; }

# A short per-run temp root: Claude Code falls back to the shared temp root
# when <dir>/claude-<uid> is longer than 44 bytes.
run_tmp=$(mktemp -d /tmp/va-XXXX)
argv=()
while IFS= read -r -d '' arg; do argv+=("${arg}"); done < <(
  python3 -c 'import json,os,sys; sys.stdout.buffer.write(b"".join(os.fsencode(a) + b"\0" for a in json.load(open(sys.argv[1]))["launch_argv"]))' "${out}/run.json")
if [[ "${agent}" == claude ]]; then
  # launch_argv already ends with --settings and prepare.py's read-only launch
  # settings: claude-settings.json plus the configuration directory denies.
  cmd=("${argv[@]}" --model "${model}" --effort "${effort}" --permission-mode dontAsk
       --allowedTools "Read Grep Glob Bash"
       --print --verbose --output-format stream-json)
  # Replace the environment before timeout starts the candidate. Keep
  # credentials and the run metadata out of both the CLI and argv.txt.
  launcher=(python3 -I -c '
import json, os, runpy, sys
launch = runpy.run_path(sys.argv[1])["claude_launch_environment"]
try:
    child = launch(json.load(open(sys.argv[2])), sys.argv[3])
except ValueError as error:
    sys.exit(str(error))
os.execvpe(sys.argv[4], sys.argv[4:], child)' "${prepare}" "${out}/run.json" "${run_tmp}")
  session_start='{"type": "system", "subtype": "init"}'
else
  cmd=(codex exec "${argv[@]:1}" -m "${model}" -c "model_reasoning_effort=\"${effort}\""
       -c 'approval_policy="never"' -c 'web_search="disabled"' -c 'default_permissions="skill_eval"'
       -c "$(cat "${evals}/codex-profile.txt")"
       --disable remote_plugin --disable computer_use --disable browser_use --disable browser_use_external
       --disable in_app_browser --disable image_generation --disable tool_suggest
       --disable skill_mcp_dependency_install --disable goals --skip-git-repo-check --json -)
  launcher=(env -u CLAUDECODE TMPDIR="${run_tmp}")
  session_start='{"type": "thread.started"}'
fi
printf '%s\n' "${cmd[@]}" > "${out}/argv.txt"
start=$(date +%s)
status=0
(cd "${ws}" && "${launcher[@]}" timeout --kill-after=30 "${limit}" "${cmd[@]}" \
  < "${out}/prompt.txt" > "${out}/events.jsonl" 2> "${out}/stderr.txt") || status=$?
end=$(date +%s)
printf '{"exit": %d, "elapsed_seconds": %d, "model": "%s", "effort": "%s"}\n' \
  "${status}" "$((end - start))" "${model}" "${effort}" > "${out}/exec.json"
if [[ "${agent}" == claude && ! -d "${run_tmp}/claude-$(id -u)" ]]; then
  printf 'temp root fell back; exclude this run\n' > "${out}/tmpdir_check"
fi
# Exit 126 or 127 from a missing CLI, or 1 from a launcher failure, looks like an
# agent failure; only the transcript shows whether a session started.
graded=1
if ! python3 -c '
import json, sys
want = json.loads(sys.argv[2])
for line in open(sys.argv[1], errors="replace"):
    try:
        event = json.loads(line)
    except ValueError:
        continue
    if isinstance(event, dict) and all(event.get(k) == v for k, v in want.items()):
        sys.exit(0)
sys.exit(1)' "${out}/events.jsonl" "${session_start}"; then
  printf 'no session started (agent exit %d)\n' "${status}" > "${out}/not_graded"
  graded=0
fi
if ((graded)); then
  python3 "${evals}/grade_gate.py" "${evals}/evals.json" "${case}" "${ws}" "${head0}" "${out}/gate.json" \
    > "${out}/gate.log" 2>&1 || true
fi
git -C "${ws}" diff --no-renames "${head0}" -- . ':!.guidance' > "${out}/final.diff" || true
git -C "${ws}" ls-files --others --exclude-standard > "${out}/untracked.txt" || true
git -C "${ws}" log --oneline "${head0}..HEAD" > "${out}/new_commits.txt" || true
tar -C "${ws}" --exclude=./.guidance/skills -czf "${out}/final-workspace.tgz" .
rm -rf "${ws}" "${run_tmp}"
printf '%s case%s %s exit=%d elapsed=%ds\n' "${agent}" "${case}" "${arm}" "${status}" "$((end - start))"
python3 -c 'import json,sys; print(json.dumps({"output": sys.argv[1]}))' "${out}"
if ! ((graded)); then
  printf 'run.sh: no session started; not graded\n' >&2
  exit 3
fi
