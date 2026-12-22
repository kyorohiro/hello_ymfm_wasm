# SPDX-License-Identifier: BSD-3-Clause
"""Observe $FA arrival during real 5.x music passes with synthetic FM1 and OKI1."""
import json
from pathlib import Path
import subprocess
import sys

from probe_cps1_opcodes import capture

LUA = """
local cpu=manager.machine.devices[":audiocpu"]
local s=cpu.spaces["program"]
local n=-2
local reg=0
ym=s:install_write_tap(0xf000,0xf001,"ym",function(a,d)
 if a==0xf000 then reg=d
 elseif n>=0 and n<=32 and (reg==8 or reg==40 or reg==48) then
  print("A ym "..n.." "..reg.." "..d)
 end
end)
local function send(v)
 local idx=early and 0xd011 or 0xd012
 local p=s:read_u8(idx)
 s:write_u8(0xd100+p,250)
 s:write_u8((early and 0xd140 or 0xd101)+p,v)
 s:write_u8(idx,(p+(early and 1 or 2))%(early and 64 or 128))
 print("A send "..n.." "..v)
end
tap=s:install_write_tap(0xd029,0xd029,"inc",function(a,d)
 if cpu.state["PC"].value~=(early and 0x1f2 or 0x1ff) then return end
 n=n+1
 if n==-1 then s:write_u16(0xd024,base) return end
 if n>32 then return end
 print("A inc "..n.." "..(256*d+s:read_u8(0xd028)))
 if n==0 then
  for _,t in ipairs({0xd228,0xd4a8}) do
   s:write_u8(t,255)
   s:write_u8(t+2,112)
   s:write_u8(t+3,t==0xd228 and 0 or 64)
   s:write_u8(t+26,120)
  end
 elseif n==5 then send(255) elseif n==9 then send(0) end
end)
slot=s:install_write_tap(0xd021,0xd021,"slot",function(a,d)
 if n<0 or n>32 then return end
 local ch=s:read_u8(0xd004)
 print("A slot "..n.." "..ch.." "..(256*d+s:read_u8(0xd020)))
 if n==3 and ch==0 then send(13) end
end)
fetch=s:install_read_tap(0x7000,0x70ff,"fetch",function(a,d)
 if n>=0 and n<=32 then print("A read "..n.." "..(a-0x7000)) end
end)
off=s:install_write_tap(0xd027,0xd027,"adj",function(a,d)
 if n>=0 and n<=32 then print("A off "..n.." "..(256*d+s:read_u8(0xd026))) end
end)
"""

PREVIEW = """
import {Cps1Score} from './score.js';
import {PlaybackClock} from './audition-clock.js';
const [version,bytes,base]=JSON.parse(process.argv[1]);
const tracks=['FM1','OKI1'].map((slot,i)=>({slot,base:64*i,bytes:Uint8Array.from(bytes)}));
const score=new Cps1Score(tracks,{version});
const clock=new PlaybackClock();
clock.tempo=base;
const rows=[];
const send=new Map([[3,13],[5,255],[9,0]]);
for(let n=0;n<=32;n++){
  const increment=clock.tempo;
  const ym=[];
  const reads={FM1:[],OKI1:[]};
  do {
    const frame=clock.advance(score,{live:true,hostUpdates5:true});
    if(frame.fault || Math.round(frame.timeMs/clock.updateMs)!==n)throw Error('Unexpected pass '+n);
    for(const row of frame.instructions){
      for(const w of row.fmPreview?.writes??[])ym.push(['ym',n,w.register,w.value]);
      for(let j=0;j<row.bytes.length;j++)reads[row.slot].push(row.pc+j);
    }
  }while(Math.round(clock.nextMs/clock.updateMs)===n);
  rows.push(['inc',n,increment]);
  if(send.has(n) && n!==3)rows.push(['send',n,send.get(n)]);
  for(const slot of ['FM1','OKI1']){
    rows.push(['slot',n,slot==='FM1'?0:8,increment]);
    if(slot==='FM1' && n===3)rows.push(['send',n,send.get(n)]);
    for(const pc of reads[slot])rows.push(['read',n,pc]);
    if(slot==='FM1')rows.push(...ym);
  }
  if(send.has(n))rows.push(['off',n,clock.setTempoAdjust5(send.get(n)).offset]);
}
console.log(JSON.stringify(rows));
"""


def compare(root, game, version, base):
    # Leave the reset vector, Timer B, queue reader and dispatch loop intact.
    track = bytes([7, 8, 9, 3, *range(45, 55), 224, 23])
    lua = (
        f"local base={base}\nlocal early=" + str(game == "qtono2j").lower() + "\n" + LUA
    )
    _, out = capture(root, game, None, track.ljust(64, b"\0") + track, lua)
    actual = [
        [tag, *map(int, args)]
        for line in out.splitlines()
        if line.startswith("A ")
        for _, tag, *args in [line.split()]
    ]
    expected = json.loads(
        subprocess.check_output(
            [
                "node",
                "--input-type=module",
                "-e",
                PREVIEW,
                json.dumps([version, list(track), base]),
            ],
            cwd=Path(__file__).resolve().parents[1] / "docs/synth-cps1/sequencer",
        )
    )
    if actual != expected:
        i = next(
            (j for j, (a, b) in enumerate(zip(actual, expected)) if a != b),
            min(len(actual), len(expected)),
        )
        raise ValueError((game, i, actual[i : i + 8], expected[i : i + 8]))
    print(
        game,
        len(actual),
        "matched",
        [n for tag, n, *args in actual if tag == "read" and 4 <= args[0] < 64],
    )


if __name__ == "__main__":
    for game, version in [("qtono2j", "5.00"), ("megaman", "5.02")]:
        for base in (100, 0):
            compare(Path(sys.argv[1]), game, version, base)
