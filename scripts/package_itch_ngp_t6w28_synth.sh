#!/bin/sh
set -eu
exec node "$(dirname "$0")/package_itch_ngp_t6w28_synth.mjs" "$@"
