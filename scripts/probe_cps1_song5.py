# SPDX-License-Identifier: BSD-3-Clause
"""Run paired OKI tracks in the local CPS1 Z80 and compare update/scan order."""
import json
from pathlib import Path
import subprocess
import sys
from probe_cps1_opcodes import capture
from probe_cps1_oki5 import LUA

def measure(root,game,i):
    load,update,scan=(0x300,0x1fc,0x143) if game=='qtono2j' else (0x30f,0x209,0x150)
    code=bytearray([0xf3,0x31,0xff,0xd7,0x3a,0xfe,0xd0,0xb7,0x28,0xfa])
    def store(addr,value):
        code.extend([0x3e,value,0x32,addr&255,addr>>8])
    def call(addr):
        code.extend([0xcd,addr&255,addr>>8])
    track=0xd480+80*i
    slot=0xd180+8*i
    for addr,value in [(0xd031,254),(slot+1,8<<i),(track+40,255),(track+42,113),(0xd029,3),
                       (0xd023,2),(0xd017 if game=='qtono2j' else 0xd019,112)]:
        store(addr,value)
    # $7000 effect image and $7100 music. NOTE duration 3, tempo 2 vs 3 ticks/update.
    payload=bytearray(25)
    payload[18+2*i]=25
    payload.extend([7,6,34,32,7,8,35,23])
    payload=payload.ljust(256,b'\0')+bytes([7,8,*range(36,50),23])
    for n in range(12):
        store(0xd0ff,n)
        store(0xd0fd,(1<<i) if n in (1,3,5,8,10) else 0)
        if n in (1,2,3):
            code.extend([0x21,1,112,0x3e,5 if n==2 else 6])
            call(load)
        code.extend([0xdd,0x21,128,212,0xfd,0x21,128,209,6,4])
        call(update)
        call(scan)
        store(0xd0fc,n)
    code.append(0x76)
    _,out=capture(root,game,code,payload,LUA+f"""
stateTap=s:install_write_tap(0xd0fc,0xd0fc,"slot",function(addr,n)
  local t={track}
  print("STATE "..n.." "..s:read_u8(t+37).." "..s:read_u8(t+3).." "..s:read_u8(t+43).." "..s:read_u8({slot}))
end)
""",scan5=True,tracks5=True)
    actual=[[tag,*map(int,values)] for line in out.splitlines() if line.startswith(('CMD ','STATE '))
            for tag,*values in [line.split()]]


    options=[i,'5.00' if game=='qtono2j' else '5.02',list(payload)]
    expected=json.loads(subprocess.check_output(['node','--input-type=module','-e',PREVIEW,json.dumps(options)],
        cwd=Path(__file__).resolve().parents[1]/'docs/synth-cps1/sequencer'))
    if not actual or actual!=expected:
        k=next((n for n,pair in enumerate(zip(actual,expected)) if pair[0]!=pair[1]),min(len(actual),len(expected)))
        raise ValueError((game,i,k,actual[k:k+5],expected[k:k+5]))
    print(game,i+1,len(actual)-12,'OKI bytes and 12 states matched',flush=True)


PREVIEW = """
import {prepareEffect5} from './effect-song5.js';
import {OkiPoll5} from './oki-audition.js';
import {Cps1Score} from './score.js';
import {dispatchTick} from './dispatch.js';
const [i,version,input]=JSON.parse(process.argv[1]),bytes=Uint8Array.from(input);
const slot='OKI'+(i+1),phrases=Array.from({length:128},(_,i)=>i);
const score=new Cps1Score([{slot,bytes:bytes.slice(256)}],{version});
const poll=new OkiPoll5(), rows=[];
poll.tempo=512;
let pc=0;
for(let n=0;n<12;n++){
  if([1,2,3].includes(n))poll.loadSong(prepareEffect5(bytes,version,phrases,n===2?5:6,0));
  poll.advanceSongs();
  const track=poll.songs[i];
  if(track)pc=track.events[track.cursor-1].next;
  const frame=score.stepTick();
  for(const [,g] of dispatchTick(frame,new Set(),version,phrases,1,1,null,'driver'))
    if(g.request5!==undefined)poll.request(i,g.commands);
  const busy=[1,3,5,8,10].includes(n)?1<<i:0;
  for(const byte of poll.scan(busy)?.commands??[])rows.push(['CMD',n,byte]);
  rows.push(['STATE',n,poll.priorities[i]??0,pc,score.getState().tracks[slot].pc,poll.slots[i]?.phase??0]);
  score.stepTick();score.stepTick();
}
console.log(JSON.stringify(rows));
"""


if __name__=='__main__':
    for game in ('qtono2j','megaman'):
        for i in range(4):
            measure(Path(sys.argv[1]),game,i)
