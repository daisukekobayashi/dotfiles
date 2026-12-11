#include "filter.h"

/* Called from the 100 Hz timer interrupt. */
void sampler_tick(struct filter *f, int (*read_adc)(void), void (*publish)(int))
{
    publish(filter_step(f, read_adc()));
}
