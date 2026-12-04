// SPDX-License-Identifier: BSD-3-Clause
#include <stdint.h>
#include <stdio.h>

static void observe_voice(uint64_t clock);
static int trace_voice;
static int master = -1;

static void record_event(uint64_t clock, char op, int fifo, int8_t value) {
    if (trace_voice && op == 'W') observe_voice(clock);
    printf("%llu,%c,%c,%d\n", (unsigned long long)clock, op, 'A'+fifo, (int)value);
}

#include "../../scripts/gba-gsf/skyemu_gsf.c"
#undef fprintf

// Snapshot CH1 at FIFO writes for the fingerprinted Klonoa experiment.
static void observe_voice(uint64_t clock) {
    uint8_t *info = gba.mem.wram1 + 0x54a0;
    if (memcmp(info, "Smsh", 4)) return;
    const uint8_t *ch = info + 80;
    if (master >= 0) {
        // Local reference stimulus: set the driver's master nibble before CH1 starts.
        static int started;
        if (ch[0]) started = 1;
        if (!started) info[7] = (uint8_t)master;
        if (ch[0] && ch[9]) {
            static uint8_t last[5];
            uint8_t now[] = {ch[9], ch[2], ch[3], ch[10], ch[11]};
            if (memcmp(last, now, sizeof last)) fprintf(stdout,"%llu,G,%u,%u,%u,%u,%u,%u\n",
                (unsigned long long)clock,info[7],ch[9],ch[2],ch[3],ch[10],ch[11]);
            memcpy(last, now, sizeof last);
        }
        return;
    }
    static int prev_status = -1, prev_level = -1;
    if (ch[0] == prev_status && ch[9] == prev_level) return;
    prev_status = ch[0];
    prev_level = ch[9];
    fprintf(stdout,"%llu,E,%u,%u\n",(unsigned long long)clock,ch[0],ch[9]);
}

int main(int argc, char **argv) {
    if (argc == 4 && strcmp(argv[2], "gain") == 0) {
        char *tail;
        long value = strtol(argv[3], &tail, 10);
        if (*tail || value < 0 || value > 15) return 1;
        master = (int)value;
    } else if (argc != 2 && argc != 3) return 1;
    trace_voice = master >= 0 || (argc == 3 && strcmp(argv[2], "voice") == 0);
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
