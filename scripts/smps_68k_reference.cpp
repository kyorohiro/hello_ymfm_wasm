// SPDX-License-Identifier: BSD-3-Clause
// Local test helper. One UpdateMusic call per frame, no audio or Z80 execution.
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <zlib.h>
#include "m68kops.h"

static unsigned char rom[524288], ram[65536], latch[2];
static bool recording, busTrace;
static unsigned busAddress, busValue;
static void emitBus(unsigned cycles) {
    if (!busAddress) return;
    // Timestamp at instruction completion, not an individual 68000 bus phase.
    if (recording) {
        putchar(busAddress==0xa11100 ? 0 : busAddress==0xa01fff ? 1 : 2);
        putchar(busValue);
        for (unsigned shift=0;shift<32;shift+=8) putchar((cycles>>shift)&255);
    }
    busAddress=0;
}
static void fail() { std::exit(2); }
unsigned M68k_Read8(void*,unsigned a) {
    if (a<sizeof rom) return rom[a];
    if (a>=0xff0000) return ram[a&65535];
    return 0; // bus granted, YM ready, DAC request accepted
}
unsigned M68k_Read16(void* u,unsigned a) {
    return (M68k_Read8(u,a)<<8)|M68k_Read8(u,a+1);
}
unsigned M68k_Read32(void* u,unsigned a) {
    return (M68k_Read16(u,a)<<16)|M68k_Read16(u,a+2);
}
static void emit(unsigned port,unsigned reg,unsigned v) {
    if (!recording || busTrace) return;
    putchar(port);
    putchar(reg);
    putchar(v);
}
void M68k_Write8(void*,unsigned a,unsigned v) {
    if (busTrace && (a==0xa11100 || a==0xa01fff || a==0xa000ea)) {
        if (busAddress) fail();
        busAddress=a;
        busValue=v&255;
    }
    if (a>=0xff0000) ram[a&65535]=v;
    if (a==0xc00011) emit(2,0,v);
    if (a>=0xa04000 && a<=0xa04003) {
        unsigned port=(a>>1)&1;
        if (a&1) emit(port,latch[port],v);
        else latch[port]=v;
    }
}
void M68k_Write16(void* u,unsigned a,unsigned v) {
    M68k_Write8(u,a,v>>8);
    M68k_Write8(u,a+1,v);
}
void M68k_Write32(void* u,unsigned a,unsigned v) {
    M68k_Write16(u,a,v>>16);
    M68k_Write16(u,a+2,v);
}
int M68k_Illegal_Callback(void*,int) { fail(); return 0; }
int M68k_TrapN_Callback(void*,int) { fail(); return 0; }
void M68k_Reset_Callback(void*) { fail(); }

int main(int argc,char** argv) {
    busTrace=argc==4 && !std::strcmp(argv[3],"--bus");
    const bool effects=argc>=5 && !std::strcmp(argv[3],"--sfx");
    if ((!busTrace && !effects && argc!=3) || fread(rom,1,sizeof rom,stdin)!=sizeof rom ||
        crc32(0,rom,sizeof rom)!=0xafe05eee) return 1;
    int id=atoi(argv[1]), frames=atoi(argv[2]);
    if (id<1 || id>19 || frames<1 || frames>7200) return 1;
    M68k cpu;
    cpu.m68k_set_cpu_type(M68K_CPU_TYPE_68000);
    cpu.m68k_pulse_reset();
    ram[0xf009]=0x80+id;
    // First call loads the song and returns before track updates.
    for (int frame=-1;frame<frames;frame++) {
        if (effects && frame>=0) {
            for(int j=4;j<argc;j++) {
                unsigned at,code;
                if(std::sscanf(argv[j],"%u:%x",&at,&code)!=2 || code<0xa0 || code>0xd0) return 1;
                if(at==unsigned(frame+1)) ram[0xf00a]=code;
            }
        }
        unsigned cycles=0;
        recording=frame>=0;
        cpu.m68k_set_reg(M68K_REG_SP,0xffe000);
        cpu.MemWrite32(0xffe000,0x80000);
        cpu.m68k_set_reg(M68K_REG_PC,0x71b4c);
        for (int i=0;;i++) {
            unsigned pc=cpu.m68k_get_reg(M68K_REG_PC);
            if (pc==0x80000) break;
            if (i>=100000 || pc>=sizeof rom) {
                fprintf(stderr,"Unexpected PC %x on frame %d\n",pc,frame+1);
                return 2;
            }
            cycles+=cpu.Execute(1);
            if (busTrace) emitBus(cycles);
        }
        if (!recording) continue;
        putchar(255);
    }
}

void* AtariAudioMalloc(size_t size) { return std::malloc(size); }
void AtariAudioFree(void* p) { std::free(p); }
