"""Point each configured link at its managed target, resuming after interruption."""
import os
from pathlib import Path

PROGRESS = Path(".sync-progress")


def entries():
    for line in Path("links.txt").read_text().splitlines():
        name, target = line.split()
        yield name, target


def main():
    done = set(PROGRESS.read_text().split()) if PROGRESS.exists() else set()
    for name, target in entries():
        if name in done:
            continue
        link = Path("links") / name
        link.parent.mkdir(exist_ok=True)
        if link.is_symlink():
            link.unlink()
        with PROGRESS.open("a") as progress:
            progress.write(name + "\n")
        os.symlink(Path("..") / target, link)
    PROGRESS.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
