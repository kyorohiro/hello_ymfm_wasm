// SPDX-License-Identifier: BSD-3-Clause
#include <stdint.h>
#include <stdio.h>

static void record_event(uint64_t clock, char op, int fifo, int8_t value) {
    printf("%llu,%c,%c,%d\n", (unsigned long long)clock, op, 'A'+fifo, (int)value);
}

#include "../../scripts/gba-gsf/skyemu_gsf.c"
#undef fprintf

int main(int argc, char **argv) {
    if (argc != 2) return 1;
    char *end;
    long blocks = strtol(argv[1], &end, 10);
    if (*end || blocks < 1 || blocks > 4096) return 1;
    size_t capacity = 32u * 1024 * 1024;
    uint8_t *rom = malloc(capacity);
    if (!rom) return 2;
    size_t size = fread(rom, 1, capacity, stdin);
    if (ferror(stdin) || fgetc(stdin) != EOF || !gsf_open(rom, size)) return 2;
    int16_t output[4096];
    for (long block = 0; block < blocks; ++block)
        if (gsf_render(output, 2048, 0, NULL, NULL) != 2048) return 3;
    return fflush(stdout) != 0;
}
