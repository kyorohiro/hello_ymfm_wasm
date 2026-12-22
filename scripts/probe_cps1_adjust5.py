# SPDX-License-Identifier: BSD-3-Clause
"""Sweep the CPS1 5.x host $FA argument through the real queue and music pass."""
import sys
import json
import subprocess
from pathlib import Path
from probe_cps1_opcodes import capture

LUA = """
local s=manager.machine.devices[":audiocpu"].spaces["program"]
tap=s:install_write_tap(0xd029,0xd029,"increment",function(a,d)
 print("INC "..s:read_u8(0xd0ff).." "..s:read_u16(0xd026).." "..(256*d+s:read_u8(0xd028)))
end)
s:write_u8(0xd0fe,1)
"""


def send_adjust(code, game):
    # D0FF holds the argument. Dispatch via the original host command queue.
    early = game == "qtono2j"
    host = 0x25A if early else 0x267

    def store(addr, value):
        code.extend([0x3E, value, 0x32, addr & 255, addr >> 8])

    store(0xD100, 0xFA)
    code.extend([0x3A, 0xFF, 0xD0, 0x32, 0x40 if early else 1, 0xD1])
    store(0xD011 if early else 0xD012, 1 if early else 2)
    store(0xD012 if early else 0xD013, 0)
    code.extend([0xCD, host & 255, host >> 8])


def sweep(root, game):
    early = game == "qtono2j"
    update = 0x1E7 if early else 0x1F4
    code = bytearray([0xF3, 0x31, 0xFF, 0xD7, 0x3A, 0xFE, 0xD0, 0xB7, 0x28, 0xFA])

    def store(addr, value):
        code.extend([0x3E, value, 0x32, addr & 255, addr >> 8])

    store(0xD024, 0x80)
    store(0xD025, 0xFF)
    store(0xD0FF, 0)
    loop = 0x5000 + len(code)
    send_adjust(code, game)
    code.extend([0xCD, update & 255, update >> 8])
    code.extend([0x21, 0xFF, 0xD0, 0x34, 0xC2, loop & 255, loop >> 8])
    # The loop counter has wrapped to zero. Clear the previous $FF adjustment.
    send_adjust(code, game)
    code.extend([0xCD, update & 255, update >> 8, 0x76])
    _, out = capture(root, game, code, b"", LUA, tracks5=True)
    rows = [
        list(map(int, l.split()[1:])) for l in out.splitlines() if l.startswith("INC ")
    ]
    return rows


if __name__ == "__main__":
    preview = """
import {PlaybackClock} from './audition-clock.js';
const clock=new PlaybackClock();
clock.tempo=0xff80;
console.log(JSON.stringify(Array.from({length:257},(_,i)=>{
  const value=i&255;
  const {offset,effective}=clock.setTempoAdjust5(value);
  return [value,offset,effective];
})));
"""
    expected = json.loads(
        subprocess.check_output(
            ["node", "--input-type=module", "-e", preview],
            cwd=Path(__file__).resolve().parents[1] / "docs/synth-cps1/sequencer",
        )
    )
    for game in ("qtono2j", "megaman"):
        rows = sweep(Path(sys.argv[1]), game)
        if rows != expected:
            raise ValueError(
                (
                    game,
                    len(rows),
                    [(a, b) for a, b in zip(rows, expected) if a != b][:3],
                )
            )
        print(game, len(rows), "host $FA adjustments and wrapped increments matched")
