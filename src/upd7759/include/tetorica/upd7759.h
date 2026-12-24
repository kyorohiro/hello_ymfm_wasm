// SPDX-License-Identifier: BSD-3-Clause
#pragma once
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
typedef struct upd7759 upd7759;
uint32_t upd7759_size(void);
// Bit 31 selects FIFO mode. The chip borrows the ROM until replaced.
int upd7759_init(upd7759 *chip, uint32_t clock);
int upd7759_rom(upd7759 *chip, const uint8_t *rom, uint32_t size);
double upd7759_rate(const upd7759 *chip);
void upd7759_reset(upd7759 *chip);
void upd7759_write(upd7759 *chip, unsigned port, uint8_t data);
void upd7759_render(upd7759 *chip, float *left, float *right, unsigned frames, unsigned mute);
enum upd7759_field {
    UPD7759_BUSY, UPD7759_ID, UPD7759_BANK, UPD7759_ADDRESS, UPD7759_HEADER,
    UPD7759_DIVISOR, UPD7759_NIBBLES, UPD7759_BUFFERED, UPD7759_LEVEL, UPD7759_STARTS
};
uint32_t upd7759_get(const upd7759 *chip, unsigned field);
#ifdef __cplusplus
}
#endif
