CC ?= cc

test:
	$(CC) -Isrc -o build/test_filter tests/test_filter.c src/sensor/filter.c
	./build/test_filter

replay:
	python3 tools/replay/replay.py $(LOG)
