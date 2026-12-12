#!/bin/sh
set -eu
exec node "$(dirname "$0")/package_itch_x_fm2151_synth.mjs" "$@"
