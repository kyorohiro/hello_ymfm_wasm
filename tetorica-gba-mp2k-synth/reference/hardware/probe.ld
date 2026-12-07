/* SPDX-License-Identifier: BSD-3-Clause */
ENTRY(_start)
SECTIONS {
    . = 0x08000000;
    .rom : { KEEP(*(.entry)) *(.text*) *(.rodata*) }
    /DISCARD/ : { *(.ARM.exidx*) *(.ARM.extab*) *(.comment) }
}
