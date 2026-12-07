// SPDX-License-Identifier: BSD-3-Clause
// Freestanding ARM7TDMI. EWRAM is addressed explicitly; no C runtime or SDK.
typedef unsigned char u8;
typedef signed char s8;
typedef unsigned short u16;
typedef unsigned int u32;
#define IO16(offset) (*(volatile u16 *)(0x04000000 + (offset)))
#define IO32(offset) (*(volatile u32 *)(0x04000000 + (offset)))
#define LENGTH 16384
#define BLOCK 256
#define BUDGET (BLOCK * 1024)
static s8 *const right = (s8 *)0x02000000;
static s8 *const left = (s8 *)0x02005000;
static volatile u16 *const screen = (volatile u16 *)0x06000000;

static void play_reference(void) {
    for (unsigned i = 0; i < LENGTH + 64; i++) {
        right[i] = i == 1024 ? 64 : i >= 2048 && i < 6144 ? (i & 32 ? -32 : 32) : 0;
        left[i] = i == 7168 ? 64 : i >= 8192 && i < 12288 ? (i & 16 ? -32 : 32) : 0;
    }
    IO16(0x84) = 0x80;
    IO16(0x88) = 0x200;
    IO16(0x82) = 0xa90c; // A right, B left, timer 0, FIFO reset
    IO32(0xbc) = (u32)right;
    IO32(0xc0) = 0x040000a0;
    IO32(0xc8) = (u32)left;
    IO32(0xcc) = 0x040000a4;
    IO32(0xc4) = IO32(0xd0) = 0xb6400004;
    IO32(0x104) = 0x00840000; // timer 1 counts timer 0 overflows
    IO32(0x100) = 0x0080fc00;
    while (IO16(0x104) < LENGTH) {}
    IO16(0x102) = 0;
    IO16(0xc6) = IO16(0xd2) = 0;
}

static u32 cycles(void) {
    u16 high, low;
    do {
        high = IO16(0x10c);
        low = IO16(0x108);
    } while (high != IO16(0x10c));
    return ((u32)high << 16) | low;
}

static u32 benchmark(unsigned voices, unsigned interpolate, unsigned load) {
    volatile s8 *output = (volatile s8 *)0x0200b000;
    unsigned phase[16];
    for (unsigned v = 0; v < voices; v++) phase[v] = v * 977;
    u32 start = cycles();
    for (unsigned i = 0; i < BLOCK; i++) {
        int sum = 0;
        for (unsigned v = 0; v < voices; v++) {
            unsigned p = phase[v], index = (p >> 8) & 255;
            int value = right[2048 + index];
            if (interpolate) {
                int next = right[2048 + ((index + 1) & 255)];
                value += ((next - value) * (int)(p & 255)) >> 8;
            }
            sum += value;
            phase[v] += interpolate ? 233 + v : 256;
        }
        output[i] = (s8)(sum >> 4);
        for (unsigned n = 0; n < load; n++) __asm__ volatile ("nop");
    }
    return cycles() - start;
}

// Each result is eight hexadecimal digits, so a photograph retains exact cycles.
static void number(unsigned x, unsigned y, u32 value, u16 color) {
    static const u16 glyph[] = {0x7b6f,0x2492,0x73e7,0x73cf,0x5bc9,0x79cf,0x79ef,0x7249,
                                0x7bef,0x7bcf,0x7bed,0x69ae,0x7927,0x6b6e,0x79e7,0x79e4};
    for (int shift = 28; shift >= 0; shift -= 4, x += 5) {
        u16 mask = glyph[(value >> shift) & 15];
        for (unsigned i = 0; i < 15; i++)
            screen[(y + i / 3) * 240 + x + i % 3] = mask & (1 << (14-i)) ? color : 0;
    }
}

void run(void) {
    IO16(0) = 0x403;
    for (unsigned i = 0; i < 240 * 160; i++) screen[i] = 0;
    play_reference();
    IO32(0x10c) = 0x00840000;
    IO32(0x108) = 0x00800000;
    for (unsigned mode = 0; mode < 2; mode++) {
        for (unsigned row = 0; row < 4; row++) {
            unsigned voices = 1 << (row + 1);
            for (unsigned column = 0; column < 4; column++) {
                u32 ticks = benchmark(voices, mode, column * 8);
                ((volatile u32 *)0x0200c000)[mode*16 + row*4 + column] = ticks;
                number(4 + column * 58, 6 + mode * 80 + row * 15, ticks,
                       ticks <= BUDGET ? 0x03e0 : 0x001f);
            }
        }
    }
    *(volatile u32 *)0x0200c080 = 0x454e4f44; // DONE
    for (;;) {}
}
