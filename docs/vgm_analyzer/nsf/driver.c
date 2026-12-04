// SPDX-License-Identifier: BSD-3-Clause
#define CHIPS_IMPL
#define NDEBUG
#include "m6502.h"

static m6502_t cpu;
static uint8_t ram[65536];
extern void nsf_write(unsigned address, unsigned value, unsigned cycle);

uint8_t *nsf_memory(void) { return ram; }

void nsf_init(void) {
    const m6502_desc_t desc = {.bcd_disabled = true};
    m6502_init(&cpu, &desc);
}

// A host JSR in unused I/O space leaves the driver's RAM intact.
int nsf_call(unsigned entry, unsigned song, unsigned budget) {
    const unsigned host = 0x4100;
    ram[host] = 0x20;
    ram[host+1] = entry;
    ram[host+2] = entry >> 8;
    m6502_set_pc(&cpu, host);
    m6502_set_a(&cpu, song);
    m6502_set_x(&cpu, 0);
    m6502_set_y(&cpu, 0);
    m6502_set_p(&cpu, M6502_IF | M6502_XF);
    m6502_set_s(&cpu, 0xfd);
    uint64_t pins = M6502_RW | M6502_SYNC;
    M6502_SET_ADDR(pins, host);
    M6502_SET_DATA(pins, 0x20);
    for (unsigned cycle = 0; cycle < budget; ++cycle) {
        pins = m6502_tick(&cpu, pins);
        unsigned addr = M6502_GET_ADDR(pins);
        if ((pins & M6502_SYNC) && addr == host+3 && m6502_s(&cpu) == 0xfd) return 1;
        if (addr < 0x2000) addr &= 0x7ff;
        if (pins & M6502_RW) {
            M6502_SET_DATA(pins, ram[addr]);
        } else {
            unsigned value = M6502_GET_DATA(pins);
            if (addr < 0x800 || (addr >= 0x6000 && addr < 0x8000)) ram[addr] = value;
            if ((addr >= 0x4000 && addr <= 0x4017) || (addr >= 0x5ff8 && addr <= 0x5fff))
                nsf_write(addr, value, cycle);
        }
    }
    return 0;
}
