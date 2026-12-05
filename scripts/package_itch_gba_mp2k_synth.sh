#!/bin/sh
set -eu
exec node "$(dirname "$0")/package_itch_gba_mp2k_synth.mjs" "$@"
