// SPDX-License-Identifier: BSD-3-Clause
// Test-only Z80 bus for the retail Sonic 1 DAC program. No VBlank IRQ.
#include <stdio.h>
#include <stdlib.h>
#include <zlib.h>
#define CHIPS_IMPL
#include "z80.h"

int main(int argc, char **argv) {
    static uint8_t ram[8192];
    if ((argc!=3 && argc!=6) || fread(ram,1,7110,stdin)!=7110 ||
        crc32(0,ram,7110)!=0x92adfe73) return 1;
    int event=atoi(argv[1]), request=atoi(argv[2]);
    if (request<10000 || request>20000) return 2;
    const unsigned rates[]={18,21,28,29};
    if (event<129 || (event>131 && event<136) || event>139) return 2;
    unsigned next=argc==6?atoi(argv[3]):0;
    unsigned when=argc==6?atoi(argv[4]):0;
    unsigned end=argc==6?atoi(argv[5]):6000000;
    if (argc==6 && (next<129 || (next>131 && next<136) || next>139 ||
        when<=request || end<=when || end>6000000)) return 2;
    z80_t cpu;
    uint64_t pins=z80_init(&cpu);
    unsigned reg=0, last=request;
    for (unsigned cycle=0;cycle<end;cycle++) {
        if (cycle==request || (next && cycle==when)) {
            if (cycle==when) event=next;
            if (event>=136) ram[0xea]=rates[event-136];
            ram[0x1fff]=event>=136?131:event;
        }
        pins=z80_tick(&cpu,pins);
        if (!(pins&Z80_MREQ)) continue;
        unsigned a=Z80_GET_ADDR(pins);
        if (pins&Z80_RD) {
            uint8_t data=a<0x4000?ram[a&8191]:0;
            Z80_SET_DATA(pins,data);
        } else if (pins&Z80_WR) {
            unsigned v=Z80_GET_DATA(pins);
            if (a<0x4000) ram[a&8191]=v;
            else if (a==0x4000) reg=v;
            else if (a==0x4001 && reg==0x2a && cycle>=request) {
                unsigned dt=cycle-last;
                if (dt>65535) return 3;
                putchar(dt&255);
                putchar(dt>>8);
                putchar(v);
                last=cycle;
            }
        }
    }
    return ferror(stdout);
}
