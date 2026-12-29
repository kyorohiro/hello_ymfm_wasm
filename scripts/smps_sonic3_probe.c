// SPDX-License-Identifier: BSD-3-Clause
// Local retail Z80 routine probes. No game code or audio assets included.
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include <zlib.h>
#define CHIPS_IMPL
#include "z80.h"

static uint8_t mem[65536];
enum { TRACK=0x1c70, RETURN=0x7000, VOICE=0x4b6 };
static int run(unsigned pc,unsigned value,unsigned base) {
    z80_t cpu;
    z80_init(&cpu);
    cpu.ix=TRACK;
    cpu.sp=0x1ff0;
    cpu.hl=base;
    cpu.a=value;
    cpu.de=0x7800;
    mem[0x7800]=value;
    for(unsigned i=0;i<2;i++) {
        mem[cpu.sp+i*2]=i;
        mem[cpu.sp+i*2+1]=RETURN>>8;
    }
    uint64_t pins=z80_prefetch(&cpu,pc);
    for(int i=0;i<50000;i++) {
        pins=z80_tick(&cpu,pins);
        if(!(pins&Z80_MREQ)) continue;
        unsigned a=Z80_GET_ADDR(pins);
        if(pins&Z80_RD) {
            if((pins&Z80_M1) && (a==RETURN || a==RETURN+1 || a==VOICE))
                return a==RETURN+1?-1:cpu.hl;
            uint8_t byte=mem[a];
            Z80_SET_DATA(pins,byte);
        } else if(pins&Z80_WR) mem[a]=Z80_GET_DATA(pins);
    }
    return -2;
}
int main(void) {
    if(fread(mem,1,7168,stdin)!=7168 || crc32(0,mem,7168)!=0x60294dc3u) return 1;
    for(int id=1;id<=8;id++) {
        memset(mem+TRACK,0,48);
        mem[TRACK+7]=id;
        for(int i=0;i<128;i++) {
            int result=run(0x03c6,0,0x400);
            if(result== -2) return 2;
            printf("%d\n",result);
            if(result<0) break;
        }
    }
    for(int psg=0;psg<=1;psg++) {
        mem[TRACK+1]=psg?0x80:0;
        mem[0x7801]=7;
        if(run(0xd5d,3,0)<0 || mem[TRACK+7]!=(psg?3:7)) return 3;
        if(run(0xd65,6,0)<0 || mem[TRACK+7]!=6) return 4;
        if(run(0xe83,0,0)<0 || mem[TRACK+7]!=6) return 5;
    }
    mem[TRACK+1]=0;
    for(int id=0;id<128;id++) {
        mem[0x1c37]=0x80;
        mem[0x1c38]=0xa4;
        if(run(0xd10,id,0)!=0xa480+25*id) return 6;
        mem[0x7801]=0x81;
        unsigned ptr=mem[0x161a]+256*mem[0x161b];
        mem[ptr]=0xd8;
        mem[ptr+1]=0x17;
        if(run(0xd10,128+id,0)!=0x17d8+25*id) return 7;
    }
    // Synthetic controls at index 0. Vary low RAM independently of the table.
    memset(mem+TRACK,0,48);
    mem[TRACK+7]=1;
    mem[0x130e]=0;
    mem[0x130f]=0x72;
    mem[0x7200]=0x82;
    mem[0x7201]=7;
    mem[0x7202]=3;
    mem[1]=2;
    if(run(0x03c6,0,100)!=103) return 8;
    mem[TRACK+0x25]=0;
    mem[0x7200]=0x84;
    if(run(0x03c6,0,100)!=109) return 9;
    return 0;
}
