# SPDX-License-Identifier: BSD-3-Clause
"""Observe 5.x OKI writes under controlled busy transitions in local MAME."""
import json
from pathlib import Path
import subprocess
import sys
from probe_cps1_opcodes import capture

LUA = """
local s=manager.machine.devices[":audiocpu"].spaces["program"]
okiRead=s:install_read_tap(0xf002,0xf002,"busy",function() return s:read_u8(0xd0fd) end)
okiWrite=s:install_write_tap(0xf002,0xf002,"cmd",function(addr,data)
  local t=manager.machine.time
  print("CMD "..s:read_u8(0xd0ff).." "..data)
  print(string.format("STAMP %d %018d",t.seconds,t.attoseconds))
end)
s:write_u8(0xd0fe,1)
"""

PREVIEW = """
import {Cps1Score} from './score.js';
import {dispatchTick} from './dispatch.js';
import {OkiPoll5} from './oki-audition.js';
const [version,tracks,scans]=JSON.parse(process.argv[1]);
const score=new Cps1Score(tracks.map(([i,bytes])=>({slot:'OKI'+(i+1),bytes:Uint8Array.from([...bytes,23])})),{version});
const phrases=Array.from({length:128},(_,i)=>i);
const poll=new OkiPoll5(), rows=[];
for(const [n,[fetch,busy]] of scans.entries()){
  if(fetch){
    const frame=score.stepTick();
    for(const [,group] of dispatchTick(frame,new Set(),version,phrases,1,0,null,'driver'))
      if(group.request5!==undefined) poll.request(group.request5,group.commands);
    score.stepTick();score.stepTick();
  }
  for(const v of poll.scan(busy)?.commands??[])rows.push([n,v]);
}
console.log(JSON.stringify(rows));
"""


def compare(root,game,version,tracks,scans):
    entry,scan,gain=(0x673,0x143,0x19) if game=='qtono2j' else (0x67d,0x150,0x1b)
    code=bytearray([0xf3,0x31,0xff,0xd7,0x3a,0xfe,0xd0,0xb7,0x28,0xfa])
    payload=bytearray()

    def store(addr,value):
        code.extend([0x3e,value,0x32,addr&255,addr>>8])

    store(0xd005,255)
    store(0xd000+gain,255)
    store(0xd031,254)
    store(0xd021,3)
    for i,track in tracks:
        ptr=0x7000+len(payload)
        store(0xd202+40*i,ptr>>8)
        store(0xd203+40*i,ptr&255)
        store(0xd181+8*i,8<<i)
        payload.extend(track)
    for n,(fetch,busy) in enumerate(scans):
        store(0xd0ff,n)
        store(0xd0fd,busy)
        if fetch:
            for i,_ in tracks:
                store(0xd004,8+i)
                code.extend([0xdd,0x21,40*i,0xd2,0xfd,0x21,128+8*i,0xd1,0xcd,entry&255,entry>>8])
        code.extend([0xcd,scan&255,scan>>8])
    code.append(0x76)
    assert len(code)<=8192 and len(payload)<=4096
    _,out=capture(root,game,code,payload,LUA,scan5=True)
    actual=[list(map(int,l.split()[1:])) for l in out.splitlines() if l.startswith("CMD ")]
    stamps=[int(t)*10**18+int(a) for t,a in
            (line.split()[1:] for line in out.splitlines() if line.startswith('STAMP '))]
    if len(stamps)!=len(actual):
        raise ValueError('Incomplete OKI timestamps')
    gaps=[round((stamps[i]-stamps[i-1])*3579545/10**18) for i in range(1,len(actual))
          if actual[i][0]==actual[i-1][0]]
    if not gaps or set(gaps)!={26}:
        raise ValueError((game,'OKI pair clocks',set(gaps)))
    expected=json.loads(subprocess.check_output(
        ['node','--input-type=module','-e',PREVIEW,json.dumps([version,tracks,scans])],
        cwd=Path(__file__).resolve().parents[1]/'docs/synth-cps1/sequencer'))
    if not actual or actual!=expected:
        i=next((i for i,(a,b) in enumerate(zip(actual,expected)) if a!=b),min(len(actual),len(expected)))
        raise ValueError((game,i,actual[i:i+8],expected[i:i+8]))
    print(game,len(scans),'scans',len(actual),'bytes matched,',len(gaps),'pairs at 26 clocks',flush=True)


if __name__=='__main__':
    root=Path(sys.argv[1])
    for game,version in [('qtono2j','5.00'),('megaman','5.02')]:
        compare(root,game,version,[(i,[7,8-i,34+i,45+i]) for i in range(4)],
                [(1,0),(0,1),(0,3),(0,7),(0,15),(1,15),(0,15),(0,14),(0,13),
                 (0,13),(0,15),(0,11),(0,15),(0,7),(0,15),(0,0)])
        track=[7,8,8,77,33,9,15,63,9,1,3,1,33,32,1,34,6,255,11,12,12,127,13,64,45]
        compare(root,game,version,[(2,track)],[(1,0)]*6)
        for op in (7,26):
            for base in (0,128):
                track=[7,8]+[b for v in range(base,base+128) for b in (op,v,45)]
                compare(root,game,version,[(1,track)],[(1,0)]*128)
