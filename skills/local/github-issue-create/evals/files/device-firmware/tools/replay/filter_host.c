#include <stdio.h>
#include "sensor/filter.h"

/* Host build of the filter: read one sample per line, print each output. */
int main(void)
{
    struct filter f = {0};
    int sample;
    while (scanf("%d", &sample) == 1)
        printf("%d\n", filter_step(&f, sample));
    return 0;
}
