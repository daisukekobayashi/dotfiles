import sys


def main(argv):
    upper = "--upper" in argv
    names = [arg for arg in argv if arg != "--upper"]
    if not names:
        print("usage: app.py [--upper] NAME", file=sys.stderr)
        return 2
    text = f"Welcome, {names[0]}!"
    print(text.upper() if upper else text)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
