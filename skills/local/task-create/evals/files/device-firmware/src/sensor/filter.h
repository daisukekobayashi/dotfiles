#ifndef FILTER_H
#define FILTER_H

#define FILTER_WINDOW 4

struct filter {
    int window[FILTER_WINDOW];
    int pos;
    int sum;
};

int filter_step(struct filter *f, int sample);

#endif
