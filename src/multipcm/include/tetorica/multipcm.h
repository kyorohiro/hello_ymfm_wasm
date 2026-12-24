// SPDX-License-Identifier: BSD-3-Clause
#pragma once
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
typedef struct multipcm multipcm;
uint32_t multipcm_size(void);
// Caller supplies zeroed, suitably aligned storage and retains ROM ownership.
void multipcm_init(multipcm *chip, uint32_t clock);
void multipcm_rom(multipcm *chip, const uint8_t *bytes, uint32_t size);
void multipcm_write(multipcm *chip, unsigned port, uint8_t value);
void multipcm_bank(multipcm *chip, unsigned mask, uint16_t page);
void multipcm_render(multipcm *chip, float *left, float *right, unsigned frames, uint32_t mute_mask);
enum multipcm_field { MP_ACTIVE, MP_ID, MP_ADDRESS, MP_LENGTH, MP_LOOP, MP_BITS,
    MP_STEP, MP_PAN, MP_LEVEL, MP_POSITION, MP_STAGE,
    MP_ENV_LEVEL, MP_AR_D1R, MP_DL_D2R, MP_KRS_RR, MP_LFO_PM, MP_AM,
    MP_LFO_STEP, MP_PM_PHASE, MP_AM_PHASE };
// Preview envelope levels (0..1023) on a private voice, independent of sample end.
void multipcm_envelope(const multipcm *chip, unsigned ch, uint16_t *out,
                       unsigned points, unsigned stride, unsigned hold_frames);
uint32_t multipcm_get(const multipcm *chip, unsigned ch, unsigned field);
int multipcm_decode(const multipcm *chip, unsigned ch, unsigned frame);
#ifdef __cplusplus
}
#endif
