# SPDX-License-Identifier: BSD-3-Clause
"""Compare per-update 5.x event fetches and FM/idle OKI writes after zero waits."""
import json
from pathlib import Path
import subprocess
import sys
from probe_cps1_opcodes import capture

LUA = """
local s=manager.machine.devices[":audiocpu"].spaces["program"]
local reg=0
local function record(tag,value)
 print("ROW "..s:read_u8(0xd0ff).." "..tag.." "..value)
end
read=s:install_read_tap(0x7000,0x70ff,"event",function(a,d)
 if d>=32 then record(-1,a-0x7000) end
end)
bus=s:install_write_tap(0xf000,0xf002,"bus",function(a,d)
 if a==0xf000 then reg=d
 elseif a==0xf002 then record(2,d)
 elseif reg==40 or reg==48 or reg==8 then record(reg,d) end
end)
idle=s:install_read_tap(0xf002,0xf002,"idle",function() return 0 end)
s:write_u8(0xd0fe,1)
"""

PREVIEW = """
import {OkiPoll5} from './oki-audition.js';
import {PlaybackClock} from './audition-clock.js';
import {eventsForTick} from './dispatch.js';
import {Cps1Score} from './score.js';
const [version,slot,track,tempo,count]=JSON.parse(process.argv[1]);
const score=new Cps1Score([{slot,bytes:Uint8Array.from(track)}],{version});
const clock=new PlaybackClock();
clock.tempo=tempo;
const rows=[],poll=new OkiPoll5();
let scan=0;
function until(end){
  while(scan<end){
    if(slot==='OKI1')for(const byte of poll.scan(0)?.commands??[])rows.push([scan,2,byte]);
    scan++;
  }
}
for(let frame; (frame=clock.advance(score,{live:true}));){
  const update=Math.round(frame.timeMs/clock.updateMs);
  if(update>=count)break;
  until(update);
  for(const row of eventsForTick(frame)){
    if(row.durationTicks!==undefined)rows.push([update,-1,row.pc]);
    for(const w of row.fmPreview?.writes??[])rows.push([update,w.register,w.value]);
    if(row.okiPreview)poll.request(0,[row.okiPreview.selectByte,row.okiTrigger]);
  }
}
until(count);
console.log(JSON.stringify(rows));
"""

# All control operands are below $20 so the tap distinguishes timed events.
TRACK = [
    7,
    8,
    9,
    3,
    2,
    45,
    46,
    2,
    224,
    47,
    2,
    32,
    2,
    237,
    48,
    49,
    2,
    45,
    2,
    224,
    50,
    51,
    192,
    23,
]


def compare(root, game, tempo, oki):
    step, scan, gain, version = (
        (0x673, 0x143, 0x19, "5.00")
        if game == "qtono2j"
        else (0x67D, 0x150, 0x1B, "5.02")
    )
    count = 1 + (18 * 256 + tempo - 1) // tempo + 6
    code = bytearray([0xF3, 0x31, 0xFF, 0xD7, 0x3A, 0xFE, 0xD0, 0xB7, 0x28, 0xFA])

    def store(addr, v):
        code.extend([0x3E, v, 0x32, addr & 255, addr >> 8])

    for addr, v in [
        (0xD004, 8 if oki else 0),
        (0xD005, 255),
        (0xD000 + gain, 255),
        (0xD031, 254),
        (0xD181, 8),
        (0xD21A, 120),
        (0xD202, 0x70),
        (0xD020, tempo & 255),
        (0xD021, tempo >> 8),
    ]:
        store(addr, v)
    for n in range(count):
        store(0xD0FF, n)
        code.extend(
            [0xDD, 0x21, 0, 0xD2, 0xFD, 0x21, 128, 0xD1, 0xCD, step & 255, step >> 8]
        )
        if oki:
            code.extend([0xCD, scan & 255, scan >> 8])
    code.append(0x76)
    _, out = capture(root, game, code, bytes(TRACK), LUA, scan5=oki)
    actual = [
        list(map(int, line.split()[1:]))
        for line in out.splitlines()
        if line.startswith("ROW ")
    ]
    slot = "OKI1" if oki else "FM1"
    data = json.dumps([version, slot, TRACK, tempo, count])
    expected = json.loads(
        subprocess.check_output(
            ["node", "--input-type=module", "-e", PREVIEW, data],
            cwd=Path(__file__).resolve().parents[1] / "docs/synth-cps1/sequencer",
        )
    )
    if not actual or actual != expected:
        i = next(
            (i for i, (a, b) in enumerate(zip(actual, expected)) if a != b),
            min(len(actual), len(expected)),
        )
        print(
            game,
            slot,
            tempo,
            "diff",
            i,
            actual[i : i + 3],
            expected[i : i + 3],
            [a[0] for a in actual if a[1] == -1],
            flush=True,
        )
        return 1
    print(game, slot, tempo, len(actual), "matched", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(
        sum(
            compare(Path(sys.argv[1]), game, tempo, oki)
            for game in ("megaman", "qtono2j")
            for tempo in (128, 100, 256, 400)
            for oki in (False, True)
        )
    )
