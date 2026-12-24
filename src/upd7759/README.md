# NEC µPD7759

Copy this directory, add it with CMake add_subdirectory and link
`tetorica::upd7759`. Include `<tetorica/upd7759.h>` and allocate
`upd7759_size()` bytes. Pass the chip clock to `upd7759_init`. Set its
high bit for host-fed streams. ROM mode borrows memory supplied to
`upd7759_rom`. Reset keeps that memory attached.

Port 0 controls reset (active low), 1 starts on a rising edge, 2 selects
a ROM sample or feeds the FIFO, and 3 selects a 128 KiB bank. Render
mono duplicated to both channels at clock / 4. Mute still advances time.
The 63-byte usable queue models libvgm buffering, not a physical FIFO.
The timing model targets VGM replay and has not been measured on hardware.

[Attribution and reference revision](NOTICE) · [BSD-3-Clause](LICENSE)
