# SPDX-License-Identifier: BSD-3-Clause
"""Compare synthetic FM1 waits and attacks with the local Magic Sword Z80."""
import json
from pathlib import Path
import subprocess
import sys
from probe_cps1_opcodes import capture

LUA = """
local s = manager.machine.devices[":audiocpu"].spaces["program"]
local reg = 0
pitchTap=s:install_write_tap(0xf000,0xf001,"pitch",function(addr,data)
  if addr==0xf000 then reg=data
  elseif reg==8 or reg==40 or reg==48 then
    print("PITCH "..s:read_u8(0xd0ff).." "..reg.." "..data)
  end
end)
s:write_u8(0xd0fe,1)
"""

PREVIEW = """
import {Cps1Score} from './score.js';
import {PlaybackClock} from './audition-clock.js';
import {eventsForTick} from './dispatch.js';
const bytes=Uint8Array.from([8,0,...JSON.parse(process.argv[1])]);
const fmInstrumentTable=new Uint8Array(40);
fmInstrumentTable.set([Number(process.argv[3]),0,0,0,0,7,0,120]);
const score=new Cps1Score([{slot:'FM1',bytes}],{version:'3.50',fmInstrumentTable});
const clock=new PlaybackClock();
clock.tempo=Number(process.argv[2]);
const rows=[];
for(let frame;(frame=clock.advance(score,{live:true}));)
  for(const event of eventsForTick(frame))
    for(const w of event.fmPreview?.writes??[])
      if([8,40,48].includes(w.register))rows.push([frame.timeMs/16,w.register,w.value]);
console.log(JSON.stringify(rows));
"""


def run(root, tempo, notes, transpose=0):
    track = [b for note in notes for b in note] + [23]
    payload = bytes(track).ljust(1024,b'\0') + bytes([transpose,0,0,0,0,7,0,120]) + bytes(32)
    # Wait for the bus tap. Install a synthetic track and a full key mask.
    code = bytearray([0xf3,0x31,0xff,0xd7,0xdd,0x21,0,0xd3,0x3a,0xfe,0xd0,0xb7,0x28,0xfa,
                      0x21,0,0x70,0x22,0,0xd3,0xfd,0x21,0,0x74,0x21,0,0x74,0x22,0x10,0xd3,
                      0x21,0,0,0x22,0x48,0xd0])
    # Selector 1 lasts three ticks. Advance the fractional clock and call FM1.
    for i in range(1+(len(notes)*3*256+tempo-1)//tempo):
        code.extend([0x3e,i,0x32,0xff,0xd0,0x2a,0x48,0xd0,0x3a,0x46,0xd0,0x5f,0x16,0,
                     0x19,0x22,0x46,0xd0,0xcd,0x8d,6])
        # The first attack starts at phase zero.
        if i == 0:
            code.extend([0x21,tempo&255,tempo>>8,0x22,0x48,0xd0])
    code.append(0x76)
    _, out = capture(root,'msword',code,payload,LUA)
    actual = [list(map(int,l.split()[1:])) for l in out.splitlines() if l.startswith('PITCH ')]
    preview = json.loads(subprocess.check_output(
        ['node','--input-type=module','-e',PREVIEW,json.dumps(track),str(tempo),str(transpose)],
        cwd=Path(__file__).resolve().parents[1]/'docs/synth-cps1/sequencer'))
    if not actual or actual != preview:
        i = next((n for n,pair in enumerate(zip(actual,preview)) if pair[0]!=pair[1]),min(len(actual),len(preview)))
        raise ValueError((tempo,i,actual[i:i+8],preview[i:i+8]))
    print(tempo,len(actual),'writes matched')


if __name__ == '__main__':
    for tempo in (128,96,256,32):
        run(Path(sys.argv[1]),tempo,[[9,3,6,192,13,32,1,45],[46],[1,45],[12,32,45],
            [12,255,46],[13,255,12,128,44],[12,127,45],[1,46],[32],[1,45]])
        run(Path(sys.argv[1]),tempo,[[9,0,33],[12,128,33],[9,8,12,0,34],[35],
            [9,3,13,1,45],[54],[46],[13,64,45],[46],[45]])
    for transpose in (255,1):
        run(Path(sys.argv[1]),128,[[33],[34],[9,8,33],[34],[35],[9,0,11,254,33]],transpose)
