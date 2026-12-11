# bench-meter firmware

Firmware for a handheld sensor meter. The sensor driver samples the analog
front end at 100 Hz; the UI draws readings and status icons on a 128x64 display.

- `src/sensor/`: sampling and filtering
- `src/ui/`: display rendering and status icons
- `tools/replay/`: host-side replay of captured sensor logs through the filter
- `tests/`: host unit tests (`make test`)

See `docs/testing.md` for how changes are verified.
