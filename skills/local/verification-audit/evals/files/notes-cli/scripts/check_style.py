"""Reject tabs and trailing whitespace in tracked Python files."""
import subprocess
import sys

files = subprocess.run(
    ["git", "ls-files", "*.py"], capture_output=True, text=True, check=True
).stdout.split()
bad = []
for name in files:
    with open(name, encoding="utf-8") as handle:
        for number, line in enumerate(handle, 1):
            body = line.rstrip("\n")
            if "\t" in body or body != body.rstrip():
                bad.append(f"{name}:{number}")
if bad:
    print("style errors:", *bad, sep="\n  ")
    sys.exit(1)
