#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ -f driver.c ]; then
    cpu_include=.
else
    cd ../docs/vgm_analyzer/nsf
    cpu_include=../../../third_party/chips-m6502/upstream
fi
emcc -O2 -I"$cpu_include" driver.c --no-entry -sERROR_ON_UNDEFINED_SYMBOLS=0 \
  -Wl,--export=nsf_memory -Wl,--export=nsf_init -Wl,--export=nsf_call -o driver.wasm
