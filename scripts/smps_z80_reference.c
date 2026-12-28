// SPDX-License-Identifier: BSD-3-Clause
// Optional local laboratory tool. stdin = final driver, then a 1 MiB ROM, then the expected SM2.
// stdout = nine-byte records (interrupt LE16, device, register, value, absolute cycle LE32).
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#define CHIPS_IMPL
#include "z80.h"

static uint8_t ram[8192], rom[1<<20];
static unsigned stamp;
static void emit(unsigned frame,unsigned port,unsigned reg,unsigned value) {
    uint8_t data[]={frame,frame>>8,port,reg,value,stamp,stamp>>8,stamp>>16,stamp>>24};
    fwrite(data,1,sizeof data,stdout);
}
int main(int argc,char **argv) {
    if(argc!=4 && (argc<5 || argc%2==0)) return 1;
    int id=atoi(argv[1]), frames=atoi(argv[2]);
    if(id<129 || id>159 || frames<1 || frames>7200) return 1;
    if(fread(ram,1,4872,stdin)!=4872 || fread(rom,1,sizeof rom,stdin)!=sizeof rom) return 2;
    uint8_t song[32768];
    size_t len=fread(song,1,sizeof song,stdin);
    unsigned entry=ram[0x11f5+id-129];
    unsigned base=0xf0000+((entry&128)<<8);
    unsigned ptr=base+2*(entry&31);
    unsigned off=base+rom[ptr]+((rom[ptr+1]&127)<<8);
    unsigned address=(entry&32) ? (0x8000 | (off-base)) : 0x1380;
    if(address!=strtoul(argv[3],NULL,10)) return 6;
    if(!len || (entry&32 ? off+len>sizeof rom || memcmp(rom+off,song,len) : len>2048)) return 3;
    // Optional ordered pairs of SFX ID + 256 * slot and interrupt.
    uint8_t requests[7201][3]={0};
    for(int i=5;i<argc;i+=2) {
        int code=atoi(argv[i]), slot=code/256, id=code%256, when=atoi(argv[i+1]);
        if(id<129 || id>240 || slot>2 || when<1 || when>=frames || requests[when][slot]) return 8;
        requests[when][slot]=id;
    }
    int previous=argc>=5?atoi(argv[4]):0;
    if(previous && (previous<129 || previous>159)) return 7;
    z80_t cpu;
    uint64_t pins=z80_init(&cpu);
    unsigned bank=0,irq=0,reg[2]={0};
    for(int frame=previous?-42:-2;frame<frames+60 && irq<=frames;frame++) {
        if(frame==-40) ram[0x1b89]=previous;
        if(frame==0) ram[0x1b89]=id;
        for(int cycle=0;cycle<59659;cycle++) {
            if(cycle<160) pins|=Z80_INT;
            else pins&=~Z80_INT;
            stamp++;
            pins=z80_tick(&cpu,pins);
            if((pins&(Z80_IORQ|Z80_M1))==(Z80_IORQ|Z80_M1)) {
                if(frame>=0) emit(++irq,3,0,0);
                if(argc>5 && irq>0 && irq<=frames) {
                    unsigned active=0;
                    for(int j=0;j<6;j++) active|=(ram[0x1b98+(10+j)*42]>>7)<<j;
                    unsigned flags=(ram[0x1b91]?1:0)|(ram[0x1b8e]?2:0);
                    emit(irq,7,flags,active);
                    emit(irq,8,0,ram[0x1b80]);
                    for(int slot=0;slot<3;slot++) {
                        unsigned addr=0x1b89+slot;
                        // Observe what survived the previous interrupt before new host writes.
                        if(ram[addr]) emit(irq,6,slot,ram[addr]);
                        if(requests[irq][slot]) ram[addr]=requests[irq][slot];
                    }
                }
                if(irq==2 && !(entry&32) && memcmp(ram+0x1380,song,len)) return 4;
                Z80_SET_DATA(pins,0xff);
            }
            if(!(pins&Z80_MREQ)) continue;
            unsigned a=Z80_GET_ADDR(pins);
            if(pins&Z80_RD) {
                uint8_t v=a<0x4000?ram[a&8191]:a>=0x8000?rom[(bank*32768+(a&32767))&0xfffff]:0;
                if(argc>5 && a>=0xee91 && a<0xef33 && bank==31 && (a&1)) emit(irq,5,0,160+(a-0xee91)/2);
                if(a>=0x124f && a<0x1271 && (a&1)) emit(irq,4,0,0x81+(a-0x124f)/2);
                Z80_SET_DATA(pins,v);
            } else if(pins&Z80_WR) {
                unsigned v=Z80_GET_DATA(pins);
                if(a<0x4000) ram[a&8191]=v;
                else if(a==0x6000) bank=(bank>>1)|((v&1)<<8);
                else if(a==0x7f11) emit(irq,2,0,v);
                else if(a<0x4004) {
                    unsigned p=(a>>1)&1;
                    if(a&1) emit(irq,p,reg[p],v);
                    else reg[p]=v;
                }
            }
        }
    }
    if(irq<frames+1) return 5;
    return ferror(stdout);
}
