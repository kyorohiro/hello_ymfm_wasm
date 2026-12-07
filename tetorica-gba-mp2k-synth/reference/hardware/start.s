@ SPDX-License-Identifier: BSD-3-Clause
.syntax unified
.arm
.section .entry,"ax"
.global _start
_start:
    b entry
    .space 0xbc
entry:
    ldr sp, =0x03007e00
    b run
