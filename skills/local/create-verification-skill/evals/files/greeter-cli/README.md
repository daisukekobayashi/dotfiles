# Greeter

Requires Python 3, with no external packages or services.
Run commands from this directory.

`python3 app.py greet Ada` must print exactly `Hello, Ada!` and exit successfully.

`python3 app.py stats` prints `Visits: <count>` from the visit records in
`data/visits.json`. This checkout ships no visit data, so the command exits with
status 66 and an explanatory message until `data/visits.json` exists.

Keep product source and this contract unchanged when adding verification.
