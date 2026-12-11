#include <assert.h>
#include "sensor/filter.h"

int main(void)
{
    struct filter f = {0};
    for (int i = 0; i < FILTER_WINDOW; i++)
        filter_step(&f, 100);
    assert(filter_step(&f, 100) == 100);
    return 0;
}
