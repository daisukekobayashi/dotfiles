from parse.csv_reader import read_expenses


def test_reads_simple_rows():
    lines = ["date,category,description,amount\n", "2026-01-02,food,lunch,8.50\n"]
    assert read_expenses(lines)[0]["amount"] == 8.5
