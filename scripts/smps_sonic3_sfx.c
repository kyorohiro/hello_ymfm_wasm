// SPDX-License-Identifier: BSD-3-Clause
// Local-only check. Feed an unheadered retail image on stdin.
#include <stdio.h>
#include <string.h>
#include <stdint.h>
#include <zlib.h>
#define CHIPS_IMPL
#include "z80.h"
static uint8_t rom[0x200000],ram[8192];
static unsigned word(const uint8_t *p){return p[0]+256*p[1];}
// One record per write or frame boundary. No ROM bytes are exported.
static void emit(int type,int reg,int value){
    putchar(type); putchar(reg); putchar(value);
}
static int frames(int id){
    ram[0x1c28]=1;
    unsigned reg[2]={0};
    for(int frame=-1;frame<600;frame++){
        z80_t cpu;
        z80_init(&cpu);
        cpu.sp=0x1ff0; cpu.a=id;
        ram[cpu.sp+1]=0x70;
        uint64_t pins=z80_prefetch(&cpu,frame<0?0x699:0x38);
        for(int cycle=0;;cycle++){
            if(cycle>100000) return 6;
            pins=z80_tick(&cpu,pins);
            if(!(pins&Z80_MREQ)) continue;
            unsigned a=Z80_GET_ADDR(pins);
            if(pins&Z80_RD){
                if((pins&Z80_M1) && a==(frame<0?0x680:0x7000)) break;
                if((pins&Z80_M1) && a>=7168) return 7;
                uint8_t v=a<8192?ram[a]:a>=32768?rom[0xf0000+a]:0;
                Z80_SET_DATA(pins,v);
            }else if(pins&Z80_WR){
                unsigned v=Z80_GET_DATA(pins),port=(a>>1)&1;
                if(a<8192) ram[a]=v;
                else if(a==0x7f11) emit(2,0,v);
                else if(a>=0x4000 && a<=0x4003){
                    if(a&1) emit(port,reg[port],v);
                    else reg[port]=v;
                }
            }
        }
        unsigned mask=0;
        for(int i=0;i<7;i++) if(ram[0x1df0+48*i]&128) mask|=1<<i;
        emit(3,mask,0);
        if(!mask) return 0;
    }
    return 8;
}
int main(int argc,char **argv){
    uint8_t *driver=rom+0xe6000;
    if(fread(rom,1,sizeof rom,stdin)!=sizeof rom ||
       crc32(0,driver,7168)!=0x60294dc3u ||
       crc32(0,rom+0xf8000,32768)!=0x9afbfd54u) return 1;
    if(argc==2 && !strcmp(argv[1],"--held")){
        memcpy(ram,driver,7168);
        uint8_t *fm4=ram+0x1d00;
        fm4[0]=128; fm4[1]=4; fm4[2]=1; fm4[10]=192; fm4[11]=100;
        ram[0x1c37]=0xd8; ram[0x1c38]=0x17;
        return frames(0x33);
    }
    if(argc==2 && !strcmp(argv[1],"--frames")){
        for(int id=0x33;id<0xe0;id++){
            memset(ram,0,sizeof ram);
            memcpy(ram,driver,7168);
            int result=frames(id);
            if(result && result!=8) return result;
            emit(4,id,result);
        }
        return 0;
    }
    unsigned tracks=0;
    // Two initial toggle states for $33, then each remaining request once.
    for(int run=0;run<174;run++){
        int id=run==0?0x33:0x32+run;
        int entry=run==0?0x34:id;
        memset(ram,0,sizeof ram);
        memcpy(ram,driver,7168);
        ram[0x1c28]=run!=0;
        z80_t cpu;
        z80_init(&cpu);
        cpu.sp=0x1ff0; cpu.a=id;
        uint64_t pins=z80_prefetch(&cpu,0x699);
        for(int cycle=0;;cycle++){
            if(cycle>50000) return 2;
            pins=z80_tick(&cpu,pins);
            if(!(pins&Z80_MREQ)) continue;
            unsigned a=Z80_GET_ADDR(pins);
            if(pins&Z80_RD){
                if((pins&Z80_M1) && a==0x680) break;
                if((pins&Z80_M1) && a>=7168) return 3;
                uint8_t v=a<8192?ram[a]:a>=32768?rom[0xf0000+a]:0;
                Z80_SET_DATA(pins,v);
            }else if((pins&Z80_WR) && a<8192) ram[a]=Z80_GET_DATA(pins);
        }
        const uint8_t *h=rom+0xf0000+word(driver+0x167e + 2*(entry-0x33));
        static const uint8_t ch[]={2,4,5,128,160,192};
        for(int i=0;i<h[3];i++){
            const uint8_t *t=h+4+i*6;
            int slot=0;
            while(slot<6 && ch[slot]!=t[1]) slot++;
            if(slot==6) return 4;
            const uint8_t *s=ram+0x1df0+48*(slot+(slot>=3));
            if(memcmp(t,s,2)||s[2]!=h[2]||memcmp(t+2,s+3,4)||word(s+42)!=word(h)){
                fprintf(stderr,"request %02X slot %d expected %02X got %02X\n",id,slot,t[1],s[1]);
                return 5;
            }
            tracks++;
        }
    }
    printf("173 requests + alternate $33, %u track headers matched\n",tracks);
}
