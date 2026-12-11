from cli.summary import summarize


def test_totals_per_category():
    records = [{"category": "food", "amount": 2.5}, {"category": "food", "amount": 1.5}]
    assert summarize(records) == {"food": 4.0}
