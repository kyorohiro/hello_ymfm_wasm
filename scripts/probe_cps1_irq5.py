# SPDX-License-Identifier: BSD-3-Clause
"""Measure stock 5.x Timer B and bus timing in an audio-only MAME machine."""
from collections import Counter, defaultdict
import json
import subprocess
from pathlib import Path
from statistics import mean
import sys
from probe_cps1_opcodes import capture

LUA="""
local m=manager.machine
local cpu=m.devices[":audiocpu"]
local s=cpu.spaces["program"]
local function log(a,d)
  if a==0xd001 and cpu.state["PC"].value==0x143 then
    print("SLOT "..s:read_u8(0xd180).." "..s:read_u8(0xd183).." "..s:read_u8(0xd184))
  end
  local t=m.time
  print(string.format("TRACE %04X %04X %02X %d %018d",cpu.state["PC"].value,a,d,t.seconds,t.attoseconds))
end
counts=s:install_write_tap(0xd000,0xd003,"irq",log)
writes=s:install_write_tap(0xf000,0xf002,"chip",log)

local n=0
emu.register_frame_done(function()
 n=n+1
 if n==15 then m.devices[":maincpu"].spaces["program"]:write_u16(0x800180,1) end
end)
"""

# Blank sample ROM, OKI1 only. Snapshot pending requests at the observed
# service time. No register trace or sample data is stored on disk.
REPLAY = """
import {readFileSync} from 'node:fs';
import {OkiPoll5} from './oki-audition.js';
const poll=new OkiPoll5(), rows=[];
for(const [cycle,phase,select,start] of JSON.parse(readFileSync(0,'utf8'))){
  if(phase===1)poll.request(0,[select,start]);
  else if(phase===255)poll.slots[0]={phase};
  if(phase!==(poll.slots[0]?.phase??0))throw Error('Unexpected OKI1 phase '+phase);
  poll.next=cycle+(phase===2?156:152);
  const send=value=>rows.push([at,value]);
  let at=poll.next;
  poll.service(3579545,0,send);
  if(poll.trigger){at=Math.round(poll.nextBus);poll.service(3579545,0,send);}
}
console.log(JSON.stringify(rows));
"""

CLOCK = 3579545
PERIOD = 1024 * (256 - 0xf9)


def measure(root, game):
    # Leave the audio program, vectors, song tables and initialization intact.
    _, out = capture(root, game, None, b'', LUA)
    slots = iter([list(map(int,r.split()[1:])) for r in out.splitlines() if r.startswith('SLOT ')])
    samples, writes = [], []
    events = defaultdict(list)
    pairs = Counter()
    timer = []
    address = None
    select = None
    starts = Counter()
    counts = Counter()
    previous = 0
    buffered = 0
    for line in out.splitlines():
        if not line.startswith('TRACE '):
            continue
        _, pc, addr, value, seconds, fraction = line.split()
        attos = int(seconds)*10**18 + int(fraction)
        cycle = round(attos*CLOCK/10**18)
        events[pc, addr].append(cycle)
        if addr=='D000' and pc=='0057':
            buffered+=1
        if addr=='D001' and pc in ('0143','0150'):
            cur=int(value,16)
            if (cur-previous)%256 != buffered:
                raise ValueError((game, 'counter advance', buffered, previous, cur))
            counts[buffered] += 1
            if game=='qtono2j':
                samples.append([cycle, *next(slots)])
            previous=cur
            buffered=0
        if addr == 'F002':
            writes.append([cycle,int(value,16)])
            if select is not None:
                starts[cycle-select] += 1
                select = None
            elif int(value,16)&128:
                select = cycle
        if addr == 'F000':
            address = (int(value, 16), cycle)
        elif addr == 'F001' and address:
            register, start = address
            if register in (0x12, 0x14):
                timer.append((register, int(value, 16)))
            pairs['ack' if pc == '0053' else 'FM', cycle-start] += 1
            address = None

    irq = events['0057', 'D000']
    host = events['006A', 'D002']
    track = events['0060', 'D003']
    poll_pc, pass_pc = ('0143','01E7') if game=='qtono2j' else ('0150','01F4')
    polls = events[poll_pc, 'D001']
    passes = events[pass_pc, 'D003']
    if len(irq)<450 or timer != [(0x12, 0xf9)] + [(0x14, 0x3a)]*(1+len(irq)):
        raise ValueError((game, 'timer initialization or IRQ acknowledgement',len(irq),timer[:5]))
    if not counts or max(counts)<2 or sum(k*v for k,v in counts.items())+buffered!=len(irq):
        raise ValueError((game,'missing delayed scans',counts))
    print('IRQs per poll',counts)
    if samples:
        result=subprocess.run(['node','--input-type=module','-e',REPLAY],check=True,
            cwd=Path(__file__).resolve().parents[1]/'docs/synth-cps1/sequencer',
            input=json.dumps(samples),text=True,capture_output=True)
        actual=json.loads(result.stdout)
        if actual!=writes:
            raise ValueError(('OKI replay',len(actual),len(writes),
                next((i for i,(a,b) in enumerate(zip(actual,writes)) if a!=b),None)))
        print('OKI bytes and write cycles matched',len(actual))
    print(game, 'poll counter writes',len(polls),'track counter drains',len(passes))
    for label, times, stride in [('irq',irq,1),('host',host,4),('track',track,8)]:
        gaps = [b-a for a,b in zip(times,times[1:])]
        if abs(len(times)*stride-len(irq))>=stride or abs(mean(gaps)-PERIOD*stride)>3:
            raise ValueError((game,label,len(times),mean(gaps)))
        print(label,len(times),min(gaps),round(mean(gaps),4),max(gaps),'cycles')
    if not pairs['FM',41] or pairs['ack',41]!=len(irq) or any(gap!=41 for _,gap in pairs):
        raise ValueError((game,'YM bus timing',pairs))
    print('YM address to data cycles',pairs.most_common(8))
    if game=='qtono2j' and (not starts or set(starts)!={26}):
        raise ValueError((game,'OKI pair timing',starts))
    print('OKI select to start cycles',starts)
    print('OKI command writes',sum(len(t) for (_,addr),t in events.items() if addr=='F002'))


if __name__ == '__main__':
    for game in ('qtono2j','megaman'):
        measure(Path(sys.argv[1]),game)
