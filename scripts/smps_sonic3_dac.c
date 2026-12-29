// SPDX-License-Identifier: BSD-3-Clause
// Isolate the retail DAC polling loop. Feed only synthetic sample bytes.
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <zlib.h>
#define CHIPS_IMPL
#include "z80.h"

static uint8_t mem[65536];
int main(int argc,char **argv) {
    if((argc!=2 && argc!=4 && argc!=5) || fread(mem,1,7168,stdin)!=7168) return 1;
    unsigned hash=crc32(0,mem,7168);
    if(hash!=0x60294dc3u && hash!=0xa64b864du) return 1;
    int rate=atoi(argv[1]);
    if(rate<0 || rate>255) return 2;
    mem[0x1c30]=1;
    mem[0x8000]=0x00; mem[0x8001]=0x81;
    mem[0x8100]=rate; mem[0x8101]=16; mem[0x8104]=0x82;
    for(int i=0;i<16;i++) mem[0x8200+i]=16*i+(15-i);
    int irq=argc>=4?atoi(argv[2]):-1;
    int request=argc>=4?atoi(argv[3]):0;
    if(request) {
        mem[0x8002]=0x10; mem[0x8003]=0x81;
        mem[0x8110]=4; mem[0x8111]=1; mem[0x8114]=0x83;
        mem[0x8300]=0x21;
        mem[0x1c40]=128; mem[0x1c41]=6; mem[0x1c42]=1;
        mem[0x1c44]=0x90; mem[0x1c4b]=1;
        mem[0x9000]=0x82; mem[0x9001]=10;
    }
    z80_t cpu;
    z80_init(&cpu);
    cpu.sp=0x1ff0;
    uint64_t pins=z80_prefetch(&cpu,hash==0xa64b864du?0x109a:0x1072);
    cpu.im=1;
    int reg=0,accepted=0;
    for(int cycle=0;cycle<150000;cycle++) {
        if(cycle==irq) pins|=Z80_INT;
        pins=z80_tick(&cpu,pins);
        if((pins&Z80_IORQ) && (pins&Z80_M1)) {
            pins&=~Z80_INT;
            accepted++;
        }
        if(!(pins&Z80_MREQ)) continue;
        unsigned a=Z80_GET_ADDR(pins);
        if(pins&Z80_RD) {
            if((pins&Z80_M1) && a>=7168) return 3;
            // Optional diagnostic: stop at the first bank read outside the synthetic track.
            if(argc==5 && a>=32768 && a!=0x9000 && a!=0x9001) {
                printf("pointer %04x\n",a);
                return accepted!=1;
            }
            uint8_t byte=mem[a];
            Z80_SET_DATA(pins,byte);
        } else if(pins&Z80_WR) {
            unsigned value=Z80_GET_DATA(pins);
            if(a==0x6000) continue;
            if(a<8192) mem[a]=value;
            else if(a==0x4000) reg=value;
            else if(a==0x4001) {
                printf("%d %d %d\n",cycle,reg,value);
                if(reg==43 && !value) return accepted!=(irq>=0) || mem[0x1c30]!=0;
            } else return 4;
        }
    }
    return 5;
}
