#!/bin/sh
# SPDX-License-Identifier: BSD-3-Clause
set -eu
cd "$(dirname "$0")"
dest=../docs/synth-gba-mp2k
mkdir -p "$dest"
cp index.html synth.css browser.mjs instrument.mjs worklet.mjs pcm-*.mjs "$dest/"
cp icon.webp "$dest/icon.webp"
