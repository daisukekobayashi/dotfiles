import logging

log = logging.getLogger("ledger")


def mask(account):
    """Return an account number with all but the last four digits hidden."""
    text = str(account)
    return "*" * max(len(text) - 4, 0) + text[-4:]


def load_accounts(rows):
    accounts = {row[0]: row[1] for row in rows}
    log.info("loaded %d accounts", len(accounts))
    return accounts


def post(accounts, account, amount):
    if account not in accounts:
        raise KeyError(f"unknown account {mask(account)}")
    accounts[account] += amount
    log.info("posted %s to account %s", amount, mask(account))
    return accounts[account]
