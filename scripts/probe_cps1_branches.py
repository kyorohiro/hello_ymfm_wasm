# SPDX-License-Identifier: BSD-3-Clause
"""Check 3.50 and 5.x branch reads and loop RAM against the original FM and OKI steps."""
import json
from pathlib import Path
import subprocess
import sys
from probe_cps1_opcodes import capture

LUA = """
local s=manager.machine.devices[":audiocpu"].spaces["program"]
local ix=TRACK
local reads=""
fetch=s:install_read_tap(0x7000,0x73ff,"track",function(a,d)
 reads=reads.." "..a
end)
snapshot=s:install_write_tap(0xd0ff,0xd0ff,"step",function()
 local row="STEP "..(PC_HI*256+PC_LO).." "..s:read_u8(ix+FLAGS)
 for j=0,3 do row=row.." "..s:read_u8(ix+28+j) end
 print(row..reads)
 reads=""
end)
s:write_u8(0xd0fe,1)
"""

PREVIEW = '''
import {Cps1Track} from './docs/synth-cps1/sequencer/track.js';
const [version,slot,tracks]=JSON.parse(process.argv[1]);
const results=[];
for(const [base,bytes,count] of tracks){
  const track=new Cps1Track(Uint8Array.from(bytes),{base,version,slot});
  for(let i=0;i<count;i++){
    if(i)for(let tick=0;tick<3;tick++)track.advanceTick();
    const reads=[];
    while(track.ready){
      const row=track.stepInstruction();
      for(let j=0;j<(row.fetchCount??row.bytes.length);j++)reads.push(row.pc+j);
      if(reads.length>50)throw Error('Unexpected unbounded branch');
    }
    const state=track.getState();
    results.push([state.pc,state.noteFlags,...state.loops.map(v=>v?.counter??0),...reads]);
  }
}
console.log(JSON.stringify(results));
'''


def cases():
    for slot in range(4):
        loop, brk = 14+slot, 18+slot
        for count in (0,1,2,255):
            yield [33,loop,count,255,251,34], min(4,count+2) if count else 4
        yield [loop,2,0,1,34,35], 1
        yield [33,loop,2,0,0,34,loop,7,255,251,35], 4
        yield [33,brk,8,0,4,loop,2,255,247,34], 4
    yield [22,0,1,34,35,22,255,252], 3
    yield [14,1,1,0]+[34]*256+[35], 1


def absolute(track,base):
    # Relocate the synthetic cases only. The long forward case has NOTE padding.
    result=track.copy()
    pos=0
    while pos<len(track):
        op=track[pos]
        if op>=32:
            pos+=1
            continue
        pos+=3 if op==22 else 4
        address=(base+pos+int.from_bytes(bytes(track[pos-2:pos]),'big'))&65535
        result[pos-2:pos]=address.to_bytes(2,'big')
    return result


def run(root,game,oki):
    early=game=='msword'
    step = {'msword':0xc3c if oki else 0x68d,'qtono2j':0x673,'megaman':0x67d}[game]
    page=(0xd4 if oki else 0xd3) if early else 0xd2
    hi,lo=(1,0) if early else (2,3)
    lua=LUA.replace('TRACK',str(page<<8)).replace('FLAGS','2' if early else '6')
    lua=lua.replace('PC_HI',f's:read_u8(ix+{hi})').replace('PC_LO',f's:read_u8(ix+{lo})')
    code=bytearray([0xf3,0x31,0xff,0xd7,0x3a,0xfe,0xd0,0xb7,0x28,0xfa])
    payload=bytearray()
    tracks=[]

    def store(addr,value):
        code.extend([0x3e,value,0x32,addr&255,addr>>8])

    store(0xd004,8 if oki else 0)
    store(0xd021,1)
    for track,count in cases():
        base=0x7000+len(payload)
        if early:
            track=absolute(track,base)
        tracks.append([base,track,count])
        payload.extend(track+[23])
        # Reset isolated scratch track, then execute to each timed event.
        code.extend([0x21,0,page,0x36,0,0x11,1,page,1,39,0,0xed,0xb0,0xdd,0x21,0,page])
        store((page<<8)+hi,base>>8)
        store((page<<8)+lo,base&255)
        if early:
            code.extend([0xfd,0x21,0,0x74,0x21,0,0x74,0x22,0x10,0xd3])
            store(0xd047,1)
        else:
            code.extend([0xfd,0x21,128,0xd1])
            store(0xd21a,120)
        for i in range(count):
            # Magic Sword OKI entry fetches directly, bypassing its wait.
            code.extend([0xcd,step&255,step>>8]*(1 if not i or (early and oki) else 3))
            store(0xd0ff,i)
    code.append(0x76)
    assert len(code)<=8192 and len(payload)<=1024
    if early:
        payload=payload.ljust(1024,b'\0')+bytes([0,0,0,0,0,7,0,120])+bytes(32)
    _,out=capture(root,game,code,payload,lua)
    actual=[list(map(int,line.split()[1:])) for line in out.splitlines() if line.startswith('STEP ')]
    slot='OKI1' if oki else 'FM1'
    version={'msword':'3.50','qtono2j':'5.00','megaman':'5.02'}[game]
    data=json.dumps([version,slot,tracks])
    expected=json.loads(subprocess.check_output(['node','--input-type=module','-e',PREVIEW,data]))
    if len(actual)!=len(expected):
        raise ValueError((game,slot,len(actual),len(expected)))
    diffs=[(i,a,b) for i,(a,b) in enumerate(zip(actual,expected)) if a!=b]
    if diffs:
        raise ValueError((game,slot,diffs[:2]))
    print(game,slot,len(actual),'snapshots',sum(len(a)-6 for a in actual),'reads matched',flush=True)


if __name__=='__main__':
    for game in ('msword','qtono2j','megaman'):
        for oki in (False,True):
            run(Path(sys.argv[1]),game,oki)
