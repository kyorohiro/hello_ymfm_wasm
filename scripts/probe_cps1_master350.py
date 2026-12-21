# SPDX-License-Identifier: BSD-3-Clause
"""Exercise both 3.50 header paths and master latches with original inputs."""
from pathlib import Path
import sys
import json
import subprocess
from probe_cps1_opcodes import capture

LUA = """
local s = manager.machine.devices[":audiocpu"].spaces["program"]
local reg = 0
tap350 = s:install_write_tap(0xf000,0xf001,"attack",function(addr,data)
  if addr == 0xf000 then reg = data
  elseif reg==96 then
    print("TL "..s:read_u8(0xd045).." "..s:read_u8(0xd04b).." "..data)
  end
end)
s:write_u8(0xd0fe,1)
"""

PREVIEW = """
import {Cps1Score} from './score.js';
import {demoFm350} from './fm-audition.js';
import {assembleSong} from './assembler.js';
const options={version:'3.50',base:0x7000,fmInstrumentTable:demoFm350};
const rows=[];
for (const priority of [0,1]) {
  const source=['PRIORITY '+priority,'TRACK FM1','INSTR 0','OCTAVE 3','NOTE 13, 1'];
  for(let n=0;n<256;n++)source.push('MASTER_VOL '+n,'NOTE 13, 1');
  const score=Cps1Score.fromBinary(assembleSong([...source,'END'].join('\\n'),options),options);
  while(!score.ended) {
    for(const row of score.stepTick().instructions)
      if(row.mnemonic==='NOTE')rows.push([score.getState().fmMasterAttenuation,row.fmPreview.writes[0].value]);
  }
}
console.log(JSON.stringify(rows));
"""


def run(root):
    # Start at the header read. Unused pointers lead to END, as in this driver.
    code = bytearray([0xf3,0x31,0xff,0xd7,0x3a,0xfe,0xd0,0xb7,0x28,0xfa])
    payload = bytearray(0x340)
    payload[0x330] = 0x17
    for priority in (0,1):
        offset = 32*priority
        page = 0x71+priority
        payload[offset:offset+25] = bytes([priority,page,0]+[0x73,0x30]*11)
        payload[page*256-0x7000:page*256-0x7000+256] = bytes(range(256))
        code.extend([0x21,offset,0x70,0xcd,0x6b,0x01])
    # Isolate FM1 in each context. The scheduler uses odd D030 for D200.
    payload[0x300:0x314] = bytes([0,0,0,0,0,7,0,120,2,0,0x70]+[111,0,0]*3)
    code.extend([0xaf,0x32,8,0xd0,0x32,9,0xd0,0x32,0x10,0xd0,0xfd,0x21,0,0x73])
    attack = [0x3e,62,0xcd,0x0d,8]
    for mode in (2,1):
        code.extend([0xdd,0x21,0,0xd1+mode,0xdd,0x36,0x12,0xc7,0x3e,mode,0x32,0x30,0xd0,*attack,0x06,0])
        loop = [0xc5,0x3e,26,0xcd,0x20,0x0d,*attack,0xc1]
        code.extend([*loop,0x10,256-len(loop)-2])
    code.append(0x76)
    _,out = capture(root,'msword',code,payload,LUA)
    rows = [list(map(int,l.split()[1:])) for l in out.splitlines() if l.startswith('TL ')]
    if len(rows)!=514:
        raise ValueError((len(rows),rows[:4],rows[-4:]))
    for i,(effect,music,level) in enumerate(rows):
        n=(i%257)-1
        expected = [0,4 if i==0 else 127] if n<0 else ([0,min(127,4+((127-n)&255))] if i<257 else [(127-n)&255,127])
        if [effect,music]!=expected:
            raise ValueError((i,rows[i],expected))
    cwd = Path(__file__).resolve().parents[1]/'docs/synth-cps1/sequencer'
    preview = json.loads(subprocess.check_output(['node','--input-type=module','-e',PREVIEW],cwd=cwd))
    if preview!=[[row[1 if i<257 else 0],row[2]] for i,row in enumerate(rows)]:
        raise ValueError([(i,row,tl) for i,(row,tl) in enumerate(zip(rows,preview)) if [row[1 if i<257 else 0],row[2]]!=tl][:8])
    print('msword: both master latches and FM1 carrier TL matched across 514 attacks')


if __name__=='__main__':
    run(Path(sys.argv[1]))
