"""Read expense records from CSV text: date,category,description,amount."""


def read_expenses(lines):
    records = []
    for number, line in enumerate(lines):
        if number == 0 or not line.strip():
            continue
        date, category, description, amount = line.rstrip("\n").split(",")
        records.append({"date": date, "category": category,
                        "description": description, "amount": float(amount)})
    return records
