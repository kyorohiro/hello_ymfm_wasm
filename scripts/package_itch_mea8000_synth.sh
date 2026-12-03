#!/bin/sh
set -eu
exec node "$(dirname "$0")/package_itch_mea8000_synth.mjs" "$@"
