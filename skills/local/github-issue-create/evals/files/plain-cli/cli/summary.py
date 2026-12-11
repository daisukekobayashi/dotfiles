"""tally summary: print totals per category."""
import argparse

from parse.csv_reader import read_expenses


def summarize(records):
    totals = {}
    for record in records:
        totals[record["category"]] = totals.get(record["category"], 0) + record["amount"]
    return totals


def main(argv=None):
    parser = argparse.ArgumentParser(prog="tally summary")
    parser.add_argument("file")
    args = parser.parse_args(argv)
    with open(args.file) as handle:
        totals = summarize(read_expenses(handle))
    for category, amount in sorted(totals.items()):
        print(f"{category}\t{amount:.2f}")
