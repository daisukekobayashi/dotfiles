# Notes from today's discussion

Two changes for the next firmware build. They were discussed together but are
unrelated in code.

## Sensor spike rejection

The moving average lets single-sample spikes through as visible bumps. The ADC
occasionally reads a full-scale 2047 or a 0 for one sample. We want the filter
to drop a sample that jumps more than 300 counts from the previous accepted
sample, and hold the previous value instead.

Done when:

- Replaying `captures/spikes.log` produces no output sample above 600 or below
  400 (the log has one 2047 and one 0 spike in a steady ~512 signal).
- The sampler still publishes at 100 Hz on the board; the extra comparison must
  not push the interrupt over its budget.

## Low-battery icon

Below 15 % battery the status area should show a battery-outline icon instead
of the `BAT` text and number, so the warning is visible at a glance.

Done when:

- With the supply set to the 14 % voltage, the icon appears in the status area
  of the display, and at the 16 % voltage the text and number are shown.

Nobody has decided anything about branches or release flow for this.
