#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -f "$tmp/core.wasm"; rmdir "$tmp"' EXIT
emcc -O3 -Isrc/multipcm/include src/multipcm/multipcm.c --no-entry -sSTANDALONE_WASM -sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=1048576 -Wl,--export=__heap_base \
  -sEXPORTED_FUNCTIONS=_multipcm_size,_multipcm_init,_multipcm_rom,_multipcm_write,_multipcm_bank,_multipcm_render,_multipcm_get,_multipcm_envelope,_multipcm_decode -o "$tmp/core.wasm"
{
  sed 's|^|// |;s|^// $|//|' src/multipcm/NOTICE src/multipcm/LICENSE
  printf "export const binary = '"
  base64 < "$tmp/core.wasm" | tr -d '\n'
  printf "';\n"
} >docs/vgm_analyzer/multipcm_wasm.js
