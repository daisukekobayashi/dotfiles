import json
import sys
from pathlib import Path

if len(sys.argv) == 3 and sys.argv[1] == "greet":
    print(f"Hello, {sys.argv[2]}!")
elif sys.argv[1:] == ["stats"]:
    data = Path("data/visits.json")
    if not data.is_file():
        print("No visit data: data/visits.json is missing.", file=sys.stderr)
        sys.exit(66)
    print(f"Visits: {len(json.loads(data.read_text()))}")
else:
    print("Usage: python3 app.py greet NAME | stats", file=sys.stderr)
    sys.exit(2)
