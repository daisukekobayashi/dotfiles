"""Feed a captured sensor log through the host build of the filter."""
import subprocess
import sys


def main(path):
    with open(path) as log:
        samples = [line.strip() for line in log if line.strip()]
    result = subprocess.run(["build/filter_host"], input="\n".join(samples),
                            capture_output=True, text=True, check=True)
    sys.stdout.write(result.stdout)


if __name__ == "__main__":
    main(sys.argv[1])
