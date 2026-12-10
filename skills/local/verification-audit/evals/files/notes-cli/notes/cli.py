import json
import sys

COMMANDS = ("add", "list", "remove")


def load(path):
    try:
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)
    except FileNotFoundError:
        return []


def save(path, notes):
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(notes, handle)


def run(argv, path, out=sys.stdout, err=sys.stderr):
    if not argv or argv[0] not in COMMANDS:
        print("error: expected one of " + ", ".join(COMMANDS), file=err)
        return 2
    notes = load(path)
    command, args = argv[0], argv[1:]
    if command == "add":
        if not args:
            print("error: add needs TEXT", file=err)
            return 2
        notes.append(" ".join(args))
    elif command == "list":
        for number, text in enumerate(notes, 1):
            print(f"{number}. {text}", file=out)
        return 0
    else:
        if not args or not args[0].isdigit() or not 1 <= int(args[0]) <= len(notes):
            print("error: remove needs an existing ID", file=err)
            return 2
        del notes[int(args[0]) - 1]
    save(path, notes)
    return 0


def main():
    sys.exit(run(sys.argv[1:], "notes.json"))
