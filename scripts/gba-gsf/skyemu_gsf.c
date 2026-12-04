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
