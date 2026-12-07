// SPDX-License-Identifier: BSD-3-Clause
#include <math.h>
#include <stdint.h>
#include <stdio.h>

static unsigned deadline_length;
static int deadline_bytes;
static void deadline_push(unsigned side,int8_t value,int accepted);
static void deadline_word(uint32_t address,uint32_t dst,uint32_t value);
static void deadline_store(uint32_t address,unsigned width,uint32_t value);
static void deadline_dma(uint32_t address,uint32_t dst);

static void observe_voice(uint64_t clock);
static void record_sample_read(uint32_t address);
static uint32_t sample_address, sequence_address;
static int trace_cursor, trace_lookup;
static void record_lookup(uint32_t address,uint32_t value,unsigned width);
static void record_pitch_write(uint32_t address,uint32_t value);
static int trace_voice, trace_pitch, trace_phase;
static int priority_edit=-1,priority_after;
static unsigned priority_track=0x288;
static int trace_slots, trace_players, trace_pcm_owners, trace_groups;
static unsigned info_offset=0x54a0, track_offset=8;
static unsigned note_priorities[32], note_count;
static int allocation_tail;
static int live_reverb, live_master, shared_master, shared_reverb;
static unsigned track_priorities[3];
static unsigned note_echo[4];
static int trace_note_echo;
static int tail_volume = -1, tail_length;
static int master = -1;
static int forced_target=-1, forced_delay=-1;
static int trace_mixed, mixed_wave;
static int trace_modulation, scan_song, scan_sound_info_pointer, trace_square;
static unsigned position,wave_lookup,wave_value;
static int scan_wave, gain_chip;
static int trace_balance;
static void record_balance(unsigned frames,float psg,float pcm);
static void record_psg_stereo(int chip,float left,float right) {
    if (trace_balance) {
        static float peaks[2];
        static unsigned frames;
        unsigned source=chip>=4;
        peaks[source]=fmaxf(peaks[source],fmaxf(fabsf(left),fabsf(right)));
        if (chip==5 && ++frames%128==0) {
            record_balance(frames,peaks[0],peaks[1]);
            peaks[0]=peaks[1]=0;
        }
        return;
    }
    if (gain_chip!=chip+1) return;
    static unsigned sample;
    static float l,r;
    if (fabs(left)>l) l=fabs(left);
    if (fabs(right)>r) r=fabs(right);
    if (++sample%128==0) {
        printf("%u,S,%.6f,%.6f\n",sample,l,r);
        l=r=0;
    }
}
static void record_square_output(float sample,unsigned rate,int level,int frequency,int level2) {
    if (mixed_wave) {
        static int previous=-1;
        if (frequency!=previous) printf("%u,F,%u,%d\n",position,rate,frequency);
        previous=frequency; position++; return;
    }
    if (!trace_square || gain_chip) return;
    if (scan_wave) {position++;return;}
    static int previous,last_level=-1;
    static int last_frequency=-1;
    if (frequency!=last_frequency) printf("%u,F,%u,%d\n",position,rate,frequency);
    last_frequency=frequency;
    if (level!=last_level) printf("%u,V,%u,%d\n",position,rate,level);
    last_level=level;
    int sign=(sample>0)-(sample<0);
    if (sign!=previous) printf("%u,Y,%u,%d\n",position,rate,sign);
    previous=sign;
    static int last_level2=-1;
    if (trace_square==2 && level2!=last_level2) printf("%u,H,%u,%d\n",position,rate,level2);
    last_level2=level2;
    position++;
}
static void record_square2_edges(float sample, unsigned rate) {
    static int previous;
    if (trace_square != 2 || gain_chip || scan_wave) return;
    int sign = (sample > 0) - (sample < 0);
    if (sign != previous) printf("%u,U,%u,%d\n",position-1,rate,sign);
    previous = sign;
}
static void record_noise(int active,int level,int bit) {
    static int old_level=-1,old_sign;
    if (trace_square!=4) return;
    if (!active) level=0;
    int sign=level ? (bit?1:-1) : 0;
    if (level!=old_level) printf("%u,E,0,%d\n",position-1,level);
    if (sign!=old_sign) printf("%u,B,0,%d\n",position-1,sign);
    old_level=level; old_sign=sign;
}
static void record_wave_sample(int active,int value,int output) {
    static int last=-2,last_output=99;
    if (trace_square!=3) return;
    if (scan_wave) {
        static int found_output;
        if (!found_output && active && output) {
            printf("%u,A,0,%d\n",position,output);
            found_output=1;
        }
        return;
    }
    if (!active) value=-1;
    if (output!=last_output) printf("%u,O,0,%d\n",position-1,output);
    last_output=output;
    if (value!=last) printf("%u,N,0,%d\n",position-1,value);
    last=value;
}
static void record_square(uint64_t clock,uint32_t addr,uint8_t data) {
    if (trace_groups) {
        unsigned base=0x04000000+(unsigned[]){0,0x60,0x68,0x70,0x78}[gain_chip];
        if ((addr>=base && addr<=base+5) || (gain_chip==3 && addr>=0x04000090 && addr<=0x0400009f))
            printf("%llu,Q,%u,%u\n",(unsigned long long)clock,addr-0x04000000,data);
    }
    if (mixed_wave && ((addr>=0x04000060 && addr<=0x04000065) || (addr>=0x04000070 && addr<=0x04000075) || (addr>=0x04000090 && addr<=0x0400009f)))
        printf("%llu,Q,%u,%u\n",(unsigned long long)clock,addr-0x04000000,data);
    if (trace_mixed && ((addr>=0x04000068 && addr<=0x0400006d) || (addr>=0x04000078 && addr<=0x0400007d)))
        printf("%llu,Q,%u,%u\n",(unsigned long long)clock,addr-0x04000000,data);
    if (gain_chip) {
        unsigned low=0x04000000+(unsigned[]){0,0x64,0x6c,0x74,0x7c}[gain_chip];
        if (addr==low || addr==low+1) printf("%llu,P,%u,%u\n",(unsigned long long)clock,addr-low,data);
        if (addr==0x04000081 || addr==0x04000000+(unsigned[]){0,0x63,0x69,0x73,0x79}[gain_chip])
            printf("%llu,G,%u,%u\n",(unsigned long long)clock,addr-0x04000000,data);
        if (addr==0x04000000+(unsigned[]){0,0x65,0x6d,0x75,0x7d}[gain_chip] && (data&128))
            printf("%llu,T,%u,%u\n",(unsigned long long)clock,addr-0x04000000,data);
        return;
    }
    if (trace_square==4 && addr>=0x04000078 && addr<=0x0400007d)
        printf("%llu,D,%u,%u\n",(unsigned long long)clock,addr-0x04000000,data);
    if (trace_square==3 && addr==0x04000073)
        printf("%llu,L,%u,%u,%u\n",(unsigned long long)clock,wave_lookup,wave_value,data);
    if (scan_wave) return;
    if (trace_square==3 && ((addr>=0x04000070 && addr<=0x04000075) || (addr>=0x04000090 && addr<=0x0400009f)))
        printf("%llu,W,%u,%u\n",(unsigned long long)clock,addr-0x04000000,data);
    if (trace_square && addr==0x04000065 && (data&128))
        printf("%llu,Z,%u,0\n",(unsigned long long)clock,position);
    if (trace_square==2 && addr==0x0400006d && (data&128))
        printf("%llu,J,%u,0\n",(unsigned long long)clock,position);
    if (trace_square && addr>=0x04000060 && (addr<=0x04000065 || (trace_square==2 && addr>=0x04000068 && addr<=0x0400006d)))
        printf("%llu,Q,%u,%u\n",(unsigned long long)clock,addr-0x04000060,data);
}

static void record_event(uint64_t clock, char op, int fifo, int8_t value) {
    if (deadline_length) return;
    if (trace_voice && op == 'W') observe_voice(clock);
    if (scan_song || (trace_square && !trace_groups) || trace_balance) return;
    printf("%llu,%c,%c,%d\n", (unsigned long long)clock, op, 'A'+fifo, (int)value);
}

#include "../../scripts/gba-gsf/skyemu_gsf.c"
#undef fprintf

// AKLE SoundInfo in IWRAM. Collect first/last stores between signature writes.
#define AKLE_INFO 0x030054a0u
#define AKLE_FIFO (AKLE_INFO + 0x350u)
#define SIDE_SIZE 1584u
static uint32_t lowest[2], highest[2];
static uint64_t first_store[2], last_store[2];
static void deadline_store(uint32_t address,unsigned width,uint32_t value) {
    if (address == AKLE_INFO && width == 4) {
        for (unsigned side=0; side<2; side++) {
            if (first_store[side]) {
                unsigned voices=0;
                for (unsigned n=0; n<12; n++)
                    voices += !!gba.mem.wram1[info_offset+80+64*n];
                fprintf(stdout,"S,%u,%u,%u,%llu,%llu,%u,%x\n",side,lowest[side],highest[side],
                        (unsigned long long)first_store[side],(unsigned long long)last_store[side],voices,value);
            }
            if (deadline_bytes && first_store[side] && value==0x68736d53) {
                fprintf(stdout,"F,%u,%llu,",side,(unsigned long long)first_store[side]);
                for (unsigned i=lowest[side]; i<highest[side]; i++)
                    fprintf(stdout,"%02x",gba.mem.wram1[AKLE_FIFO-0x03000000+side*SIDE_SIZE+i]);
                fputc('\n',stdout);
            }
            first_store[side]=0;
        }
    }
    unsigned offset=address-AKLE_FIFO;
    if (offset>=2*SIDE_SIZE) return;
    unsigned side=offset/SIDE_SIZE, pos=offset%SIDE_SIZE;
    uint64_t now=gba.rtc.total_clocks_ticked;
    if (!first_store[side]) {
        first_store[side]=now;
        lowest[side]=pos;
        highest[side]=pos+width;
    }
    if (pos<lowest[side]) lowest[side]=pos;
    if (pos+width>highest[side]) highest[side]=pos+width;
    last_store[side]=now;
}

static void deadline_dma(uint32_t address,uint32_t dst) {
    if (dst!=0x040000a0 && dst!=0x040000a4) return;
    unsigned side=(dst-0x040000a0)/4;
    unsigned pos=address-(AKLE_FIFO+SIDE_SIZE*side);
    if (address>=AKLE_FIFO+SIDE_SIZE*side && pos%deadline_length==0)
        fprintf(stdout,"D,%u,%u,%llu\n",side,pos,(unsigned long long)gba.rtc.total_clocks_ticked);
}

static struct deadline_input {
    uint64_t clock;
    uint32_t offset,word;
    unsigned left;
} dma_input[2];

static void deadline_word(uint32_t address,uint32_t dst,uint32_t value) {
    if (dst!=0x040000a0 && dst!=0x040000a4) return;
    unsigned side=(dst-0x040000a0)/4;
    dma_input[side]=(struct deadline_input){gba.rtc.total_clocks_ticked,
        address-(AKLE_FIFO+SIDE_SIZE*side),value,4};
}

static void deadline_push(unsigned side,int8_t value,int accepted) {
    struct deadline_input *input=&dma_input[side];
    if (!input->left || input->clock!=gba.rtc.total_clocks_ticked) return;
    if ((uint8_t)value!=(uint8_t)input->word) abort();
    if (accepted)
        fprintf(stdout,"P,%u,%u,%llu,%u\n",side,input->offset,
                (unsigned long long)input->clock,(uint8_t)value);
    input->word >>= 8;
    input->offset++;
    input->left--;
}

static void record_balance(unsigned frames,float psg,float pcm) {
    fprintf(stdout,"%u,M,%.8f,%.8f,%u,%u,%u\n",frames,psg,pcm,
           (unsigned)gba_io_read16(&gba,GBA_SOUNDCNT_L),(unsigned)gba_io_read16(&gba,GBA_SOUNDCNT_H),
           (unsigned)(gba_io_read16(&gba,GBA_SOUND3CNT_H)>>8));
}


static void record_sample_read(uint32_t address) {
    if (!trace_cursor || address < sample_address || address-sample_address>7) return;
    static uint32_t entry_pc;
    uint32_t pc=arm7_reg_read(&gba.cpu,15);
    if (!entry_pc) entry_pc=pc;
    fprintf(stdout,"%llu,P,%u,%u,%u,%d\n",(unsigned long long)gba.rtc.total_clocks_ticked,
            address-sample_address,arm7_reg_read(&gba.cpu,14),arm7_reg_read(&gba.cpu,4),pc==entry_pc);
}

struct lookup_read { uint32_t address,value,width; };
static struct lookup_read recent[16];
static unsigned read_count;

// Collapse consecutive reads of one sequence byte, including the final run.
static uint32_t sequence_last,sequence_value,sequence_count;
static void flush_sequence_reads(void) {
    if (!sequence_count) return;
    const uint8_t *slot=gba.mem.wram1+info_offset+80;
    uint32_t owner;
    memcpy(&owner,slot+44,4);
    fprintf(stdout,"%llu,SEQ,%u,%u,%u,%u,%u,%u\n",(unsigned long long)gba.rtc.total_clocks_ticked,
            sequence_last-sequence_address,sequence_value,sequence_count,
            gba.mem.wram1[track_offset],slot[0],owner);
    sequence_count=0;
}

static void record_lookup(uint32_t address,uint32_t value,unsigned width) {
    if (sequence_address && width==1 && address-sequence_address<32) {
        if (address!=sequence_last) flush_sequence_reads();
        sequence_last=address;
        sequence_value=value;
        sequence_count++;
    }
    if (trace_square==3 && width==1 && address>=0x08000000 && address<0x0a000000) {
        wave_lookup=address;wave_value=value;
    }
    if (!trace_lookup) return;
    // Limit the trace to the two data tables identified in the baseline runs.
    uint32_t key_base=info_offset==0x1650 ? 0x08743a4c : 0x08117a74;
    uint32_t ratio_base=info_offset==0x1650 ? 0x08743b00 : 0x08117b28;
    if (!(width==1 && address-key_base<128) && !(width==4 && address-ratio_base<48)) return;
    recent[read_count++ % 16]=(struct lookup_read){address,value,width};
}

static void record_pitch_write(uint32_t address,uint32_t value) {
    if (!trace_lookup || address!=0x03000000+info_offset+80+32 || !value) return;
    fprintf(stdout,"%llu,T,%u",(unsigned long long)gba.rtc.total_clocks_ticked,value);
    for (unsigned i=read_count>16?read_count-16:0;i<read_count;i++) {
        struct lookup_read r=recent[i%16];
        fprintf(stdout,",%x:%x:%u",r.address,r.value,r.width);
    }
    fprintf(stdout,"\n");
    read_count=0;
}

// Snapshot CH1 at FIFO writes for the fingerprinted Klonoa experiment.
static void observe_voice(uint64_t clock) {
    uint8_t *info = gba.mem.wram1 + info_offset;
    if (memcmp(info, "Smsh", 4)) return;
    const uint8_t *ch = info + 80;
    // Intervene only on the active track in the synthetic Klonoa fixture.
    if (forced_delay>=0 && gba.mem.wram1[track_offset]==0x80) {
        static int reported;
        gba.mem.wram1[track_offset+27]=(uint8_t)forced_delay;
        if (!reported) fprintf(stdout,"%llu,D,%u,0\n",(unsigned long long)clock,gba.mem.wram1[track_offset+27]);
        reported=1;
    }
    if (trace_pitch) {
        if (trace_phase) {
            static int last_phase=-1;
            unsigned phase=gba.mem.wram1[track_offset+26];
            if (phase!=last_phase) fprintf(stdout,"%llu,L,%u\n",(unsigned long long)clock,phase);
            last_phase=phase;
        }
        static uint32_t last;
        uint32_t hz;
        memcpy(&hz,ch+32,sizeof hz);
        if (ch[0] && hz!=last) fprintf(stdout,"%llu,F,%u,0\n",(unsigned long long)clock,hz);
        last=hz;
        static uint32_t pitch_hz[12];
        for (unsigned i=0;i<info[6] && i<12;i++) {
            const uint8_t *slot=ch+i*64;
            uint32_t current;
            memcpy(&current,slot+32,sizeof current);
            if (!slot[0]) current=0;
            if (current!=pitch_hz[i]) fprintf(stdout,"%llu,H,%u,%u\n",(unsigned long long)clock,i,current);
            pitch_hz[i]=current;
        }
        return;
    }
    if (trace_note_echo) {
        static int first_started;
        uint8_t *track=gba.mem.wram1+track_offset;
        if (ch[0]) first_started=1;
        if (track[0]==0x80) {
            track[30]=note_echo[first_started?2:0];
            track[31]=note_echo[first_started?3:1];
        }
    }
    if (tail_volume >= 0) {
        uint8_t *track = gba.mem.wram1 + track_offset;
        if (track[0] == 0x80) { track[30] = ch[0] ? 0 : tail_volume; track[31] = ch[0] ? 0 : tail_length; }
    }
    if (live_reverb || live_master) {
        // Change one shared driver field after completed mixer updates.
        static uint64_t start;
        static unsigned edits;
        if (!start && (live_master ? ch[9] == (shared_master ? 255 : 37) : ch[9] == 255 && info[5] == (shared_reverb==2 ? 0 : 64))) start = clock;
        if (!start) return;
        static const unsigned after_frame[] = {6, 7, 12};
        static const unsigned after_release[] = {12, 13, 18};
        static const unsigned master_updates[] = {1, 8, 17};
        const unsigned *schedule=shared_master ? master_updates : shared_reverb ? after_release : after_frame;
        static const uint8_t depths[] = {0, 127, 32};
        if (edits < 3 && clock >= start + schedule[edits] * 280896u) {
            static const uint8_t masters[] = {0, 7, 15};
            const unsigned field = live_master ? 7 : 5;
            info[field] = live_master ? masters[edits] : depths[edits];
            edits++;
            fprintf(stdout,"%llu,D,%u,0\n",(unsigned long long)clock,info[field]);
        }
        return;
    }
    if (priority_edit>=0 && !(gain_chip && priority_after)) {
        uint8_t *bg=gba.mem.wram1+priority_track;
        if (bg[0]==0x80 && (!priority_after || ch[0])) {
            bg[29]=(uint8_t)priority_edit;
            fprintf(stdout,"%llu,D,%d,0\n",(unsigned long long)clock,priority_edit);
            priority_edit=-1;
        }
    }
    if (trace_slots) {
        // Set the next request midway between updates, without touching any slot.
        static uint64_t first_note;
        if (note_count && !first_note && ch[0]) first_note = clock;
        for (int t=0;t<(gain_chip?2:3);++t) {
            uint8_t *track = gba.mem.wram1 + track_offset + 80*t;
            // Only change initialized, running tracks during the private fixture.
            if (!trace_players && track[0] == 0x80) {
                if (note_count && t == 0) {
                    unsigned frame = first_note ? (clock-first_note+140448)/280896 : 0;
                    track[29] = note_priorities[frame < note_count ? frame : note_count-1];
                } else track[29] = track_priorities[t];
                if (allocation_tail && t == 2) { track[30] = 64; track[31] = 12; }
            }
        }
        if (gain_chip) {
            static uint32_t last=~0u;
            uint32_t address;
            memcpy(&address,info+28,4);
            if ((address>>24)==3 && (address&65535)+64u*gain_chip<=32768) {
                const uint8_t *voice=gba.mem.wram1+(address&65535)+64*(gain_chip-1);
                if (priority_edit>=0 && priority_after && voice[0]) {
                    gba.mem.wram1[priority_track+29]=(uint8_t)priority_edit;
                    fprintf(stdout,"%llu,D,%d,0\n",(unsigned long long)clock,priority_edit);
                    priority_edit=-1;
                }
                uint32_t state=voice[0]|(voice[17]<<8)|(voice[19]<<16);
                if (state!=last) fprintf(stdout,"%llu,C,%u,%u,%u\n",(unsigned long long)clock,voice[0],voice[17],voice[19]);
                if (trace_groups) {
                    static uint32_t previous_owner;
                    uint32_t owner;
                    memcpy(&owner,voice+44,4);
                    if (state!=last || owner!=previous_owner)
                        fprintf(stdout,"%llu,H,%u,%u,%u,%u\n",(unsigned long long)clock,voice[0],voice[17],voice[19],owner);
                    previous_owner=owner;
                }
                last=state;
            }
            if (!trace_groups) return;
        }
        static uint8_t previous[12][4];
        for (int i=0; i<info[6] && i<12; ++i) {
            const uint8_t *slot = ch + i*64;
            uint8_t now[] = {slot[0], slot[17], slot[19], slot[9]};
            if (trace_pcm_owners) {
                static uint32_t last_owner[12];
                uint32_t owner;
                memcpy(&owner,slot+44,4);
                if (owner!=last_owner[i] || memcmp(previous[i],now,sizeof now))
                    fprintf(stdout,"%llu,U,%d,%u,%u,%u,%u,%u\n",(unsigned long long)clock,i,now[0],now[1],now[2],now[3],owner);
                last_owner[i]=owner;
            }
            if (memcmp(previous[i],now,sizeof now)) {
                fprintf(stdout,"%llu,S,%d,%d,%u,%u,%u,%u\n",
                        (unsigned long long)clock,info[6],i,now[0],now[1],now[2],now[3]);
                memcpy(previous[i],now,sizeof now);
            }
        }
        return;
    }
    if (master >= 0) {
        // Local reference stimulus: set the driver's master nibble before CH1 starts.
        static int started;
        if (forced_target>=0 && gba.mem.wram1[track_offset]==0x80) gba.mem.wram1[track_offset+24]=(uint8_t)forced_target;
        if (ch[0]) started = 1;
        if (!started) info[7] = (uint8_t)master;
        if (ch[0] && ch[9]) {
            if (trace_modulation) {
                const uint8_t *track=gba.mem.wram1+track_offset;
                static int last_phase=-1;
                if (last_phase!=track[26]) {
                    uint32_t hz;
                    memcpy(&hz,ch+32,sizeof hz);
                    fprintf(stdout,"%llu,M,%u,%u,%d,%u,%u,%u\n",(unsigned long long)clock,
                            track[26],track[24],(int)(int8_t)track[22],hz,ch[2],ch[3]);
                    last_phase=track[26];
                }
            }
            static uint8_t last[5];
            uint8_t now[] = {ch[9], ch[2], ch[3], ch[10], ch[11]};
            if (memcmp(last, now, sizeof last)) fprintf(stdout,"%llu,G,%u,%u,%u,%u,%u,%u\n",
                (unsigned long long)clock,info[7],ch[9],ch[2],ch[3],ch[10],ch[11]);
            memcpy(last, now, sizeof last);
        }
        return;
    }
    static int prev_status = -1, prev_level = -1;
    if (ch[0] == prev_status && ch[9] == prev_level) return;
    prev_status = ch[0];
    prev_level = ch[9];
    fprintf(stdout,"%llu,E,%u,%u\n",(unsigned long long)clock,ch[0],ch[9]);
}

// Read original song state once per video frame, including silence between notes.
static void scan_frame(unsigned frame) {
    const uint8_t *info=gba.mem.wram1+info_offset;
    if (scan_sound_info_pointer) {
        uint32_t address;
        memcpy(&address,gba.mem.wram1+0x7ff0,4);
        if (address>=0x03000000 && address<=0x03008000-80-12*64) info=gba.mem.wram1+(address-0x03000000);
        else if (address>=0x02000000 && address<=0x02040000-80-12*64) info=gba.mem.wram0+(address-0x02000000);
        else return;
    }
    if (memcmp(info,"Smsh",4) || info[6]>12) return;
    for (unsigned i=0;i<info[6] && i<12;i++) {
        const uint8_t *ch=info+80+64*i;
        if (!ch[0]) continue;
        uint32_t hz,owner,wave;
        memcpy(&hz,ch+32,4); memcpy(&wave,ch+36,4); memcpy(&owner,ch+44,4);
        const uint8_t *t=NULL;
        if (owner>=0x03000000 && owner<=0x03008000-80) t=gba.mem.wram1+(owner-0x03000000);
        if (owner>=0x02000000 && owner<=0x02040000-80) t=gba.mem.wram0+(owner-0x02000000);
        fprintf(stdout,"%u,%u,%u,%u,%u,%u,%u,%u,%u,%u,%u,%d,%d,%d,%d,%d,%d\n",
                frame,i,ch[0],ch[17],wave,hz,ch[9],ch[2],ch[3],owner,ch[18],
                t?t[18]:-1,t?t[20]:-1,t?t[24]:-1,t?(int)(int8_t)t[22]:0,t?t[26]:-1,t?t[27]:-1);
    }
}

int main(int argc, char **argv) {
    const char *profile=getenv("MP2K_REFERENCE_PROFILE");
    scan_sound_info_pointer=profile && (!strcmp(profile,"ae7j") || !strcmp(profile,"bpee") ||
        !strcmp(profile,"a2ce") || !strcmp(profile,"bmxe") || !strcmp(profile,"be8j") || !strcmp(profile,"asoj"));
    if (profile && strcmp(profile,"agxe")==0) {info_offset=0x1650; track_offset=0x890;}
    if (profile && strcmp(profile,"baee")==0) {info_offset=0x2000; track_offset=0x10;}
    if (argc==3 && sscanf(argv[2],"deadline-%u",&deadline_length)==1 &&
        (deadline_length<96 || deadline_length>704)) return 1;
    deadline_bytes=deadline_length && getenv("MP2K_DEADLINE_BYTES");
    trace_modulation=argc==3 && strcmp(argv[2],"modulation")==0;
    if (argc==3 && sscanf(argv[2],"modulation-%d",&forced_target)==1) {
        if (forced_target<0 || forced_target>2) return 1;
        trace_modulation=1;
    }
    if (trace_modulation) master=15;
    trace_lookup=argc==3 && strcmp(argv[2],"lookup")==0;
    trace_players=argc==3 && strcmp(argv[2],"players")==0;
    trace_pcm_owners=argc==3 && strcmp(argv[2],"pcm-owners")==0;
    if (argc==3 && !strncmp(argv[2],"sequence-prio-ram-",18)) {
        const char *mode=argv[2]+18;
        priority_after=!strcmp(mode,"after");
        priority_edit=!strcmp(mode,"tie")?4:!strcmp(mode,"high")?254:8;
        trace_pcm_owners=1;
    }
    trace_players|=trace_pcm_owners;
    trace_slots=trace_players;
    allocation_tail = argc == 4 && strcmp(argv[2],"tail-slots") == 0;
    if (argc == 4 && (allocation_tail || strcmp(argv[2],"slots") == 0)) {
        if (sscanf(argv[3],"%u,%u,%u",&track_priorities[0],&track_priorities[1],&track_priorities[2]) != 3) return 1;
        trace_slots = 1;
    } else if (argc >= 4 && argc <= 35 && strcmp(argv[2],"note-slots") == 0) {
        for (int i=3; i<argc; i++) {
            char *end;
            long priority = strtol(argv[i],&end,10);
            if (*end || end == argv[i] || priority < 0 || priority > 255) return 1;
            note_priorities[note_count++] = (unsigned)priority;
        }
        trace_slots = 1;
    } else if (argc==4 && strcmp(argv[2],"note-echo")==0) {
        if (sscanf(argv[3],"%u-%u-%u-%u",note_echo,note_echo+1,note_echo+2,note_echo+3)!=4) return 1;
        for (int i=0;i<4;i++) if (note_echo[i]>255) return 1;
        trace_note_echo=trace_slots=trace_players=trace_pcm_owners=1;
    } else if (argc == 4 && strcmp(argv[2], "tail") == 0) {
        if (sscanf(argv[3],"%d-%d",&tail_volume,&tail_length) != 2 || tail_volume < 0 || tail_volume > 255 || tail_length < 0 || tail_length > 255) return 1;
    } else if (argc == 4 && strcmp(argv[2], "gain") == 0) {
        char *tail;
        long value = strtol(argv[3], &tail, 10);
        if (*tail || value < 0 || value > 15) return 1;
        master = (int)value;
    } else if (argc==4 && strcmp(argv[2],"sequence-cursor")==0) {
        char *end;
        unsigned long base=strtoul(argv[3],&end,10);
        if (*end || base<0x08000000 || base>0x09ffffe0) return 1;
        sequence_address=(uint32_t)base;
        trace_modulation=1;
        master=15;
    } else if (argc==4 && strcmp(argv[2],"cursor")==0) {
        char *end;
        unsigned long base=strtoul(argv[3],&end,10);
        if (*end || base<0x08000000 || base>0x09fffff8) return 1;
        sample_address=(uint32_t)base;
        trace_cursor=1;
    } else if (argc==4 && strncmp(argv[2],"psg-gain",8)==0) {
        int square_priority=!strncmp(argv[3],"square2-prio-",13);
        if (square_priority) {
            if ((argv[3][13]!='0' && argv[3][13]!='1') || argv[3][14]!='-') return 1;
            priority_track=argv[3][13]=='0'?8:0x288;
            const char *edit=argv[3]+15;
            priority_after=!strcmp(edit,"after");
            if (priority_after || !strcmp(edit,"before")) priority_edit=8;
            else if (!strcmp(edit,"tie")) priority_edit=4;
            else if (strcmp(edit,"control")) return 1;
        }
        trace_groups=square_priority || strcmp(argv[3],"groups")==0;
        trace_pcm_owners=trace_groups;
        trace_players=trace_groups || strcmp(argv[3],"players")==0;
        if (!trace_players && sscanf(argv[3],"%u,%u",&track_priorities[0],&track_priorities[1])!=2) return 1;
        trace_slots=1;
    } else if (argc != 2 && argc != 3) return 1;
    shared_master = argc==3 && strcmp(argv[2],"shared-master")==0;
    live_master = shared_master || (argc == 3 && strcmp(argv[2], "live-master") == 0);
    if (argc==3 && strcmp(argv[2],"shared-reverb-live")==0) shared_reverb=1;
    if (argc==3 && strcmp(argv[2],"shared-reverb-late")==0) shared_reverb=2;
    live_reverb = shared_reverb || (argc == 3 && strcmp(argv[2], "live-reverb") == 0);
    trace_phase = argc==3 && strcmp(argv[2],"pitch-phase")==0;
    if (argc==3 && sscanf(argv[2],"delay-%d",&forced_delay)==1) {
        if (forced_delay<0 || forced_delay>127) return 1;
        trace_phase=1;
    }
    trace_pitch = trace_phase || trace_cursor || (argc==3 && strcmp(argv[2],"pitch")==0);
    trace_voice = trace_pitch || tail_volume >= 0 || live_reverb || live_master || trace_slots || master >= 0 || (argc == 3 && strcmp(argv[2], "voice") == 0);
    char *end;
    long blocks = strtol(argv[1], &end, 10);
    if (*end || blocks < 1 || blocks > ((argc==3 && strcmp(argv[2],"scan-song")==0) ? 60000 : 4096)) return 1;
    size_t capacity = 32u * 1024 * 1024;
    uint8_t *rom = malloc(capacity);
    if (!rom) return 2;
    size_t size = fread(rom, 1, capacity, stdin);
    if (ferror(stdin) || fgetc(stdin) != EOF || !gsf_open(rom, size)) return 2;
    if (getenv("MP2K_TRACE_START")) fprintf(stdout,"%llu,BOOT\n",(unsigned long long)gba.rtc.total_clocks_ticked);
    mixed_wave=argc==3 && strcmp(argv[2],"mixed-wave")==0;
    trace_mixed=argc==3 && strcmp(argv[2],"mixed-tracks")==0;
    trace_square=argc==3 ? (strcmp(argv[2],"noise")==0 ? 4 : strcmp(argv[2],"wave")==0 ? 3 : strcmp(argv[2],"square2")==0 ? 2 : strcmp(argv[2],"square1")==0) : 0;
    if (argc>=3 && strncmp(argv[2],"psg-gain",8)==0) {
        if (strlen(argv[2])!=9 || argv[2][8]<'1' || argv[2][8]>'4') return 1;
        gain_chip=argv[2][8]-'0';
    }
    trace_balance=argc==3 && strcmp(argv[2],"balance")==0;
    if (gain_chip) trace_square=5;
    scan_wave=argc==3 && strcmp(argv[2],"scan-wave")==0;
    if (scan_wave) trace_square=3;
    scan_song=argc==3 && strcmp(argv[2],"scan-song")==0;
    if (argc == 3 && strcmp(argv[2], "hardware") == 0) {
        for (long frame = 0; frame < blocks; frame++) {
            gba_tick(&emu, &gba, &scratch);
            emu.audio_ring_buff.read_ptr = emu.audio_ring_buff.write_ptr;
        }
        const uint8_t *results = gba.mem.wram0 + 0xc000;
        if (memcmp(results + 128, "DONE", 4)) {
            fprintf(stderr, "Hardware probe did not finish within %ld frames\n", blocks);
            return 4;
        }
        for (unsigned i = 0; i < 32; i++) {
            uint32_t cycles;
            memcpy(&cycles, results + 4*i, 4);
            fprintf(stdout,"result,%u,%u\n", i, cycles);
        }
        return fflush(stdout) != 0;
    }
    if (scan_song) {
        int16_t drain[4096];
        for (unsigned f=0;f<(unsigned)blocks;f++) {
            gba_tick(&emu,&gba,&scratch);
            scan_frame(f);
            unsigned count=sb_ring_buffer_size(&emu.audio_ring_buff)/2;
            while (count) {
                unsigned chunk=count>2048 ? 2048 : count;
                if (gsf_render(drain,chunk,0,NULL,NULL)!=(int)chunk) return 3;
                count-=chunk;
            }
        }
        return fflush(stdout)!=0;
    }
    int16_t output[4096];
    for (long block = 0; block < blocks; ++block)
        if (gsf_render(output, 2048, 0, NULL, NULL) != 2048) return 3;
    flush_sequence_reads();
    return fflush(stdout) != 0;
}
