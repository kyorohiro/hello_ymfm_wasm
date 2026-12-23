# MultiPCM (Yamaha YMW-258-F)

Copy this directory and use CMake `add_subdirectory(multipcm)`, then link
`tetorica::multipcm`. See [the C interface](include/tetorica/multipcm.h)
and [source credits](NOTICE). No external ROM or emulator library is bundled.

Allocate `calloc(1, multipcm_size())`, call `multipcm_init(chip, clockHz)`,
then `multipcm_rom(chip, bytes, size)`. Keep the bytes alive. Init clears all
state including the ROM pointer. Free the chip with `free`. Port 1 selects a
slot (skip 7, 15, 23, 31), port 2 a register, and port 0 writes data.
For VGM C3 pass the low two mask bits and the little-endian page to
`multipcm_bank`. The 512 KiB windows use mask 2 for low and 1 for high.
Use `multipcm_render` with two float buffers at clock / 224. Mask bit 0
silences CH1 while its state advances. NULL outputs advance without mixing.
The summed samples may exceed unity. Use zero-based indices for inspection.

Supports 28 voices, signed PCM8 and packed PCM12, interpolation, loop, pan,
level ramps, envelopes, vibrato and tremolo. The effect DSP is omitted.
Rate and gain tables use floating point. Timing, live bank changes, missing
ROM regions (read as zero), invalid loop points (stop), and LFO/envelope
rounding have not been verified against physical hardware.
