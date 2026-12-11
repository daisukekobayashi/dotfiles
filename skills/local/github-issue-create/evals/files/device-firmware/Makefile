CC ?= cc

test:
	mkdir -p build
	$(CC) -Isrc -o build/test_filter tests/test_filter.c src/sensor/filter.c
	./build/test_filter

build/filter_host: tools/replay/filter_host.c src/sensor/filter.c src/sensor/filter.h
	mkdir -p build
	$(CC) -Isrc -o build/filter_host tools/replay/filter_host.c src/sensor/filter.c

replay: build/filter_host
	python3 tools/replay/replay.py $(LOG)
