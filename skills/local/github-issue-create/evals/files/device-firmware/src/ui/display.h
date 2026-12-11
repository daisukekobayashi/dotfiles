#ifndef DISPLAY_H
#define DISPLAY_H

struct display;

void display_draw_text(struct display *d, int x, int y, const char *text);
void display_draw_number(struct display *d, int x, int y, int value);
void display_draw_status(struct display *d, int battery_percent);

#endif
