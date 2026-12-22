# SPDX-License-Identifier: BSD-3-Clause
"""Time synthetic FM and OKI attacks with the original 5.x IRQ and main loop."""
from pathlib import Path
import json
import subprocess
import sys
from probe_cps1_opcodes import capture

LUA = """
local m=manager.machine
local cpu=m.devices[":audiocpu"]
local s=cpu.spaces["program"]
local n=-4
local active=false
local first=false
local irq=0
local fm=0
local function log(tag)
 local t=m.time
 print(string.format("TIME %s %d %d %d %d %018d",tag,n,irq,fm,t.seconds,t.attoseconds))
end
trackTap=s:install_write_tap(0xd000,0xd003,"pass",function(a,d)
 local pc=cpu.state["PC"].value
 if pc==0x57 then irq=irq+1 end
 if pc==PASS then
  n=n+1
  active=n>=0 and n<54
  if not active then return end
  first=true
  fm=0
  log("start")
  s:write_u8(0xd029,3)
  s:write_u8(0xd031,254)
  for i=0,11 do
   local addr=0xd228+80*i
   for j=0,39 do s:write_u8(addr+j,0) end
   if i<n%9 or i==8 then
    s:write_u8(addr,255)
    s:write_u8(addr+2,112)
    local k=math.floor(n/9)
    MIX
    s:write_u8(addr+3,i==8 and 128 or 16*k)
   end
  end
  for j=0,7 do s:write_u8(0xd180+j,0) end
  s:write_u8(0xd181,8)
 elseif active and pc==POLL then
  log("poll")
  active=false
 end
end)
chipTap=s:install_write_tap(0xf001,0xf002,"write",function(a,d)
 if a==0xf001 and cpu.state["PC"].value~=0x53 then fm=fm+1 end
 if first and a==0xf002 and d>=128 then log("select") first=false end
end)
"""

PREVIEW = '''
import {Cps1Score} from './docs/synth-cps1/sequencer/score.js';
import {okiPassTiming5} from './docs/synth-cps1/sequencer/timer5.js';
const {version,bank,cases}=JSON.parse(process.argv[1]);
console.log(JSON.stringify(cases.map(tracks=>{
  const rows=tracks.map((track,i)=>({slot:'FM'+(i+1),bytes:Uint8Array.of(...track,23)}));
  rows.push({slot:'OKI1',bytes:Uint8Array.of(7,8,34,23)});
  const score=new Cps1Score(rows,{version,fmInstrumentTable:Uint8Array.from(bank)});
  return okiPassTiming5(score.stepTick(),version).clocks;
})));
'''


def run(root, game, alg):
    entry, poll, version = (0x1e7, 0x143, '5.00') if game == 'qtono2j' else (0x1f4, 0x150, '5.02')
    if alg == 7:
        tracks = [[45], [7,96,45], [8,0,7,96,45], [8,0,45], [32], [9,3,8,0,7,96,45]]
        mix = 'if k==4 then k=(i+n)%4 end'
    else:
        tracks = [[5,1,0,45], [9,3,45], [6,128,45], [8,0,7,96,45], [8,0,45], [8,0,9,3,6,128,45]]
        mix = ''
    payload = b''.join(bytes(t+[23]).ljust(16,b'\0') for t in tracks).ljust(128,b'\0')+bytes([7,8,34,23])
    bank = bytes([120,0,0,0,0,0,0,192+alg,*range(1,21),3,25,67,4])
    lua = LUA.replace('PASS',str(entry)).replace('POLL',str(poll)).replace('MIX',mix)
    _, out = capture(root, game, None, payload, lua, fm5=bank)
    elapsed = {}
    for row in out.splitlines():
        if not row.startswith('TIME '):
            continue
        _, tag, n, irq, fm, seconds, attos = row.split()
        t = round((int(seconds)*10**18+int(attos))*3579545/10**18)
        if tag == 'start':
            start = t
        elif tag == 'select' and int(n)<54:
            elapsed[int(n)] = t-start
    if len(elapsed)!=54:
        raise RuntimeError(f'{game} incomplete capture ({len(elapsed)}/54)')
    # Exclude the zero-FM controls. Group 4 varies the workload by channel.
    ids = [n for n in range(54) if n%9]
    cases = [[tracks[(i+n)%4 if mix and n//9==4 else n//9] for i in range(n%9)] for n in ids]
    data = json.dumps(dict(version=version, bank=list(bank), cases=cases))
    predictions = json.loads(subprocess.check_output(['node','--input-type=module','-e',PREVIEW,data]))
    errors = [abs(elapsed[n]-predicted) for n,predicted in zip(ids,predictions,strict=True)]
    print(game, alg, 'max clocks by group', [max(errors[i:i+8]) for i in range(0,48,8)])
    print('INSTR VOL NOTE', [elapsed[(2 if alg==7 else 3)*9+i] for i in range(1,9)])
    return max(errors)


if __name__ == '__main__':
    worst = max(run(Path(sys.argv[1]), game, alg) for game in ('qtono2j','megaman') for alg in (7,4))
    if worst > 716:
        raise SystemExit(f'Exceeded 0.2 ms tolerance ({worst} clocks)')
