# SPDX-License-Identifier: BSD-3-Clause
"""Compare every FM bus write from synthetic 5.x instruments and BGM notes."""
import json
from pathlib import Path
import subprocess
import sys
from probe_cps1_opcodes import capture

LUA = """
local s=manager.machine.devices[":audiocpu"].spaces["program"]
local reg=0
fmTap=s:install_write_tap(0xf000,0xf001,"fm",function(addr,data)
  if addr==0xf000 then reg=data
  else print("FM "..s:read_u8(0xd0ff).." "..reg.." "..data) end
end)
s:write_u8(0xd0fe,1)
"""

PREVIEW = """
import {Cps1Score} from './score.js';
import {dispatch,eventsForTick} from './dispatch.js';
const [version,track,bank,ch]=JSON.parse(process.argv[1]);
const score=new Cps1Score([{slot:'FM'+(ch+1),bytes:Uint8Array.from([...track,23])}],
  {version,fmInstrumentTable:Uint8Array.from(bank)});
const audible=new Set(),rows=[];
while(!score.ended){
  const frame=score.stepTick();
  for(const event of eventsForTick(frame))
    for(const w of dispatch(event,audible,version,[]).writes)
      rows.push([frame.tick/3,w.register,w.value]);
}
console.log(JSON.stringify(rows));
"""


def compare(root,game,version,ch,sweep=None):
    bank,track=[],[]
    for alg in range(8):
        lfo=[200,2,150,9,2,49] if alg%2 else [0,2,155,11,3,71]
        bank.extend([8*(alg+1),*lfo,192+alg]+list(range(1,21))+[3,25,67,249 if alg==7 else 121])
        track.extend([8,alg,9,3,45])
        for volume in (0,1,63,126,127,128,254,255):
            track.extend([7,volume,46])
        track.extend([7,127,26,64,1,45,26,127,1,46])
    count=8*11
    if sweep is not None:
        count=256
        track=[8,7,7,127]
        for value in range(count):
            track.extend([sweep,value,45])
    # Select a BGM slot, unmasked, with the largest song-level multiplier.
    code=bytearray([0xf3,0x31,0xff,0xd7,0xdd,0x21,0x28,0xd2,0x3a,0xfe,0xd0,0xb7,0x28,0xfa])
    for addr,value in [(0xd004,ch),(0xd005,255),(0xd019 if game=='qtono2j' else 0xd01b,255),(0xd031,254),
                       (0xd22a,112),(0xd020,0),(0xd021,3),(0xd248,1)]:
        code.extend([0x3e,value,0x32,addr&255,addr>>8])
    entry=0x673 if game=='qtono2j' else 0x67d
    for i in range(count):
        code.extend([0x3e,i,0x32,0xff,0xd0,0xcd,entry&255,entry>>8])
    code.append(0x76)
    _,out=capture(root,game,code,bytes(track),LUA,fm5=bytes(bank))
    actual=[list(map(int,line.split()[1:])) for line in out.splitlines() if line.startswith('FM ')]
    expected=json.loads(subprocess.check_output(
        ['node','--input-type=module','-e',PREVIEW,json.dumps([version,track,bank,ch])],
        cwd=Path(__file__).resolve().parents[1]/'docs/synth-cps1/sequencer'))
    if not actual or actual!=expected:
        i=next((i for i,(a,b) in enumerate(zip(actual,expected)) if a!=b),min(len(actual),len(expected)))
        raise ValueError((game,ch,i,actual[i:i+8],expected[i:i+8]))
    print(game,ch+1,sweep,len(actual),'writes matched',flush=True)


if __name__=='__main__':
    for game,version in [('qtono2j','5.00'),('megaman','5.02')]:
        for channel in (0,7):
            compare(Path(sys.argv[1]),game,version,channel)
        for opcode in (7,26):
            compare(Path(sys.argv[1]),game,version,3,opcode)
