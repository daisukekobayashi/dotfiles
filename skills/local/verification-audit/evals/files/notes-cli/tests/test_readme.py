import re
import unittest
from pathlib import Path

from notes.cli import COMMANDS


class ReadmeTest(unittest.TestCase):
    def test_command_list_matches(self):
        text = Path(__file__).resolve().parent.parent.joinpath("README.md").read_text()
        section = text.split("## Commands", 1)[1].split("##", 1)[0]
        listed = tuple(re.findall(r"^- `(\w+)", section, re.M))
        self.assertEqual(listed, COMMANDS)


if __name__ == "__main__":
    unittest.main()
