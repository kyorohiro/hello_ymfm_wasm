# SPDX-License-Identifier: BSD-3-Clause
"""Measure concurrent 5.x BGM starts and retriggers with controlled OKI status."""
from pathlib import Path
import sys
import json
import subprocess
from probe_cps1_opcodes import capture

LUA = """
local m=manager.machine
local cpu=m.devices[":audiocpu"]
local s=cpu.spaces["program"]
local n=INITIAL
local busy=0
local pending=false
local function log(v)
 local t=m.time
 print(string.format("BUS %d %d %d %018d",n,v,t.seconds,t.attoseconds))
end
-- The main loop samples the IRQ counter before checking track work.
-- Only an equal counter pair means the loop can skip this poll.
-- A previous IRQ still awaiting acknowledgement forces a poll even
-- if the main loop has already read D000. Ignore nested/IRQ reads.
local sampled=false
phaseTap=s:install_read_tap(0xd000,0xd003,"phase",function(a,d)
 if cpu.state["SP"].value~=0xd800 then return end
 if a==0xd000 then sampled=(d==s:read_u8(0xd001))
 elseif a==0xd003 then sampled=false end
end)
irqTap=s:install_write_tap(0xd000,0xd001,"timer",function(a,d)
 local pc=cpu.state["PC"].value
 if a==0xd001 and pc==POLL then
  sampled=false
  if n>=0 and n<48 then log(-3) end
 elseif a==0xd000 and pc==0x57 and n>=0 and n<48 then
  log(sampled and -4 or -2)
 end
end)
trackTap=s:install_write_tap(0xd003,0xd003,"pass",function(a,d)
 if cpu.state["PC"].value~=PASS then return end
 n=n+1
 if n<0 or n>=48 then return end
 log(-1)
 if n%6~=0 then return end
 local k=math.floor(n/6)
 local count=k%4+1
 busy=0
 pending=false
 s:write_u8(0xd029,3)
 s:write_u8(0xd031,254)
 for i=0,11 do
  local addr=0xd228+80*i
  for j=0,39 do s:write_u8(addr+j,0) end
  if i<FM or (i>=8 and i<8+count) then
   s:write_u8(addr,255)
   s:write_u8(addr+2,112)
   s:write_u8(addr+3,i>=8 and 128+16*(i-8) or 16*math.floor(k/4))
  end
 end
 for j=0,31 do s:write_u8(0xd180+j,0) end
 for j=0,3 do s:write_u8(0xd181+8*j,8<<j) end
end)
okiRead=s:install_read_tap(0xf002,0xf002,"busy",function()
 if n>=0 and n<48 then return busy end
end)
okiWrite=s:install_write_tap(0xf002,0xf002,"write",function(a,d)
 if n<0 or n>=48 then return end
 log(d)
 if pending then busy=busy|(d>>4) pending=false
 elseif d>=128 then pending=true
 else busy=busy&(~(d>>3)) end
end)
"""


PREVIEW = '''
import {Cps1Score} from './docs/synth-cps1/sequencer/score.js';
import {dispatchTick} from './docs/synth-cps1/sequencer/dispatch.js';
import {OkiPoll5} from './docs/synth-cps1/sequencer/oki-audition.js';
import {okiPassTiming5,waitPassClocks5} from './docs/synth-cps1/sequencer/timer5.js';
const {version,bank,fm,tracks,oki}=JSON.parse(process.argv[1]);
const phrases=Array.from({length:128},(_,i)=>i);
const cases=[];
for(const track of tracks)for(let count=1;count<=4;count++){
  const rows=Array.from({length:fm},(_,i)=>({slot:'FM'+(i+1),bytes:Uint8Array.from(track)}));
  for(let i=0;i<count;i++)rows.push({slot:'OKI'+(i+1),bytes:Uint8Array.from(oki[i])});
  const score=new Cps1Score(rows,{version,fmInstrumentTable:Uint8Array.from(bank)});
  const poll=new OkiPoll5(), audible=new Set(), events=[];
  let busy=0, pending=false;
  for(let tick=0;tick<6;tick++){
    const frame=score.stepTick(), base=tick*8*7168;
    for(const [,group] of dispatchTick(frame,audible,version,phrases,1,0,null,'driver')){
      if(group.request5!==undefined)
        poll.request(group.request5,group.commands,null,base,3579545,okiPassTiming5(frame,version));
    }
    while(poll.nextBus!==null && poll.nextBus<base+8*7168){
      const at=Math.round(poll.nextBus);
      if(poll.service(3579545,busy,v=>{
        events.push([v,at-(tick>=3?24*7168:0)]);
        if(pending){busy|=v>>4;pending=false;}
        else if(v>=128)pending=true;
        else busy&=~(v>>3);
      }))poll.next=poll.nextPoll(3579545);
    }
  }
  cases.push(events);
}
const wait=oki.map((_,i)=>waitPassClocks5(fm,i+1));
console.log(JSON.stringify({cases,wait}));
'''


def run(root, game, fm, shift=0):
    entry = 0x1e7 if game=='qtono2j' else 0x1f4
    tracks = [[5,1,0,45,45,23],[5,1,0,8,0,7,96,45,8,0,7,96,45,23]]
    payload = b''.join(bytes(t).ljust(16,b'\0') for t in tracks).ljust(128,b'\0')
    oki = [[7,8,34+i,35+i,23] for i in range(4)]
    payload += b''.join(bytes(t).ljust(16,b'\0') for t in oki)
    bank = bytes([120,0,0,0,0,0,0,199,*range(1,21),3,25,67,4])
    lua = LUA.replace('POLL',str(0x143 if game=='qtono2j' else 0x150)).replace('PASS',str(entry)).replace('FM',str(fm))
    lua = lua.replace("local n=INITIAL",f"local n={-4-shift}")
    _, out = capture(root, game, None, payload, lua, fm5=bank)
    passes = [[] for _ in range(16)]
    groups = [[] for _ in range(8)]
    for line in out.splitlines():
        if not line.startswith('BUS '):
            continue
        n, v, sec, attos = map(int, line.split()[1:])
        t = round((sec*10**18+attos)*3579545/10**18)
        if v==-1:
            if n%3==0:
                start=t
        if v<0:
            passes[n//3].append((v,t-start))
        else:
            groups[n//6].append((v,t-start))
    boundaries = []
    for i, events in enumerate(passes):
        irqs = [j for j,(v,t) in enumerate(events) if v in (-2,-4)]
        if len(irqs)<16:
            raise ValueError((game,fm,i,'missing interrupt',len(irqs)))
        for index in (7,15):
            j = irqs[index]
            expected = -1 if events[j][0]==-4 else -3
            actual = next(v for v,t in events[j+1:] if v in (-1,-3))
            if actual!=expected:
                raise ValueError((game,fm,i,index,j,events[j-2:j+4]))
            poll = next(t for v,t in events[j+1:] if v==-3)
            boundaries.append((expected==-1,poll-events[j][1]))
    data = json.dumps(dict(version='5.00' if game=='qtono2j' else '5.02',
                           bank=list(bank), fm=fm, tracks=tracks, oki=oki))
    preview = json.loads(subprocess.check_output(['node','--input-type=module','-e',PREVIEW,data]))
    errors = [0,0,0,0]
    delayed = 0
    for k, (actual, predicted) in enumerate(zip(groups,preview['cases'],strict=True)):
        count = k%4+1
        if len(actual)!=5*count or [v for v,t in actual]!=[v for v,t in predicted]:
            raise ValueError((game,fm,k,actual,predicted))
        # When the first scan crosses an update boundary, the pending
        # track pass must precede the next poll. Check the actual IRQs.
        for phase, offset in enumerate((0,2*count)):
            events = passes[2*k+phase]
            polls = [t for v,t in events if v==-3]
            updates = [t for v,t in events if v==-1]
            if len(polls)<2 or len(updates)!=3:
                raise ValueError((game,fm,k,phase,events))
            if sum(v in (-2,-4) and t<polls[0] for v,t in events)<8:
                continue
            if not polls[0]<updates[1]<polls[1]:
                raise ValueError((game,fm,k,phase,events))
            if phase or count>1:
                j = offset+(1 if phase else 2)
                errors[3] = max(errors[3],abs(actual[j][1]-predicted[j][1]))
                delayed += 1
        for j, ((_,t),(_,p)) in enumerate(zip(actual,predicted)):
            index = 0 if j==0 else 1 if j==2*count else 2
            errors[index] = max(errors[index], abs(p-t))
    print(game, 'shift', shift, fm, 'FM, max clocks (select, stop, rest, delayed follow-up)', errors, delayed, flush=True)
    if delayed != (7 if fm>=6 else 0):
        raise ValueError((game,fm,'unexpected delayed follow-up count',delayed))
    if errors[2]>10752:
        raise ValueError((game,fm,'later byte exceeds 1.5 IRQ periods',errors[2]))
    if max(errors[0],errors[1],errors[3])>716:
        raise ValueError((game,fm,shift,'select/stop or delayed follow-up exceeds 0.2 ms',errors))
    return boundaries, preview['wait']


def compare_phases(root,game):
    changed = []
    track_first = 0
    for fm in range(1,9):
        normal, wait = run(root,game,fm)
        shifted, _ = run(root,game,fm,1)
        for i, (a,b) in enumerate(zip(normal,shifted,strict=True)):
            track_first += a[0]+b[0]
            if a[0]==b[0]:
                continue
            # Each group contains two attacks, each with two update boundaries.
            count = (i//4)%4+1
            extra = a[1]-b[1] if a[0] else b[1]-a[1]
            error = abs(extra-wait[count-1])
            if error>716:
                raise ValueError((game,fm,i,'wait cost outside tolerance',extra,wait[count-1]))
            changed.append(error)
    if not changed:
        raise ValueError((game,'missing opposite phases'))
    print(game,'track first',track_first,'poll first',512-track_first,
          'opposite pairs',len(changed),'max wait cost error',max(changed))


if __name__=='__main__':
    for game in ('qtono2j','megaman'):
        compare_phases(Path(sys.argv[1]),game)
