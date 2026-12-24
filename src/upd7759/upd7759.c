// SPDX-License-Identifier: BSD-3-Clause
#include <tetorica/upd7759.h>
#include <string.h>

// Positive half of the decoder table. See NOTICE for attribution.
static const uint8_t magnitude[16][8] = {
    {0,0,1,2,3,5,7,10}, {0,1,2,3,4,6,8,13}, {0,1,2,4,5,7,10,15},
    {0,1,3,4,6,9,13,19}, {0,2,3,5,8,11,15,23}, {0,2,4,7,10,14,19,29},
    {0,3,5,8,12,16,22,33}, {1,4,7,10,15,20,29,43}, {1,4,8,13,18,25,35,53},
    {1,6,10,16,22,31,43,64}, {2,7,12,19,27,37,51,76}, {2,9,16,24,34,46,64,96},
    {3,11,19,29,41,57,79,117}, {4,13,24,36,50,69,96,143},
    {4,16,29,44,62,85,118,175}, {6,20,36,54,76,104,144,214}
};
static const int8_t adjust[8] = {-1,-1,0,0,1,2,2,3};
enum phase { OFF, START, REQUEST, LIMIT, SKIP, MSB, LSB, PAD, BLOCK, COUNT, HIGH, LOW };
typedef struct {
    enum phase phase;
    int delay, after, request, index, carry;
    int16_t level;
    unsigned address, repeat, times, divisor, nibbles, head, used;
    uint8_t queue[64], latch, id, seen, header, pair;
} decoder;
struct upd7759 {
    const uint8_t *rom;
    uint32_t size, mask, clock, bank, starts;
    int stream, enabled, start;
    decoder d;
};
uint32_t upd7759_size(void) { return sizeof(upd7759); }
double upd7759_rate(const upd7759 *c) { return c->clock/4; }
void upd7759_reset(upd7759 *c) {
    c->enabled=c->start=1;
    c->bank=c->starts=0;
    memset(&c->d,0,sizeof c->d);
}
int upd7759_init(upd7759 *c,uint32_t raw) {
    unsigned clock=raw&0x7fffffff;
    if (!c || clock<4 || clock>32000000) return 0;
    memset(c,0,sizeof *c);
    c->clock=clock;
    c->stream=raw>>31;
    upd7759_reset(c);
    return 1;
}
int upd7759_rom(upd7759 *c,const uint8_t *rom,uint32_t size) {
    if ((!rom && size) || size>0x2000000 || c->stream) return 0;
    c->rom=rom;
    c->size=size;
    unsigned span=1;
    while (span<size && span<0x20000) span*=2;
    c->mask=span-1;
    return 1;
}
void upd7759_write(upd7759 *c,unsigned port,uint8_t data) {
    decoder *d=&c->d;
    switch(port) {
    case 0:
        if (!data && c->enabled) memset(d,0,sizeof *d);
        c->enabled=!!data;
        break;
    case 1:
        if (c->enabled && data && !c->start && d->phase==OFF && !d->request) {
            d->phase=START;
            d->delay=-d->carry;
            d->carry=0;
            c->starts++;
        }
        c->start=!!data;
        break;
    case 2:
        if (!c->stream) d->latch=data;
        else if (d->used<63) {
            d->queue[(d->head+d->used)&63]=data;
            d->used++;
        }
        break;
    case 3: c->bank=(unsigned)data<<17; break;
    }
}
static unsigned read_byte(upd7759 *c,unsigned offset) {
    if (c->stream) return c->d.latch;
    unsigned address=c->bank+(offset&c->mask);
    return address<c->size ? c->rom[address] : 255;
}
// Data requests last 21 clocks. A late FIFO byte gets one extra window.
static void request(decoder *d,int clocks,enum phase next) {
    d->phase=next;
    d->request=1;
    d->after=clocks-21;
    d->delay+=21;
}
static void tick(upd7759 *c) {
    decoder *d=&c->d;
    if (d->request) {
        if (c->stream && d->used) {
            d->latch=d->queue[d->head++ & 63];
            d->used--;
        } else if (c->stream && d->request==1) {
            d->request=2;
            d->delay+=21;
            return;
        }
        d->request=0;
        d->delay+=d->after;
        return;
    }
    switch(d->phase) {
    case START:
        d->id=c->stream?16:d->latch;
        d->phase=REQUEST;
        d->delay+=70;
        break;
    case REQUEST: request(d,44,LIMIT); break;
    case LIMIT: request(d,28,d->id>read_byte(c,0)?OFF:SKIP); break;
    case SKIP: request(d,32,MSB); break;
    case MSB:
        d->address=read_byte(c,5+2*d->id)<<9;
        request(d,44,LSB);
        break;
    case LSB:
        d->address+=read_byte(c,6+2*d->id)<<1;
        request(d,36,PAD);
        break;
    case PAD:
        d->address++;
        d->seen=0;
        request(d,36,BLOCK);
        break;
    case BLOCK: {
        if (d->times) { d->times--; d->address=d->repeat; }
        unsigned b=d->header=read_byte(c,d->address++);
        if (b<64) {
            d->level=d->index=0;
            request(d,1024*(b+1),!b && d->seen?OFF:BLOCK);
        } else if (b>=192) {
            d->repeat=d->address;
            d->times=(b&7)+1;
            request(d,36,BLOCK);
        } else {
            d->divisor=(b&63)+1;
            d->nibbles=256;
            request(d,36,b<128?HIGH:COUNT);
        }
        if (b) d->seen=1;
        break;
    }
    case COUNT:
        d->nibbles=read_byte(c,d->address++)+1;
        request(d,36,HIGH);
        break;
    case HIGH: case LOW: {
        int high=d->phase==HIGH;
        if (high) d->pair=read_byte(c,d->address++);
        unsigned n=high?d->pair>>4:d->pair&15;
        int step=magnitude[d->index][n&7];
        d->level=(int16_t)(d->level+(n&8?-step:step));
        d->index+=adjust[n&7];
        if (d->index<0) d->index=0;
        if (d->index>15) d->index=15;
        enum phase next=--d->nibbles?(high?LOW:HIGH):BLOCK;
        if (high) request(d,d->divisor*4,next);
        else { d->phase=next; d->delay+=d->divisor*4; }
        break;
    }
    case OFF: break;
    }
}
static int busy(const decoder *d) { return d->phase!=OFF || d->request; }
void upd7759_render(upd7759 *c,float *l,float *r,unsigned frames,unsigned mute) {
    decoder *d=&c->d;
    int running=busy(d);
    for (unsigned i=0;i<frames;i++) {
        float v=(!mute && busy(d))?d->level/256.0f:0;
        if (l) l[i]=v;
        if (r) r[i]=v;
        if (busy(d) && (c->stream || c->size)) {
            d->delay-=4;
            while (d->delay<=0 && busy(d)) tick(c);
            if (!busy(d) && !c->stream) {
                // The ROM reader stops on the DRQ edge, preserving fractional clocks.
                d->carry=d->after-d->delay;
                d->delay=d->after;
            }
        } else if (running && !c->stream) {
            d->delay-=4+d->carry;
            d->carry=0;
            if (d->delay<=0) { d->carry=-d->delay; d->delay=4; }
        }
    }
}
uint32_t upd7759_get(const upd7759 *c,unsigned field) {
    const decoder *d=&c->d;
    switch(field) {
    case UPD7759_BUSY: return busy(d);
    case UPD7759_ID: return d->id;
    case UPD7759_BANK: return c->bank>>17;
    case UPD7759_ADDRESS: return c->bank+(d->address&c->mask);
    case UPD7759_HEADER: return d->header;
    case UPD7759_DIVISOR: return d->divisor;
    case UPD7759_NIBBLES: return d->nibbles;
    case UPD7759_BUFFERED: return d->used;
    case UPD7759_LEVEL: return d->level;
    case UPD7759_STARTS: return c->starts;
    default: return 0;
    }
}
