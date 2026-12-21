# SPDX-License-Identifier: BSD-3-Clause
"""Check 3.50 FM attack levels against a local Z80 using synthetic records."""
import json
from pathlib import Path
import subprocess
import sys
from probe_cps1_opcodes import capture

LUA = """
local s = manager.machine.devices[":audiocpu"].spaces["program"]
local reg = 0
levelTap = s:install_write_tap(0xf000,0xf001,"level",function(addr,data)
  if addr == 0xf000 then reg = data
  else print("WRITE "..reg.." "..data) end
end)
s:write_u8(0xd0fe,1)
"""

PREVIEW = """
import {fm350VolumeWrites,fm425Patch,driverPatch425} from './fm-audition.js';
const writes=[];
for(const [record,volume,master,keys] of JSON.parse(process.argv[1])) {
  writes.push(...driverPatch425(0,fm425Patch(0,record)));
  for(const [bias,kc] of keys) {
    writes.push(...fm350VolumeWrites(0,record,volume,kc,bias,master,1),
      {register:40,value:kc},{register:48,value:0},{register:8,value:120});
  }
}
console.log(JSON.stringify(writes.map(w=>[w.register,w.value])));
"""


def run(root):
    code = bytearray([0xf3,0x31,0xff,0xd7,0xdd,0x21,0,0xd2,0x3a,0xfe,0xd0,0xb7,0x28,0xfa,
                      0x3e,1,0x32,0x30,0xd0,0x21,0,0x70,0x22,0,0xd2])
    payload = bytearray()
    cases = []
    for alg in range(8):
        record = [0,0,0,0,0,alg,0,120, 1,0,0x10, 4,15,0x73, 8,143,0x55, 98,8,0xfe]+[1]*4+[31]*4+[0]*8+[15]*4
        addr = 0x7400+40*alg
        # Enter after INSTR pointer lookup, with IY on an original 40-byte record.
        code.extend([0xfd,0x21,addr&255,addr>>8,0xcd,0xdf,0x0d])
        volume,master = 127-(alg%3)*20,127-(alg%2)*13
        def control(op,value):
            payload.append(value)
            code.extend([0x3e,op,0xcd,0x20,0x0d])
        control(7,volume)
        control(26,master)
        keys = []
        for i in range(64):
            bias = i+64*(alg%4)
            kc = 2*i
            keys.append([bias,kc])
            control(25,bias)
            # NOTE entry with KC already resolved.
            code.extend([0x3e,kc,0xcd,0x0d,0x08])
        cases.append([record,volume,master,keys])
    code.append(0x76)
    payload.extend(bytes(1024-len(payload)))
    for record,*_ in cases:
        payload.extend(record)
    _,output = capture(root,'msword',code,payload,LUA)
    actual = [list(map(int,l.split()[1:])) for l in output.splitlines() if l.startswith('WRITE ')]
    cwd = Path(__file__).resolve().parents[1]/'docs/synth-cps1/sequencer'
    expected = json.loads(subprocess.check_output(
        ['node','--input-type=module','-e',PREVIEW,json.dumps(cases)],cwd=cwd))
    if actual!=expected:
        diff=[(i,a,b) for i,(a,b) in enumerate(zip(actual,expected)) if a!=b]
        raise ValueError((len(actual),len(expected),len(diff),diff[:10]))
    print('msword: 8 algorithms, 512 attacks,',len(actual),'writes matched')


if __name__=='__main__':
    run(Path(sys.argv[1]))
