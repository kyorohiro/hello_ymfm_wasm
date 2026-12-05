#!/bin/sh
# SPDX-License-Identifier: BSD-3-Clause
set -eu
cd "$(dirname "$0")"
dest=../docs/synth-gba-mp2k
mkdir -p "$dest"
cp index.html synth.css browser.mjs instrument.mjs worklet.mjs pcm-*.mjs "$dest/"
cp icon.webp "$dest/icon.webp"
sed 's|../docs/playground/playground_cassette.js|../playground/playground_cassette.js|' pcm-cassette.mjs > "$dest/pcm-cassette.mjs"
sed "s|'../docs/synth/|'../synth/|" browser.mjs > "$dest/browser.mjs"
sed 's|../docs/|../|g' pcm-reference.mjs > "$dest/pcm-reference.mjs"

sed 's|../docs/|../|g' pcm-dmg-worker.mjs > "$dest/pcm-dmg-worker.mjs"
