// SPDX-License-Identifier: BSD-3-Clause
// Adapted from MAME multipcm.cpp and gew.cpp, copyright Miguel Angel Horna.
// See NOTICE and LICENSE for references and terms.
#include "tetorica/multipcm.h"
#include <math.h>
#include <string.h>

enum { OFF, ATTACK, DECAY, SUSTAIN, RELEASE };
typedef struct {
    uint8_t reg[11], stage, bits;
    uint32_t id, address, length, loop, step; uint64_t phase;
    int prev, level, env, delta[5];
    uint16_t pm, am;
} voice;

struct multipcm {
    const uint8_t *rom;
    uint32_t size, bank[2], slot, reg, banked;
    voice slots[28];
    float volume[128], envelope[1024], pan[9], pitch[8][256], tremolo[8][256];
    uint32_t lfo[8];
};

static const double times[64] = {
	0,          0,          0,          0,
	6222.95,    4978.37,    4148.66,    3556.01,
	3111.47,    2489.21,    2074.33,    1778.00,
	1555.74,    1244.63,    1037.19,    889.02,
	777.87,     622.31,     518.59,     444.54,
	388.93,     311.16,     259.32,     222.27,
	194.47,     155.60,     129.66,     111.16,
	97.23,      77.82,      64.85,      55.60,
	48.62,      38.91,      32.43,      27.80,
	24.31,      19.46,      16.24,      13.92,
	12.15,      9.75,       8.12,       6.98,
	6.08,       4.90,       4.08,       3.49,
	3.04,       2.49,       2.13,       1.90,
	1.72,       1.41,       1.18,       1.04,
	0.91,       0.73,       0.59,       0.50,
	0.45,       0.45,       0.45,       0.45
};

uint32_t multipcm_size(void) { return sizeof(multipcm); }
void multipcm_init(multipcm *c, uint32_t clock) {
    static const double freq[]={.168,2.019,3.196,4.206,5.215,5.888,6.224,7.066};
    static const double cents[]={0,3.378,5.065,6.750,10.114,20.170,40.180,79.307};
    static const double db[]={0,.4,.8,1.5,3,6,12,24};
    memset(c,0,sizeof(*c));
    for(unsigned i=0;i<28;i++)c->slots[i].step=1u<<21;
    c->bank[0]=0x100000;
    c->bank[1]=0x180000;
    for(int i=0;i<128;i++) c->volume[i]=.25*pow(10,-.375*i/20);
    for(int i=0;i<1024;i++) c->envelope[i]=pow(10,(i-1024)*96./20480);
    for(int i=0;i<7;i++) c->pan[i]=pow(10,-3.*i/20);
    for(int d=0;d<8;d++) {
        c->lfo[d]=clock ? freq[d]*65536*224/clock : 0;
        for(int i=0;i<256;i++){
            int p=i<64 ? 2*i : i<128 ? 255-2*i : i<192 ? 256-2*i : 2*i-511;
            c->pitch[d][i]=pow(2,cents[d]*p/(128*1200));
            c->tremolo[d][i]=pow(10,-db[d]*(i<128?255-2*i:2*i-256)/5120);
        }
    }
}
void multipcm_rom(multipcm *c,const uint8_t *data,uint32_t size){
    c->rom=data;
    c->size=data?size:0;
}
void multipcm_bank(multipcm *c,unsigned mask,uint16_t page){
    if(!(mask&3))return;
    c->banked=1;
    uint32_t base=(page&0xfff8u)<<16;
    if(mask&2) c->bank[0]=base;
    if(mask&1) c->bank[1]=base | ((mask&3)==3 ? 0x80000 : 0);
}
static uint8_t read8(const multipcm *c,uint32_t a){return a<c->size?c->rom[a]:0;}
static void rates(voice *v){
    const uint8_t *r=v->reg;
    int oct=r[3]>>4, scale=r[9]>>4;
    int shift=scale==15?0:2*((oct>=8?oct-16:oct)+scale)+((r[3]>>3)&1);
    int rate[]={0,r[7]>>4,r[7]&15,r[8]&15,r[9]&15};
    for(int i=ATTACK;i<=RELEASE;i++){
        int n=rate[i]==15?63:rate[i]?4*rate[i]+shift:0;
        if(n>63)n=63;
        v->delta[i]=n<4?0:i==ATTACK && n==63?67108864:
            (int)(67108864/(times[n]*44.1*(i==ATTACK?1:14.32833)));
    }
}
static void start(voice *v){
    v->stage=v->length?ATTACK:OFF;
    v->phase=0;
    v->prev=0;
    v->level=(v->reg[5]>>1)*4096;
    v->env=351<<16;
    rates(v);
}
void multipcm_write(multipcm *c,unsigned port,uint8_t value){
    // Sega banking also occurs as VGM B5 writes, without any C3 command.
    // 0x10 selects a 1 MiB pair. 0x11 and 0x12 select independent halves.
    if(port==0x10){multipcm_bank(c,3,value<<4);return;}
    if(port==0x11 || port==0x12){
        multipcm_bank(c,port==0x11?2:1,value<<3);
        return;
    }
    if(port==1){
        unsigned s=value&31;
        c->slot=(s&7)==7?28:s-(s>>3);
        return;
    }
    if(port==2){c->reg=value;return;}
    if(port || c->slot>=28 || c->reg>=11)return;
    voice *v=&c->slots[c->slot];
    uint8_t *r=v->reg;
    r[c->reg]=value;
    switch(c->reg){
    case 1:{
        v->id=value+256*(r[2]&1);
        unsigned a=v->id*12;
        if(a+12>c->size){v->length=0;v->stage=OFF;break;}
        const uint8_t *h=c->rom+a;
        v->bits=h[0]&64?12:8;
        v->address=((h[0]&63)<<16)|(h[1]<<8)|h[2];
        v->loop=h[3]*256+h[4];
        v->length=65536-h[5]*256-h[6];
        memcpy(r+6,h+7,5);
        if(v->stage)start(v);
        break;
    }
    case 2: case 3:{
        int octave=((r[3]>>4)+7)%16-8;
        unsigned base=(1024+64*(r[3]&15)+(r[2]>>2))*4096;
        v->step=octave<0?base>>-octave:base<<octave;
        break;
    }
    case 4:
        if(value&128)start(v);
        else if(v->stage)v->stage=(r[9]&15)==15?OFF:RELEASE;
        break;
    case 5: if(value&1)v->level=(value>>1)*4096;break;
    case 7: case 8: case 9: rates(v);break;
    }
}
static uint32_t address(const multipcm *c,const voice *v){
    unsigned a=v->address;
    return c->banked && (a&0x100000)?c->bank[(a>>19)&1]+(a&0x7ffff):a;
}
uint32_t multipcm_get(const multipcm *c,unsigned ch,unsigned field){
    if(ch>=28)return 0;
    const voice *v=&c->slots[ch];
    const unsigned info[]={!!v->stage,v->id,address(c,v),v->length,v->loop,v->bits,
        v->step,v->reg[0]>>4,v->level>>12,v->phase>>22,v->stage,
        v->stage?v->env>>16:0,v->reg[7],v->reg[8],v->reg[9],v->reg[6],v->reg[10],
        c->lfo[(v->reg[6]>>3)&7],v->pm,v->am};
    return field<=MP_AM_PHASE?info[field]:0;
}
int multipcm_decode(const multipcm *c,unsigned ch,unsigned i){
    if(ch>=28 || i>=c->slots[ch].length)return 0;
    const voice *v=&c->slots[ch];
    unsigned a=address(c,v);
    if(v->bits==8)return (int8_t)read8(c,a+i)*256;
    a+=3*(i/2);
    int lo=read8(c,a+1);
    return (int8_t)read8(c,a+2*(i&1))*256+((i&1)?lo&240:(lo&15)*16);
}

static void advance_envelope(voice *v){
    int delta=v->delta[v->stage];
    if(v->stage==ATTACK){
        v->env+=((int64_t)((0x817<<15)-v->env)*delta)>>24;
        if(v->env>=1023<<16){v->env=1023<<16; v->stage=DECAY;}
    }else{
        v->env-=delta;
        if(v->env<=0){v->env=0;if(v->stage==RELEASE)v->stage=OFF;}
        if(v->stage==DECAY && (v->env>>22)<=15-(v->reg[8]>>4))v->stage=SUSTAIN;
    }
}

void multipcm_envelope(const multipcm *c,unsigned ch,uint16_t *out,
                       unsigned points,unsigned stride,unsigned hold_frames){
    if(ch>=28 || !out)return;
    voice v=c->slots[ch];
    start(&v);
    unsigned frame=0;
    for(unsigned i=0;i<points;i++){
        out[i]=v.stage?v.env>>16:0;
        for(unsigned j=0;j<stride && v.stage;j++){
            if(frame++==hold_frames)v.stage=(v.reg[9]&15)==15?OFF:RELEASE;
            if(v.stage)advance_envelope(&v);
        }
    }
}

void multipcm_render(multipcm *c,float *l,float *r,unsigned frames,uint32_t mute){
    if(l && r){memset(l,0,frames*sizeof(float));memset(r,0,frames*sizeof(float));}
    for(unsigned ch=0;ch<28;ch++){
        voice *v=&c->slots[ch];
        if(!v->stage)continue;
        unsigned pan=v->reg[0]>>4;
        float left=pan<=8?c->pan[pan]:1, right=pan>=8?c->pan[16-pan]:1;
        int pm=v->reg[6]&7,am=v->reg[10]&7,inc=c->lfo[(v->reg[6]>>3)&7];
        int dest=(v->reg[5]>>1)*4096;
        for(unsigned i=0;i<frames && v->stage;i++){
            unsigned pos=v->phase>>22;
            int next=multipcm_decode(c,ch,pos);
            float sample=v->prev+(next-v->prev)*((v->phase&4194303)/4194304.f);
            if(pm)v->pm+=inc;
            if(am)v->am+=inc;
            v->phase+=pm?(uint32_t)(v->step*c->pitch[pm][v->pm>>8]):v->step;
            if((v->phase>>22)!=pos)v->prev=next;
            if((v->phase>>22)>=v->length){
                if(v->loop>=v->length)v->stage=OFF;
                else {
                    uint64_t base=(uint64_t)v->loop<<22;
                    v->phase=base+(v->phase-base)%((uint64_t)(v->length-v->loop)<<22);
                }
            }
            advance_envelope(v);
            if(l && r && !(mute&(1u<<ch))){
                sample*=c->volume[v->level>>12]*c->envelope[v->env>>16]*c->tremolo[am][v->am>>8]/32768;
                l[i]+=sample*left;
                r[i]+=sample*right;
            }
            if(v->level<dest)v->level=dest-v->level<76?dest:v->level+76;
            else if(v->level>dest)v->level=v->level-dest<152?dest:v->level-152;
        }
    }
}
