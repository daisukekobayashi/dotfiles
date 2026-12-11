import unittest

from ledger.core import load_accounts, mask, post


class CoreTest(unittest.TestCase):
    def test_mask_keeps_last_four(self):
        self.assertEqual(mask("12345678"), "****5678")

    def test_post_updates_balance(self):
        accounts = load_accounts([("12345678", 10)])
        self.assertEqual(post(accounts, "12345678", 5), 15)

    def test_post_unknown_account(self):
        with self.assertRaises(KeyError):
            post({}, "12345678", 1)


if __name__ == "__main__":
    unittest.main()
