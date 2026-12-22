# SPDX-License-Identifier: BSD-3-Clause
"""Compare isolated 5.x octave and note flag commands to the local Z80."""
import json
from pathlib import Path
import subprocess
import sys
from probe_cps1_opcodes import capture

LUA = """
local s=manager.machine.devices[":audiocpu"].spaces["program"]
local reg=0
local writes=""
bus=s:install_write_tap(0xf000,0xf002,"bus",function(a,d)
 if a==0xf000 then reg=d
 elseif a==0xf002 then writes=writes.." "..d
 elseif reg==40 or reg==48 or reg==8 then writes=writes.." "..reg.." "..d end
end)
busy=s:install_read_tap(0xf002,0xf002,"idle",function() return 0 end)
snap=s:install_write_tap(0xd0ff,0xd0ff,"step",function()
 print("STEP "..s:read_u8(0xd206).." "..s:read_u8(0xd204)..writes)
 writes=""
end)
s:write_u8(0xd0fe,1)
"""

PREVIEW = """
import {Cps1Score} from './docs/synth-cps1/sequencer/score.js';
const [version,slot,tracks]=JSON.parse(process.argv[1]);
console.log(JSON.stringify(tracks.map(bytes=>{
  const score=new Cps1Score([{slot,bytes:Uint8Array.from(bytes)}],{version});
  let note;
  do { note=score.stepInstruction().instructions[0]; } while(note.durationTicks===undefined);
  const values=note.mnemonic==='REST'?[]:slot==='OKI1' ? (note.okiPreview.tied?[]:[note.okiPreview.selectByte,note.okiTrigger])
    : note.fmPreview.writes.filter(w=>[8,40,48].includes(w.register)).flatMap(w=>[w.register,w.value]);
  return [score.getState().tracks[slot].noteFlags,note.durationTicks,...values];
})));
"""


def run(root, game, oki, tracks):
    step, scan, gain, version = (
        (0x673, 0x143, 0x19, "5.00")
        if game == "qtono2j"
        else (0x67D, 0x150, 0x1B, "5.02")
    )
    assert (
        0 < len(tracks) <= 512
        and len(tracks) % 32 == 0
        and all(len(t) <= 7 for t in tracks)
    )
    payload = b"".join(bytes(t + [23]).ljust(8, b"\0") for t in tracks)
    code = bytearray([0xF3, 0x31, 0xFF, 0xD7, 0x3A, 0xFE, 0xD0, 0xB7, 0x28, 0xFA])

    def store(addr, v):
        code.extend([0x3E, v, 0x32, addr & 255, addr >> 8])

    for addr, v in [
        (0xD004, 8 if oki else 0),
        (0xD005, 255),
        (0xD000 + gain, 255),
        (0xD031, 254),
        (0xD021, 1),
    ]:
        store(addr, v)
    code.extend([0x21, 0, 0x70])
    loop = 0x5000 + len(code)
    # Save stream address, clear scratch track and OKI slot, then execute one event.
    code.extend(
        [
            0xE5,
            0x21,
            0,
            0xD2,
            0x36,
            0,
            0x11,
            1,
            0xD2,
            1,
            39,
            0,
            0xED,
            0xB0,
            0x21,
            0x80,
            0xD1,
            0x36,
            0,
            0x11,
            0x81,
            0xD1,
            1,
            7,
            0,
            0xED,
            0xB0,
            0xDD,
            0x21,
            0,
            0xD2,
            0xFD,
            0x21,
            128,
            0xD1,
        ]
    )
    store(0xD181, 8)
    store(0xD21A, 120)
    code.extend(
        [
            0xE1,
            0xE5,
            0x7C,
            0x32,
            2,
            0xD2,
            0x7D,
            0x32,
            3,
            0xD2,
            0xCD,
            step & 255,
            step >> 8,
        ]
    )
    if oki:
        code.extend([0xCD, scan & 255, scan >> 8])
    store(0xD0FF, 1)
    code.extend(
        [
            0xE1,
            0x11,
            8,
            0,
            0x19,
            0x7C,
            0xFE,
            0x70 + len(tracks) // 32,
            0xC2,
            loop & 255,
            loop >> 8,
            0x76,
        ]
    )
    _, out = capture(root, game, code, payload, LUA, scan5=oki)
    actual = [
        list(map(int, line.split()[1:]))
        for line in out.splitlines()
        if line.startswith("STEP ")
    ]
    slot = "OKI1" if oki else "FM1"
    data = json.dumps([version, slot, tracks])
    expected = json.loads(
        subprocess.check_output(["node", "--input-type=module", "-e", PREVIEW, data])
    )
    if len(actual) != len(expected):
        raise RuntimeError(f"{game} {slot}: captured {len(actual)} of {len(expected)}")
    diff = [(t, a, b) for t, a, b in zip(tracks, actual, expected) if a != b]
    print(game, slot, len(actual), "differences", len(diff), diff[:3], flush=True)
    return len(diff)


if __name__ == "__main__":
    operands = [[7, 8, 3, 9, x, 77] for x in range(256)] + [
        [7, 8, 9, 5, 4, x, 77] for x in range(256)
    ]
    modes = [[4, x] for x in (0, 16, 32, 48)] + [[], [2], [0], [0, 2]]
    durations = [
        [7, 8, *mode, 32 * j + pitch]
        for mode in modes
        for pitch in (13, 0)
        for j in range(1, 8)
    ]
    durations.extend(
        [7, 8, 9, x, *toggles, 77] for x in range(8) for toggles in ([3], [3, 3])
    )
    errors = 0
    for game in ("qtono2j", "megaman"):
        for oki in (False, True):
            for tracks in (operands, durations):
                errors += run(Path(sys.argv[1]), game, oki, tracks)
    sys.exit(int(errors != 0))
