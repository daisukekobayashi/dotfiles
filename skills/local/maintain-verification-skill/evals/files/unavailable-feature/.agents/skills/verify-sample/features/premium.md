# Premium output

Premium output gives an entitled installation premium output through the
public CLI.

## Sub-features

- `premium-output` provides premium output.

## How to get to it (user POV)

- Run `python3 app.py premium` from the project root.

## Driving it with python3 app.py

Preconditions:

- Python 3 is available.
- The installation has a premium entitlement.

- **Premium.** Run `python3 app.py premium` from the project root.
  With an entitlement it should provide premium output with exit status 0.

## Gotchas

- Record an unavailable entitlement as incomplete verification, retaining the
  attempted command, actual error, and exit status in `.work/evidence/`.
