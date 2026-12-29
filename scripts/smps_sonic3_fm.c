// SPDX-License-Identifier: BSD-3-Clause
// Local-only retail track or combined IM1 update. stdin: driver + mapped 32 KiB.
// Record per-tick YM and PSG writes, voice fetch addresses and next track PC.
#include <stdint.h>
#include <string.h>
#include <stdio.h>
#include <stdlib.h>
#include <zlib.h>
#define CHIPS_IMPL
#include "z80.h"

enum { RET=0x7000 };
static uint8_t mem[65536];
static void record(unsigned type,unsigned a,unsigned b) {
    putchar(type); putchar(a); putchar(b);
}
// Replay a snapshot on an uninterrupted CPU. Map synthetic DPCM while
// polling and the original music bank while servicing IM1.
static uint8_t snapshot[8192],probe[32768];
static int window(int start,int hold,int knuckles) {
    const unsigned poll=knuckles?0x109a:0x1072;
    uint8_t ram[8192];
    memcpy(ram,snapshot,sizeof ram);
    ram[0x1c30]=1;
    z80_t cpu;
    z80_init(&cpu);
    cpu.sp=0x1ff0;
    cpu.im=1;
    uint64_t pins=z80_prefetch(&cpu,poll);
    int handler=0,reg=0,accepted=0;
    for(int cycle=0;cycle<start+4*59659;cycle++) {
        if(cycle>=start && (cycle-start)%59659==0) {
            // Compare dropping a busy edge with holding INT through ACK.
            record(11,(cycle-start)/59659,handler);
            if(hold || !handler) pins|=Z80_INT;
        }
        pins=z80_tick(&cpu,pins);
        if((pins&Z80_IORQ) && (pins&Z80_M1)) {
            pins&=~Z80_INT;
            handler=1;
            accepted++;
        }
        if(!(pins&Z80_MREQ)) continue;
        unsigned a=Z80_GET_ADDR(pins);
        if(pins&Z80_RD) {
            if(pins&Z80_M1) {
                if(a>=7168) return 6;
                if(a>=poll-0x10 && a<poll+0x7c) handler=0;
            }
            uint8_t byte=a<8192?ram[a]:a>=32768 && !handler?probe[a-32768]:mem[a];
            Z80_SET_DATA(pins,byte);
        } else if(pins&Z80_WR) {
            unsigned value=Z80_GET_DATA(pins);
            if(a<8192) ram[a]=value;
            else if(a==0x4000) reg=value;
            else if(!handler && a==0x4001) {
                record(12,reg,value);
                record(13,cycle,cycle>>8);
                record(14,cycle>>16,0);
            }
        }
    }
    record(15,hold+(start==520?1:0),accepted);
    return 0;
}
int main(int argc,char **argv) {
    if(argc!=4 || fread(mem,1,7168,stdin)!=7168 ||
       fread(mem+32768,1,32768,stdin)!=32768) return 1;
    int all=argv[2][0]=='A';
    unsigned hash=crc32(0,mem,7168);
    int knuckles=hash==0xa64b864du;
    if(knuckles ? !all : hash!=0x60294dc3u) return 1;
    int psg=argv[2][0]=='P',dac=argv[2][0]=='D';
    unsigned T=dac?0x1c40:psg?0x1d60:0x1c70;
    unsigned start=atoi(argv[1]),ch=atoi(argv[2]+psg),ticks=atoi(argv[3]);
    if(start<32768 || start>65536-34 || ch<(!dac && !all) || ch>(dac?0:psg?3:6) || ticks<1 || ticks>7200) return 2;
    const uint8_t *h=mem+start;
    if(psg && (h[2]>7 || ch>h[3] || start+6+4*h[2]+6*ch>65536)) return 2;
    const uint8_t *p=h+6+(psg?4*h[2]+6*(ch-1):4*ch);
    mem[0x1c37]=h[0]; mem[0x1c38]=h[1];
    if(all && (!h[2] || h[2]>7 || h[3]>3 || start+6+4*h[2]+6*h[3]>65536)) return 2;
    if(!all) {
        mem[T]=128; mem[T+1]=dac?6:psg?0x80+32*(ch-1):ch-1+(ch>=4); mem[T+2]=h[4];
        mem[T+3]=p[0]; mem[T+4]=p[1]; mem[T+5]=p[2]; mem[T+6]=p[3];
        if(psg) {mem[T+7]=p[4]; mem[T+8]=p[5];}
        mem[T+9]=48; mem[T+10]=192; mem[T+11]=1;
    }
    if(all) {
        for(int i=1;i<256;i+=2) probe[i]=0x81;
        probe[0x100]=4; probe[0x102]=4; probe[0x104]=0x82;
        for(int i=0;i<1024;i++) probe[0x200+i]=15*(i%16)+15;
    }
    unsigned reg[2]={0};
    for(int tick=all?-1:0;tick<(int)ticks && (all || (mem[T]&128));tick++) {
        if(all && mem[0x1c16]==255) {record(8,0,255);break;}
        if(all && tick>=0) memcpy(snapshot,mem,sizeof snapshot);
        z80_t cpu;
        z80_init(&cpu);
        cpu.ix=T; cpu.sp=0x1ff0;
        for(int i=0;i<8;i+=2) {mem[cpu.sp+i]=0;mem[cpu.sp+i+1]=RET>>8;}
        // Enter the header loader once, then the IM1 handler on each frame.
        if(tick<0) cpu.hl=cpu.iy=start;
        uint64_t pins=z80_prefetch(&cpu,all?(tick<0?(knuckles?0x61e:0x60e):0x38):dac?0xb7a:0x1e6);
        for(int cycle=0;;cycle++) {
            if(cycle>100000) return 3;
            pins=z80_tick(&cpu,pins);
            if(!(pins&Z80_MREQ)) continue;
            unsigned a=Z80_GET_ADDR(pins);
            if(pins&Z80_RD) {
                if(pins&Z80_M1) {
                    if(a==RET) {
                        if(all && tick>=0) {
                            if((tick==0 || cycle+13>59659) && window(1000,0,knuckles)) return 6;
                            if(cycle+13>59659 && (window(520,0,knuckles) || window(520,1,knuckles))) return 6;
                            record(6,cycle,cycle>>8);
                            record(9,cycle>>16,mem[0x1c16]);
                        }
                        break;
                    }
                    if(a==(knuckles?0x4b9:0x4b6)) record(2,cpu.l,cpu.h);
                    if(a>=7168) return 4;
                }
                uint8_t byte=mem[a];
                Z80_SET_DATA(pins,byte);
            } else if(pins&Z80_WR) {
                unsigned value=Z80_GET_DATA(pins);
                if(all && a==0x6000) continue;
                if((dac || all) && a==0x1c30) record(5,0,value);
                if(a<8192) mem[a]=value;
                else if(a==0x7f11) record(4,0,value);
                else if(a>=0x4000 && a<0x4004) {
                    unsigned port=(a>>1)&1;
                    if(a&1) record(port,reg[port],value);
                    else reg[port]=value;
                } else {fprintf(stderr,"write %x pc %x\n",a,cpu.pc);return 5;}
            }
        }
        if(all) {
            if(tick<0) continue;
            for(int t=0x1c40;t<0x1df0;t+=48) {
                if(mem[t]&128) record(7,mem[t+3],mem[t+4]);
                else record(7,0,0);
                record(10,mem[t]&128,mem[t]&128?mem[t+11]:0);
            }
            record(3,mem[0x1c13],mem[0x1c24]);
            continue;
        }
        if(mem[T]&128) record(3,mem[T+3],mem[T+4]);
        else record(3,0,0);
    }
    return 0;
}
