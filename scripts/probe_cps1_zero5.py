# SPDX-License-Identifier: BSD-3-Clause
"""Compare per-update 5.x event fetches and FM/idle OKI writes after zero waits."""
import json
from pathlib import Path
import subprocess
import sys
from probe_cps1_opcodes import capture
from probe_cps1_adjust5 import send_adjust

LUA = """
local s=manager.machine.devices[":audiocpu"].spaces["program"]
local reg=0
local function record(tag,value)
 print("ROW "..s:read_u8(0xd0ff).." "..tag.." "..value)
end
tempoTap=s:install_write_tap(0xd029,0xd029,"tempo",function(a,d)
 record(-2,d*256+s:read_u8(0xd028))
end)
read=s:install_read_tap(0x7000,0x70ff,"event",function(a,d)
 record(-1,a-0x7000)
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
const [version,tracks,tempo,count,adjust]=JSON.parse(process.argv[1]);
const score=new Cps1Score(tracks.map(([slot,base,bytes])=>({slot,base,bytes:Uint8Array.from(bytes)})),{version});
const clock=new PlaybackClock();
clock.tempo=tempo;
if(adjust!==null)clock.setTempoAdjust5(adjust);
const rows=[],poll=new OkiPoll5();
let scan=0,increment=clock.tempo;
rows.push([0,-2,increment]);
function until(end){
  while(scan<end){
    for(const byte of poll.scan(0)?.commands??[])rows.push([scan,2,byte]);
    if(++scan<count)rows.push([scan,-2,increment]);
  }
}
for(let frame; (frame=clock.advance(score,{live:true}));){
  const update=Math.round(frame.timeMs/clock.updateMs);
  if(update>=count)break;
  until(update);
  increment=clock.tempo;
  for(const row of eventsForTick(frame)){
    for(let i=0;i<(row.bytes?.length??0);i++)rows.push([update,-1,row.pc+i]);
    for(const w of row.fmPreview?.writes??[])rows.push([update,w.register,w.value]);
    if(row.okiPreview)poll.request(0,[row.okiPreview.selectByte,row.okiTrigger]);
  }
}
until(count);
console.log(JSON.stringify(rows));
"""

# The tap records every fetched byte, including both TEMPO operands.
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


def changing_track(case):
    # Initial NOTE, dotted zero NOTE and REST, two ordinary notes, guard REST.
    changes = {
        "before": [192, None, None],
        "between": [None, 64, None],
        "after": [None, None, 400],
        "chain": [400, 64, 128],
    }
    track = [7, 8, 9, 3, 45]
    for value, event in zip(changes[case], ([2, 46], [2, 224], [47])):
        if value is not None:
            track.extend([5, value >> 8, value & 255])
        track.extend(event)
    return track + [48, 224, 23]


def compare(root, game, tempo, oki, case="constant", adjust=None):
    track = TRACK if case == "constant" else changing_track(case)
    step, scan, gain, version = (
        (0x1E7, 0x143, 0x19, "5.00")
        if game == "qtono2j"
        else (0x1F4, 0x150, 0x1B, "5.02")
    )
    count = 1 + (18 * 256 + tempo - 1) // tempo + 6
    if case != "constant":
        count = 40
    code = bytearray([0xF3, 0x31, 0xFF, 0xD7, 0x3A, 0xFE, 0xD0, 0xB7, 0x28, 0xFA])

    def store(addr, v):
        code.extend([0x3E, v, 0x32, addr & 255, addr >> 8])

    # Run the full track pass so TEMPO updates reach the next countdown.
    slot = "OKI1" if oki else "FM1"
    tracks = [(slot, 0, track)]
    if case != "constant":
        # A peer on the other chip keeps counting through the tempo writes.
        tracks.append(
            ("FM1" if oki else "OKI1", 64, [7, 8, 9, 3, *range(45, 55), 224, 23])
        )
    payload = bytearray(256)
    for name, base, stream in tracks:
        music = (0xD480 if name == "OKI1" else 0xD200) + 40
        store(music, 255)
        store(music + 2, 0x70)
        store(music + 3, base)
        store(music + 26, 120)
        payload[base : base + len(stream)] = bytes(stream)
    scan_oki = oki or len(tracks) > 1
    for addr, v in [
        (0xD000 + gain, 255),
        (0xD031, 254),
        (0xD181, 8),
        (0xD024, tempo & 255),
        (0xD025, tempo >> 8),
    ]:
        store(addr, v)
    if adjust is not None:
        store(0xD0FF, adjust)
        send_adjust(code, game)
    for n in range(count):
        store(0xD0FF, n)
        code.extend([0xCD, step & 255, step >> 8])
        if scan_oki:
            code.extend([0xCD, scan & 255, scan >> 8])
    code.append(0x76)
    _, out = capture(root, game, code, payload, LUA, scan5=scan_oki, tracks5=True)
    actual = [
        list(map(int, line.split()[1:]))
        for line in out.splitlines()
        if line.startswith("ROW ")
    ]
    data = json.dumps([version, tracks, tempo, count, adjust])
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
            case,
            adjust,
            "diff",
            i,
            actual[i : i + 3],
            expected[i : i + 3],
            [a[0] for a in actual if a[1] == -1],
            flush=True,
        )
        return 1
    print(
        game,
        slot,
        tempo,
        case,
        adjust,
        "matched",
        count,
        "passes",
        sum(a[1] == -1 for a in actual),
        "reads",
        sum(a[1] >= 0 for a in actual),
        "writes",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    sys.exit(
        sum(
            compare(Path(sys.argv[1]), game, tempo, oki, case, adjust)
            for game in ("megaman", "qtono2j")
            for case in ("before", "between", "after", "chain", "constant")
            for tempo in ((128, 100, 256, 400) if case == "constant" else (100,))
            for adjust in ((None, 1, 13, 255) if case == "chain" else (None,))
            for oki in (False, True)
        )
    )
