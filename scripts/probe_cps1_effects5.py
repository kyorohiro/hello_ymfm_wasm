# SPDX-License-Identifier: BSD-3-Clause
"""Compare controlled direct effect/BGM collisions on the four CPS1 5.x OKI slots."""
from pathlib import Path
import json
import subprocess
import sys
from probe_cps1_opcodes import capture
from probe_cps1_oki5 import LUA

PREVIEW = """
import {OkiPoll5} from './oki-audition.js';
const poll=new OkiPoll5(), rows=[];
for(const [n,[i,busy,event]] of JSON.parse(process.argv[1]).entries()){
  if(event==='music'){
    poll.updateTracks();
    poll.request(i,[139,16<<i]);
  }else if(event)poll.requestEffect(event);
  for(const v of poll.scan(busy)?.commands??[])rows.push(['CMD',n,v]);
  rows.push(['STATE',n,poll.slots[i]?.phase??0,Number(poll.priorities[i]!==null),poll.priorities[i]??0]);
}
console.log(JSON.stringify(rows));
"""

def cases():
    for i in range(4):
        mask=1<<i
        def effect(id,priority,repeat=0):
            return [128|repeat,id,mask*16+2,priority]
        for busy,event in [
            (0,'music'),(mask,effect(1,128)),(0,'music'),(mask,effect(2,127)),
            (mask,effect(3,128)),(0,None),(mask,effect(4,255)),(0,None),
            (mask,'music'),(0,None),(0,effect(5,0)),(0,'music'),(mask,None),
            (mask,effect(6,0,1)),(0,None),(mask,None),(0,None),(0,'music'),
            (mask,effect(7,1)),(0,None),(mask,None),(0,None),(0,'music'),
            (mask,None),(0,None)]:
            yield i,busy,event


def compare(root,game):
    effect,update,scan=(0x295,0x1fc,0x143) if game=='qtono2j' else (0x2a4,0x209,0x150)
    code=bytearray([0xf3,0x31,0xff,0xd7,0x3a,0xfe,0xd0,0xb7,0x28,0xfa])
    payload=bytearray()
    def store(addr,value):
        code.extend([0x3e,value,0x32,addr&255,addr>>8])
    def call(addr):
        code.extend([0xcd,addr&255,addr>>8])
    store(0xd031,254)
    for i in range(4):
        store(0xd181+8*i,8<<i)
    rows=list(cases())
    for n,(i,busy,event) in enumerate(rows):
        store(0xd0ff,n)
        store(0xd0fd,busy)
        ptr=0x7000+len(payload)
        if event=='music':
            payload.extend([7,8,44])
            for j in range(4):
                store(0xd4a8+80*j,int(i==j))
            addr=0xd4a8+80*i
            for offset,value in enumerate([ptr>>8,ptr&255,0,0]):
                store(addr+2+offset,value)
            code.extend([0xdd,0x21,0x80,0xd4,0xfd,0x21,0x80,0xd1,6,4])
            call(update)
        elif event:
            payload.extend(event)
            code.extend([0x21,ptr&255,ptr>>8])
            call(effect)
        call(scan)
        store(0xd0fc,i)
    code.append(0x76)
    assert len(code)<8192 and len(payload)<4096
    _,out=capture(root,game,code,payload,LUA+"""
stateTap=s:install_write_tap(0xd0fc,0xd0fc,"slot",function(addr,i)
  local track=0xd480+80*i
  print("STATE "..s:read_u8(0xd0ff).." "..s:read_u8(0xd180+8*i).." "..s:read_u8(track).." "..s:read_u8(track+37))
end)
""",scan5=True,tracks5=True)
    actual=[[tag,*map(int,values)] for line in out.splitlines() if line.startswith(('CMD ','STATE '))
            for tag,*values in [line.split()]]
    expected=json.loads(subprocess.check_output(['node','--input-type=module','-e',PREVIEW,json.dumps(rows)],
        cwd=Path(__file__).resolve().parents[1]/'docs/synth-cps1/sequencer'))
    if actual!=expected:
        k=next((i for i,pair in enumerate(zip(actual,expected)) if pair[0]!=pair[1]),min(len(actual),len(expected)))
        raise ValueError((game,k,actual[k:k+6],expected[k:k+6]))
    print(game,len(rows),'states and',len(actual)-len(rows),'command bytes matched')


if __name__=='__main__':
    for game in ('qtono2j','megaman'):
        compare(Path(sys.argv[1]),game)
