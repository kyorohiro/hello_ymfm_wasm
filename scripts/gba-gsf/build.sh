#!/bin/sh
# SPDX-License-Identifier: BSD-3-Clause
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
rev=b64903f0fde8104d0796546b96859e9f682311b7
cache="$repo/build/nds-2sf"
archive="$cache/skyemu-$rev.tar.gz"
mkdir -p "$cache"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
if ! test -f "$archive"; then
    curl -fsSL "https://codeload.github.com/skylersaleh/SkyEmu/tar.gz/$rev" -o "$stage/source.tar.gz"
    archive="$stage/source.tar.gz"
fi
echo "219841cf0239ad219d7d1d5b4b1d177dfbdd2e82ecf056dc57dfb3a7a4886a7e  $archive" | shasum -a 256 -c -
for header in gba.h arm7.h shared.h sb_types.h gba_bios.h; do
    tar -xzf "$archive" -C "$stage" "SkyEmu-$rev/src/$header"
done
patch -s -F 0 "$stage/SkyEmu-$rev/src/gba.h" < "$repo/scripts/gba-gsf/skyemu-channel-mutes.patch"
EM_CACHE="${EM_CACHE:-$cache/emscripten-cache}" emcc "$repo/scripts/gba-gsf/skyemu_gsf.c" -I "$stage/SkyEmu-$rev/src" \
    -std=gnu11 -O3 -w -fwrapv -fno-strict-aliasing -DNDEBUG -s STANDALONE_WASM=1 -s FILESYSTEM=0 \
    -s ALLOW_MEMORY_GROWTH=1 -s MAXIMUM_MEMORY=134217728 -s STACK_SIZE=262144 \
    -s 'EXPORTED_FUNCTIONS=["_malloc","_gsf_open","_gsf_render","_gsf_set_mix","_gsf_sound_state","_gsf_wave_ram","_gsf_mp2k_slots","_gsf_mp2k_voice_state"]' --no-entry -o "$repo/docs/vgm_analyzer/gsf/skyemu-gsf.wasm"
