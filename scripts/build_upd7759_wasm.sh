#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -f "$tmp/core.wasm"; rmdir "$tmp"' EXIT
emcc -O3 -Isrc/upd7759/include src/upd7759/upd7759.c --no-entry -sSTANDALONE_WASM -sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=1048576 -Wl,--export=__heap_base \
  -sEXPORTED_FUNCTIONS=_upd7759_size,_upd7759_init,_upd7759_rom,_upd7759_write,_upd7759_render,_upd7759_get,_upd7759_rate -o "$tmp/core.wasm"
{
  sed 's|^|// |;s|^// $|//|' src/upd7759/NOTICE src/upd7759/LICENSE
  printf "export const binary = '"
  base64 < "$tmp/core.wasm" | tr -d '\n'
  printf "';\n"
} >docs/vgm_analyzer/upd7759_wasm.js
