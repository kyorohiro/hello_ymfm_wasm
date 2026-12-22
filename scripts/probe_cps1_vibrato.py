# SPDX-License-Identifier: BSD-3-Clause
"""Compare synthetic FM waits to local Z80 driver updates, without copying tables."""
from pathlib import Path
import sys
import json
import subprocess
from probe_cps1_opcodes import capture, PROFILES

LUA = """
local s = manager.machine.devices[":audiocpu"].spaces["program"]
local reg = 0
pitchTap = s:install_write_tap(0xf000,0xf001,"pitch",function(addr,data)
  if addr == 0xf000 then reg = data
  elseif reg == 8 or (reg >= 40 and reg < 56) then
    print("PITCH "..s:read_u8(0xd0ff).." "..reg.." "..data)
  end
end)
s:write_u8(0xd0fe,1)
"""


def run(root, game, track, tempo, count, *, keys=False):
    step = {'qtono2j':0x673,'megaman':0x67d}[game]
    # Wait for the Lua observer, then run one FM slot per synthetic update.
    code = bytearray([0xf3,0x31,0xff,0xd7,0xdd,0x21,0,0xd2,0x3a,0xfe,0xd0,0xb7,0x28,0xfa])
    for addr,v in [(0xd21a,120),(0xd202,0x70),(0xd020,tempo&255),(0xd021,tempo>>8)]:
        code.extend([0x3e,v,0x32,addr&255,addr>>8])
    for i in range(count):
        code.extend([0x3e,i,0x32,0xff,0xd0,0xcd,step&255,step>>8])
    code.append(0x76)
    data, out = capture(root,game,code,bytes(track),LUA)
    start = PROFILES[game][3]
    depths = [int.from_bytes(data[n:n+2],"little") for n in range(start,start+256,2)]
    return depths, [list(map(int,l.split()[1:])) for l in out.splitlines() if l.startswith('PITCH ') and (keys or l.split()[2]!='8')]


PREVIEW = """
import {PlaybackClock} from './audition-clock.js';
import {vibratoDepth} from './fm-note.js';
import {eventsForTick} from './dispatch.js';
import {Cps1Score} from './score.js';
const [version,source,tempo]=JSON.parse(process.argv[1]);
const bytes=Uint8Array.from([...source,23]);
const score=new Cps1Score([{slot:'FM1',bytes}],{version});
const clock=new PlaybackClock();
clock.tempo=tempo;
const writes=[];
for(let frame; (frame=clock.advance(score,{live:true}));) {
  for(const event of eventsForTick(frame)) {
    for(const w of event.fmPreview?.writes??[]) {
      if(w.register>=40 && w.register<56)
        writes.push([Math.round(frame.timeMs/clock.updateMs),w.register,w.value]);
    }
  }
}
console.log(JSON.stringify([Array.from({length:128},(_,i)=>vibratoDepth(i)),writes]));
"""


def compare(root, game, version, tempo):
    track = [9,3,27,69,29,97,30,1,45,45,32,30,0,27,255,29,255,45,43,32,
             27,0,29,128,45,32,27,33,29,0,30,0xc0,45,45]
    count = (10*3*256+tempo-1)//tempo
    depths, actual = run(root,game,track,tempo,count)
    cwd = Path(__file__).resolve().parents[1]/'docs/synth-cps1/sequencer'
    expected, writes = json.loads(subprocess.check_output(
        ['node','--input-type=module','-e',PREVIEW,json.dumps([version,track,tempo])],cwd=cwd))
    if depths != expected:
        raise ValueError([(i,a,b) for i,(a,b) in enumerate(zip(depths,expected)) if a!=b])
    if actual != writes:
        i = next((i for i,(a,b) in enumerate(zip(actual,writes)) if a!=b),min(len(actual),len(writes)))
        raise ValueError(f'{game} tempo {tempo} write {i}: {actual[i:i+4]} != {writes[i:i+4]}')
    print(game,tempo,count,'updates,',len(actual),'pitch writes matched')


if __name__=='__main__':
    for game,version in [('qtono2j','5.00'),('megaman','5.02')]:
        for tempo in [128,96,32,256]:
            compare(Path(sys.argv[1]),game,version,tempo)
