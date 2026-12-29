// SPDX-License-Identifier: BSD-3-Clause
// Local-only check. Feed an unheadered retail image on stdin.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <zlib.h>
#define CHIPS_IMPL
#include "z80.h"
static uint8_t rom[0x200000],ram[8192],remote[3*32768];
static int lock_on;
static unsigned word(const uint8_t *p){return p[0]+256*p[1];}
// One record per write or frame boundary. No ROM bytes are exported.
static void emit(int type,int reg,int value){
    putchar(type); putchar(reg); putchar(value);
}
static int knuckles,staff_probe;
static int cue_window,cue_frame,fx_frame,fx_id;
static int run_frames(int id,int second,int delay,const uint8_t (*batch)[3],int count){
    const int entering_one_up=!id && ram[0x1c16]==0 && ram[0x1c0a]==0x2a;
    const int special=ram[0x1c16]==0x29 || ram[0x1c16]==0xff;
    ram[0x1c28]=1;
    unsigned reg[2]={0},bank=0;
    for(int frame=id?-1:0;frame<620;frame++){
        if(cue_frame && frame==cue_frame) ram[0x1c0a]=0x2a;
        if(fx_id && frame==fx_frame) ram[0x1c0a]=fx_id;
        if(frame>=0 && frame<count) memcpy(ram+0x1c0a,batch[frame],3);
        int load=frame<0 || (frame==delay && second);
        if(frame==delay && second) id=second;
        z80_t cpu;
        z80_init(&cpu);
        cpu.sp=0x1ff0; cpu.a=id;
        ram[cpu.sp+1]=0x70;
        uint64_t pins=z80_prefetch(&cpu,load?(knuckles?0x6a9:0x699):0x38);
        for(int cycle=0;;cycle++){
            if(cycle>250000) return 6;
            pins=z80_tick(&cpu,pins);
            if(!(pins&Z80_MREQ)) continue;
            unsigned a=Z80_GET_ADDR(pins);
            if(pins&Z80_RD){
                if(staff_probe && (pins&Z80_M1) && a==0x5db){
                    emit(9,cpu.a,ram[cpu.sp+1]);
                    return 0;
                }
                if(entering_one_up && (pins&Z80_M1) && a==(knuckles?0x5cc:0x5be))
                    return ram[0x1c16]==0x29?0:12;
                // Stop after the host scan and before restoring an empty backup.
                if(special && (pins&Z80_M1)){
                    if(a==(knuckles?0x4e2:0x4df)) return 11;
                    if(a==(knuckles?0x183:0x187)) return 0;
                }
                if((pins&Z80_M1) && a==(load?(knuckles?0x690:0x680):0x7000) && (!load || cpu.sp==0x1ff0)) break;
                if((pins&Z80_M1) && a>=7168) return 7;
                // IM1 switches between the SFX and music windows via $6000.
                unsigned page=cue_frame?(bank&127):31;
                if(a>=32768 && page>=64 && (!lock_on || page<0x59 || page>0x5b)) return 15;
                uint8_t v=a<8192?ram[a]:a<32768?0:
                    page>=64?remote[32768*(page-0x59)+(a&32767)]:rom[32768*page+(a&32767)];
                Z80_SET_DATA(pins,v);
            }else if(pins&Z80_WR){
                unsigned v=Z80_GET_DATA(pins),port=(a>>1)&1;
                if(a==0x6000) bank=(bank>>1)|((v&1)<<8);
                if(cue_frame && a==0x1c30) emit(5,0,v);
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
        if(cue_frame){
            emit(6,ram[0x1c16],ram[0x1c29]);
            emit(7,ram[0x1c13],ram[0x1c24]);
            for(int t=0x1c40;t<0x1df0;t+=48) emit(8,ram[t+6],ram[t+11]);
            emit(3,mask,ram[0x1c0a]);
            if(frame==cue_frame+cue_window-1) return 0;
            continue;
        }
        if(!id && (ram[0x1c0a] || ram[0x1c0b] || ram[0x1c0c])) return 10;
        emit(3,mask,load);
        if(frame==delay && second){second=0;frame--;continue;}
        if(!mask && !second && frame+1>=count) return 0;
    }
    return 8;
}
static int frames(int id,int second,int delay){
    return run_frames(id,second,delay,NULL,0);
}
int main(int argc,char **argv){
    uint8_t *driver=rom+0xe6000;
    if(fread(rom,1,sizeof rom,stdin)!=sizeof rom ||
       crc32(0,rom+0xf8000,32768)!=0x9afbfd54u) return 1;
    // Knuckles music occupies the Sonic 3 driver location in bank $1C.
    uint8_t external[7168];
    size_t size=fread(external,1,sizeof external,stdin);
    if(size && size!=sizeof external) return 1;
    if(size) driver=external;
    unsigned hash=crc32(0,driver,7168);
    knuckles=hash==0xa64b864du;
    if(size ? !knuckles : hash!=0x60294dc3u) return 1;
    if(knuckles && argc==2 && !strcmp(argv[1],"--staff-roll")){
        memcpy(ram,driver,7168);
        ram[0x1c0a]=0xdc;
        staff_probe=1;
        return frames(0,0,0);
    }
    if((argc==4 || argc==6) && !strcmp(argv[1],"--oneup")){
        size_t extra=fread(remote,1,sizeof remote,stdin);
        if(extra && (!knuckles || extra!=sizeof remote)) return 1;
        lock_on=extra!=0;
        int music=atoi(argv[2]);
        cue_frame=atoi(argv[3]);
        cue_window=(knuckles?220:196)+135;
        if(argc==6){
            fx_frame=atoi(argv[4]); fx_id=atoi(argv[5]);
            if(fx_frame<1 || fx_frame==cue_frame || fx_frame>cue_frame+cue_window-1 || fx_id<51 || fx_id>223 || (knuckles && fx_id==0xdc)) return 14;
        }
        if(music<1 || music>(knuckles?51:50) || music==42 || cue_frame<1 || cue_frame>260) return 13;
        memcpy(ram,driver,7168);
        ram[0x1c0a]=music==51?0xdc:music;
        return frames(0,0,0);
    }
    if(argc==2 && !strcmp(argv[1],"--special")){
        memcpy(ram,driver,7168);
        ram[0x1c0a]=0x2a;
        if(frames(0,0,0) || ram[0x1c16]!=0x29) return 12;
        for(int mode=0;mode<2;mode++){
            for(int first=0;first<256;first++){
                memset(ram,0,sizeof ram);
                memcpy(ram,driver,7168);
                ram[0x1c16]=mode?0xff:0x29;
                ram[0x1c0a]=first;
                ram[0x1c0b]=0x33;
                ram[0x1c0c]=0xdf;
                int result=frames(0,0,0);
                if(result) return result;
                emit(ram[0x1c0a],ram[0x1c0b],ram[0x1c0c]);
            }
        }
        return 0;
    }
    if(argc==2 && !strcmp(argv[1],"--chain")){
        for(int mode=0;mode<3;mode++){
            for(int id=0x33;id<0xe0;id++){
                if(knuckles && id==0xdc) continue; // music request
                memset(ram,0,sizeof ram);
                memcpy(ram,driver,7168);
                const uint8_t batches[][3][3]={
                    {{id,0,0},{id,0,0},{id,0,0}},
                    {{0x36,0x33,id},{id,0x42,0x33},{0x35,id,0}},
                    {{0xbc,id,0},{0xab,id,0},{id,0xbc,0xab}}
                };
                int result=run_frames(0,0,0,batches[mode],3);
                if(result) return result;
                emit(4,mode,id);
            }
        }
        return 0;
    }
    if(argc==2 && !strcmp(argv[1],"--noise-change")){
        const uint8_t modes[]={0,0xe0,0xe1,0xe2,0xe3,0xe4,0xe5,0xe6,0xe7};
        for(int wait=1;wait<=22;wait++){
            for(unsigned k=0;k<sizeof modes*sizeof modes;k++){
                memset(ram,0,sizeof ram);
                memcpy(ram,driver,7168);
                uint8_t *t=ram+0x1dc0;
                t[0]=128; t[1]=192; t[2]=1; t[4]=128; t[11]=wait;
                if(k>=sizeof modes){t[0]|=1; t[26]=modes[k/sizeof modes];}
                uint8_t test[]={0xf3,modes[k%sizeof modes],0x81,100,0xf2};
                memcpy(rom+0xf8000,test,sizeof test);
                ram[0x1c0a]=0x42;
                int result=frames(0,0,0);
                if(result) return result;
                emit(4,wait,k);
            }
        }
        return 0;
    }
    if(argc==2 && !strcmp(argv[1],"--host")){
        for(int mode=0;mode<4;mode++){
            for(int id=0x33;id<0xe0;id++){
                if(knuckles && id==0xdc) continue; // music request
                memset(ram,0,sizeof ram);
                memcpy(ram,driver,7168);
                uint8_t requests[][3]={{0x33,id,0x35},{id,0,0x35},{0,0x36,id},{id,id,id}};
                memcpy(ram+0x1c0a,requests[mode],3);
                int result=frames(0,0,0);
                if(result) return result;
                emit(4,mode,id);
            }
        }
        return 0;
    }
    if(argc==2 && !strcmp(argv[1],"--change")){
        const int waits[]={2,37,38,39};
        for(unsigned j=0;j<sizeof waits/sizeof waits[0];j++){
            int wait=waits[j];
            for(int voice=0;voice<35;voice++){
                memset(ram,0,sizeof ram);
                memcpy(ram,driver,7168);
                uint8_t *t=ram+0x1d00;
                t[0]=128; t[1]=4; t[2]=1; t[4]=128; t[10]=192; t[11]=wait;
                ram[0x1c37]=0xd8; ram[0x1c38]=0x17;
                uint8_t test[]={0xef,voice,0x81,100,0xf2};
                memcpy(rom+0xf8000,test,sizeof test);
                ram[0x1c0a]=0x33;
                int result=frames(0,0,0);
                if(result) return result;
                emit(4,wait,voice);
            }
        }
        return 0;
    }
    if(argc==2 && !strcmp(argv[1],"--noise")){
        memcpy(ram,driver,7168);
        uint8_t *t=ram+0x1dc0;
        t[0]=129; t[1]=192; t[2]=1; t[11]=200; t[26]=0xe5;
        return frames(0x42,0,0);
    }
    if(argc==3 && !strcmp(argv[1],"--pairs")){
        int delay=atoi(argv[2]);
        if(delay<1 || delay>120) return 9;
        const int first[]={0x33,0x35,0x36,0x39,0x3b,0x42,0x53,0xab,0xbc};
        for(unsigned i=0;i<=sizeof first/sizeof first[0];i++){
            for(int id=0x33;id<0xe0;id++){
                memset(ram,0,sizeof ram);
                memcpy(ram,driver,7168);
                int initial=i==sizeof first/sizeof first[0]?id:first[i];
                int result=frames(initial,id,delay);
                if(result) return result;
                emit(4,initial,id);
            }
        }
        return 0;
    }
    if(argc==2 && !strcmp(argv[1],"--held")){
        memcpy(ram,driver,7168);
        uint8_t *fm4=ram+0x1d00;
        fm4[0]=128; fm4[1]=4; fm4[2]=1; fm4[10]=192; fm4[11]=100;
        ram[0x1c37]=0xd8; ram[0x1c38]=0x17;
        return frames(0x33,0,0);
    }
    if(argc==2 && !strcmp(argv[1],"--frames")){
        for(int id=0x33;id<0xe0;id++){
            memset(ram,0,sizeof ram);
            memcpy(ram,driver,7168);
            int result=frames(id,0,0);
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
