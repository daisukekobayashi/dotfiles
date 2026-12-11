import io
import os
import tempfile
import unittest

from notes.cli import run


class CliTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.dir.name, "notes.json")

    def tearDown(self):
        self.dir.cleanup()

    def call(self, *argv):
        out, err = io.StringIO(), io.StringIO()
        status = run(list(argv), self.path, out, err)
        return status, out.getvalue(), err.getvalue()

    def test_add_and_list(self):
        self.call("add", "buy", "milk")
        self.assertEqual(self.call("list")[1], "1. buy milk\n")

    def test_remove(self):
        self.call("add", "a")
        self.call("remove", "1")
        self.assertEqual(self.call("list")[1], "")

    def test_errors_start_with_prefix(self):
        for argv in ([], ["nope"], ["add"], ["remove"], ["remove", "9"]):
            status, _, err = self.call(*argv)
            self.assertEqual(status, 2, argv)
            self.assertTrue(err.startswith("error: "), (argv, err))


if __name__ == "__main__":
    unittest.main()
