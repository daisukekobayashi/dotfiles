#include "filter.h"

/* Moving average over the last FILTER_WINDOW samples. */
int filter_step(struct filter *f, int sample)
{
    f->sum += sample - f->window[f->pos];
    f->window[f->pos] = sample;
    f->pos = (f->pos + 1) % FILTER_WINDOW;
    return f->sum / FILTER_WINDOW;
}
