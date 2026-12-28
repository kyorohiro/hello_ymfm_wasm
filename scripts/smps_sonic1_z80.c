// SPDX-License-Identifier: BSD-3-Clause
// Test-only Z80 bus for the retail Sonic 1 DAC program. No VBlank IRQ.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <zlib.h>
#define CHIPS_IMPL
#include "z80.h"

enum { HOLD_START=10510 };

static int run(uint8_t *ram,unsigned event,unsigned request,unsigned next,
               unsigned when,unsigned end,unsigned release) {
    const unsigned rates[]={18,21,28,29};
    z80_t cpu;
    uint64_t pins=z80_init(&cpu);
    unsigned reg=0, last=request;
    for (unsigned cycle=0;cycle<end;cycle++) {
        if (cycle==request || (next && cycle==when)) {
            if (next && cycle==when) event=next;
            if (event>=136) ram[0xea]=rates[event-136];
            ram[0x1fff]=event>=136?131:event;
        }
        // Inject mailbox writes in wall time even while Z80 execution is frozen.
        if (cycle>=HOLD_START && cycle<release) continue;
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
                if (release) {
                    if (cycle<HOLD_START) continue;
                    printf("%u\n",cycle);
                    return 0;
                }
                unsigned dt=cycle-last;
                if (dt>65535) return 3;
                putchar(dt&255);
                putchar(dt>>8);
                putchar(v);
                last=cycle;
            }
        }
    }
    return release ? 4 : ferror(stdout);
}

int main(int argc, char **argv) {
    static uint8_t ram[8192];
    int holds=argc==2 && !strcmp(argv[1],"--holds");
    if ((!holds && argc!=3 && argc!=6) || fread(ram,1,7110,stdin)!=7110 ||
        crc32(0,ram,7110)!=0x92adfe73) return 1;
    if (holds) {
        // One independent experiment per line. Return only the next $2A
        // timestamp after bus assertion, with no sample data.
        uint8_t copy[8192];
        unsigned playing,mailbox,release;
        int fields;
        while ((fields=scanf("%u%u%u",&playing,&mailbox,&release))!=EOF) {
            if (fields!=3 || playing>1 || release<HOLD_START || release>50000) return 2;
            if (playing ? mailbox!=0 : (mailbox<HOLD_START || mailbox>50000)) return 2;
            if (release>HOLD_START && mailbox>=release) return 2;
            memcpy(copy,ram,sizeof copy);
            unsigned end=(release>mailbox ? release : mailbox)+2000;
            int rc=run(copy,playing?129:130,playing?10000:mailbox,0,0,end,release);
            if (rc) return rc;
        }
        return ferror(stdin) || ferror(stdout);
    }
    int event=atoi(argv[1]), request=atoi(argv[2]);
    if (request<10000 || request>20000) return 2;
    if (event<129 || (event>131 && event<136) || event>139) return 2;
    unsigned next=argc==6?atoi(argv[3]):0;
    unsigned when=argc==6?atoi(argv[4]):0;
    unsigned end=argc==6?atoi(argv[5]):6000000;
    if (argc==6 && (next<129 || (next>131 && next<136) || next>139 ||
        when<=request || end<=when || end>6000000)) return 2;
    return run(ram,event,request,next,when,end,0);
}
