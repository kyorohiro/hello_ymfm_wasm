// SPDX-License-Identifier: BSD-3-Clause
// One ROM per worker. The JS caller owns the ROM until the worker exits.
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <math.h>
#include <string.h>
#include <time.h>
static struct tm rtc = {.tm_year=100,.tm_mday=1};
#define fopen(path, mode) ((FILE *)NULL)
#define printf(...) ((void)0)
#define fprintf(...) ((void)0)
#define time(timer) ((time_t)0)
#define localtime(timer) (&rtc)
#include "shared.h"
// Mask the final six channel contributions while timers, FIFO and DMA keep running.
#include "sb_types.h"
static unsigned gsf_mute_mask;
static float direct_gain = 1, apu_gain = 1;
void gsf_set_mix(float direct, float apu) { direct_gain = direct; apu_gain = apu; }
// gba_tick can queue samples beyond this render call. Keep routed voice
// amplitudes beside the PCM until both are consumed at the same ring position.
static float voice_samples[SB_AUDIO_RING_BUFFER_SIZE / 2][12];
static bool capture_fifo;
static int8_t fifo_samples[SB_AUDIO_RING_BUFFER_SIZE / 2][2];
#include "gba.h"

bool se_load_bios_file(const char *name,const char *path,const char *file,uint8_t *data,size_t size) {
    return false; // Select SkyEmu's bundled MIT replacement BIOS.
}

static sb_emu_state_t emu;
static gba_t gba;
static gba_scratch_t scratch;

int gsf_open(uint8_t *rom, unsigned size) {
    if (!rom || size < 256 || size > 32 * 1024 * 1024 || emu.rom_loaded) return 0;
    emu.rom_data = rom;
    emu.rom_size = size;
    emu.system = SYSTEM_GBA;
    strcpy(emu.rom_path, "input.gba");
    emu.rom_loaded = gba_load_rom(&emu, &gba, &scratch);
    // ROM-boot GSF drivers install their VBlank handler and enter BIOS Halt.
    // SkyEmu's skip-intro state masks CPU IRQs; allow cartridge IRQ dispatch.
    if (emu.rom_loaded) gba.cpu.registers[CPSR] &= ~(1u << 7);
    return emu.rom_loaded;
}

// NR10..NR52 in Game Boy register order, followed by Direct Sound control.
void gsf_sound_state(uint8_t *out) {
    static const uint8_t offsets[23] = {
        0x60,0x62,0x63,0x64,0x65,0,0x68,0x69,0x6c,0x6d,
        0x70,0x72,0x73,0x74,0x75,0,0x78,0x79,0x7c,0x7d,0x80,0x81,0x84
    };
    for (unsigned i=0;i<23;i++) out[i]=offsets[i] ? gba_io_read8(&gba,0x04000000+offsets[i]) : 0;
    out[23]=gba_io_read8(&gba,GBA_SOUNDCNT_H);
    out[24]=gba_io_read8(&gba,GBA_SOUNDCNT_H+1);
}

// Read the same 32 four-bit samples used by the SkyEmu wave channel.
void gsf_wave_ram(uint8_t *out) {
    for (unsigned i=0; i<16; i++) out[i]=gba_read_wave_ram(&gba,i);
}

// Layout observed by the MP2K FIFO probe. Accept only a bounded SoundInfo
// with the driver signature and a plausible number of physical PCM voices.
static unsigned read_mp2k_slots(uint8_t *out, unsigned stride) {
    uint32_t address;
    memcpy(&address, gba.mem.wram1+0x7ff0, sizeof address);
    const uint8_t *ram;
    unsigned size,offset=address&0xffffff;
    if ((address>>24)==3) {ram=gba.mem.wram1;size=sizeof gba.mem.wram1;}
    else if ((address>>24)==2) {ram=gba.mem.wram0;size=sizeof gba.mem.wram0;}
    else return 0;
    if ((offset&3) || offset>size-80) return 0;
    const uint8_t *info=ram+offset;
    unsigned count=info[6];
    if (memcmp(info,"Smsh",4) || !count || count>12 || 64*count>size-offset-80) return 0;
    for (unsigned i=0;i<count;i++) {
        const uint8_t *slot=info+80+i*64;
        uint8_t *snapshot=out+i*stride;
        memcpy(snapshot,slot,64);
        memset(snapshot+64,0,stride-64);
        uint32_t owner;
        memcpy(&owner,slot+44,4);
        const uint8_t *track=NULL;
        if (owner>=0x03000000 && owner<=0x03008000-80) track=gba.mem.wram1+(owner-0x03000000);
        if (owner>=0x02000000 && owner<=0x02040000-80) track=gba.mem.wram0+(owner-0x02000000);
        if (slot[0] && track && (track[0]&0x80)) {
            snapshot[64]=1;
            snapshot[65]=track[18];
            snapshot[66]=track[20];
            snapshot[67]=track[14];
            if (stride>68) memcpy(snapshot+68,track+22,7);
        }
    }
    return count;
}

unsigned gsf_mp2k_slots(uint8_t *out) { return read_mp2k_slots(out,68); }
unsigned gsf_mp2k_voice_state(uint8_t *out) { return read_mp2k_slots(out,75); }

int gsf_render(int16_t *out, unsigned frames, unsigned mute_mask, float *peaks, int8_t *waves) {
    if (!emu.rom_loaded || !out || !frames || frames > 2048) return 0;
    gsf_mute_mask = mute_mask & 0x3f;
    sb_ring_buffer_t *ring = &emu.audio_ring_buff;
    if (waves && !capture_fifo) memset(fifo_samples, 0, sizeof fifo_samples);
    capture_fifo = waves != NULL;
    for (unsigned tick=0; sb_ring_buffer_size(ring) < frames*2; ++tick) {
        if (tick == 8) return 0;
        gba_tick(&emu, &gba, &scratch);
    }
    if (waves) {
        unsigned first = ring->read_ptr % SB_AUDIO_RING_BUFFER_SIZE;
        unsigned count = frames * 2;
        unsigned contiguous = SB_AUDIO_RING_BUFFER_SIZE - first;
        if (contiguous > count) contiguous = count;
        memcpy(waves, (int8_t *)fifo_samples + first, contiguous);
        memcpy(waves + contiguous, fifo_samples, count - contiguous);
    }
    if (peaks) {
        memset(peaks, 0, 12 * sizeof(*peaks));
        for (unsigned i=0; i<frames; ++i) {
            unsigned pos = ((ring->read_ptr + 2*i) % SB_AUDIO_RING_BUFFER_SIZE) / 2;
            for (unsigned ch=0; ch<12; ++ch) {
                float amplitude = fabsf(voice_samples[pos][ch]);
                if (amplitude > peaks[ch]) peaks[ch] = amplitude;
            }
        }
    }
    for (unsigned i=0; i<frames*2; ++i)
        out[i] = ring->data[ring->read_ptr++ % SB_AUDIO_RING_BUFFER_SIZE];
    return frames;
}
