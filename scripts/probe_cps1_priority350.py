# SPDX-License-Identifier: BSD-3-Clause
"""Drive Magic Sword's effect requests and OKI scan with synthetic events."""
from pathlib import Path
import sys
import json
import subprocess
from probe_cps1_opcodes import capture
from probe_cps1_oki350 import LUA

# Each step supplies an optional (phrase, priority, loop), busy and music NOTE.
STEPS = [
    (None,0,1), ((2,5,0),1,1), ((3,4,0),1,1), ((4,5,0),1,1),
    ((5,6,0),1,1), (None,1,1), (None,0,0), (None,0,1),
    ((2,0,0),0,1), (None,1,1), (None,0,1),
    ((3,4,1),0,1), ((4,8,0),1,1), ((5,3,1),1,1), ((6,6,1),1,1),
    (None,0,1), (None,0,1), (None,1,1), (None,0,1), (None,0,1),
    ((2,6,0),1,1), (None,0,1),
]


def measure(root,voice):
    bit = 1 << (voice-1)
    ix = 16*(voice-1)
    code = bytearray([0xf3,0x31,0xff,0xd7,0x3a,0xfe,0xd0,0xb7,0x28,0xfa,
                      0x3e,255,0x32,9,0xd0,0x3e,4,0x32,0x4b,0xd0])
    payload = bytearray([8,1,7,8,33,32])
    for i,(request,busy,note) in enumerate(STEPS):
        code.extend([0x3e,i,0x32,255,0xd0])
        if request:
            phrase,priority,loop=request
            code.extend([0x21,len(payload),0x70,0xcd,0x6b,0x01])
            payload.extend([128+loop,phrase,2,bit,priority])
        # Prescribe busy before the full four-slot scan. Point music at a
        # fresh explicit NOTE or REST. Keep the effect records across scans.
        code.extend([0x3e,bit*busy,0x32,0x22,0xd0,0x21,0 if note else 5,0x70,
                     0x22,0x80+ix,0xd4,0xaf,0x32,0x83+ix,0xd4,
                     0xcd,0x5d,0x0b,0x3e,i,0x32,0xfd,0xd0])
        code.extend([0xcd,0xea,4,0xcd,0xdd,4]*7)
    code.append(0x76)
    _,out=capture(root,'msword',code,payload,LUA+"""
stateTap = s:install_write_tap(0xd0fd,0xd0fd,"state",function(addr,data)
  local a = %d
  print("STATE "..data.." "..s:read_u8(0xd050).." "..s:read_u8(a).." "..s:read_u8(a+1).." "..s:read_u8(a+4))
end)
""" % (0xd440+ix))
    rows=[]
    for line in out.splitlines():
        if line.startswith('STATE '):
            rows.append([*map(int,line.split()[2:]),[]])
        if line.startswith('OKI '):
            _,i,v=line.split()
            rows[int(i)][-1].append(int(v))
    return rows


PREVIEW = """
import {OkiSlots350} from './oki-audition.js';
import {dispatchTick} from './dispatch.js';
import {Cps1Score} from './score.js';
import {PlaybackClock} from './audition-clock.js';
const steps=JSON.parse(process.argv[1]);
const results=[];
for(let voice=1;voice<=4;voice++) {
  const slots=new OkiSlots350();
  const bit=1<<(voice-1);
  const rows=[];
  for(const [request,busy,note] of steps) {
    const commands=request ? slots.effect(voice,request[0],{priority:request[1],loop:!!request[2],attenuation:2}) : [];
    const restarts=slots.scan(busy*bit,commands.length?bit:0);
    commands.push(...restarts.flatMap(g=>g.commands));
    const bytes=Uint8Array.from(note?[8,1,7,8,33,23]:[32,23]);
    const score=new Cps1Score([{slot:'OKI'+voice,bytes}],{version:'3.50'});
    const frame=new PlaybackClock().advance(score,{effectMask:slots.mask});
    for(const [,group] of dispatchTick(frame,new Set(),'3.50',[1],1,0,null,'driver'))commands.push(...group.commands);
    const s=slots.slots[voice-1];
    rows.push([slots.mask,Number(!!s.pending),s.priority,s.saved?.priority??0,commands]);
  }
  results.push(rows);
}
console.log(JSON.stringify(results));
"""


def run(root):
    cwd = Path(__file__).resolve().parents[1]/'docs/synth-cps1/sequencer'
    expected = json.loads(subprocess.check_output(
        ['node','--input-type=module','-e',PREVIEW,json.dumps(STEPS)],cwd=cwd))
    for voice,reference in enumerate(expected,1):
        rows=measure(root,voice)
        if len(rows)!=len(STEPS):
            raise ValueError('Incomplete ownership probe')
        for i,(actual,wanted) in enumerate(zip(rows,reference,strict=True)):
            if actual!=wanted:
                raise ValueError((voice,i,actual,wanted))
        print('msword OKI',voice,len(rows),'scans,',sum(len(r[-1]) for r in rows),'writes matched')


if __name__=='__main__':
    run(Path(sys.argv[1]))
