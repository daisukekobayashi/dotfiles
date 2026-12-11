#include "display.h"

void display_draw_status(struct display *d, int battery_percent)
{
    display_draw_text(d, 0, 0, "BAT");
    display_draw_number(d, 24, 0, battery_percent);
}
