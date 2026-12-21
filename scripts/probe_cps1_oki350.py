# SPDX-License-Identifier: BSD-3-Clause
"""Compare 3.50 OKI command batches from synthetic tracks against local msword."""
import json
from pathlib import Path
import subprocess
import sys
from probe_cps1_opcodes import capture

LUA = """
local s = manager.machine.devices[":audiocpu"].spaces["program"]
okiTap = s:install_write_tap(0xf002,0xf002,"oki",function(addr,data)
  print("OKI "..s:read_u8(0xd0ff).." "..data)
end)
s:write_u8(0xd0fe,1)
"""


def measure(root,cases):
    code = bytearray([0xf3,0x31,0xff,0xd7,0x3a,0xfe,0xd0,0xb7,0x28,0xfa,
                      0x3e,1,0x32,9,0xd0])
    payload = bytearray()
    for i,(priority,master,volume,mask,owned) in enumerate(cases):
        def store(addr,v):
            code.extend([0x3e,v,0x32,addr,0xd0])
        store(255,i)
        store(0x30,1 if priority else 2)
        store(0x20,owned)
        for voice in range(4):
            if not mask & (1<<voice):
                continue
            store(8,voice)
            store(0x33,1<<voice)
            addr = 0x7000+len(payload)
            payload.extend([26,master,7,volume,8,1,33])
            code.extend([0xdd,0x21,voice*16,0xd4,0x21,addr&255,addr>>8,
                         0x22,voice*16,0xd4,0xcd,0x3c,0x0c])
        # Flush the pending mask, run the queue reader, then drain the pairs.
        code.extend([0xcd,0xbd,0x0b,]+[0xcd,0xea,4,0xcd,0xdd,4]*7)
    code.extend([0x3e,255,0x32,255,0xd0,0x76])
    assert len(code)<8192 and len(payload)<4096
    _,out=capture(root,'msword',code,payload,LUA+"""
emu.register_frame_done(function()
  if s:read_u8(0xd0ff)==255 then print("DONE") end
end)
""")
    if 'DONE' not in out:
        raise RuntimeError('Incomplete OKI probe')
    results=[[] for _ in cases]
    for line in out.splitlines():
        if line.startswith('OKI '):
            _,i,v=line.split()
            results[int(i)].append(int(v))
    return results


PREVIEW = """
import {Cps1Score} from './score.js';
import {assembleSong} from './assembler.js';
import {PlaybackClock} from './audition-clock.js';
import {dispatchTick} from './dispatch.js';
const options={version:'3.50',base:0x7000};
const result=JSON.parse(process.argv[1]).map(([priority,master,volume,mask,effectMask])=>{
  const source=['PRIORITY '+priority];
  for(let i=0;i<4;i++) if(mask&(1<<i))
    source.push('TRACK OKI'+(i+1),'MASTER_VOL '+master,'VOL '+volume,'INSTR 1','NOTE 1, 1','END');
  const score=Cps1Score.fromBinary(assembleSong(source.join('\\n'),options),options);
  const frame=new PlaybackClock().advance(score,{effectMask});
  return [...dispatchTick(frame,new Set(),'3.50',[1],1,0,null,'driver')].flatMap(([,group])=>group.commands);
});
console.log(JSON.stringify(result));
"""


def run(root):
    cases = [(p,m,8,1<<(m%4),0) for p in (0,1) for m in range(256)]
    cases += [(p,127,v,15,0) for p in (0,1) for v in (0,1,7,8,9,10,255)]
    cases += [(p,127,8,15,mask) for p in (0,1) for mask in range(16)]
    cwd = Path(__file__).resolve().parents[1]/'docs/synth-cps1/sequencer'
    expected = json.loads(subprocess.check_output(
        ['node','--input-type=module','-e',PREVIEW,json.dumps(cases)],cwd=cwd))
    actual = []
    for i in range(0,512,80):
        actual.extend(measure(root,cases[i:min(i+80,512)]))
    actual.extend(measure(root,cases[512:]))
    if actual!=expected:
        raise ValueError([(c,a,e) for c,a,e in zip(cases,actual,expected,strict=True) if a!=e][:4])
    print('msword:',len(actual),'batches,',sum(map(len,actual)),'writes,',actual.count([]),'silent')


if __name__=='__main__':
    run(Path(sys.argv[1]))
