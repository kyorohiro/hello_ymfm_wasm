# SPDX-License-Identifier: BSD-3-Clause
"""Run paired FM tracks in the local CPS1 Z80 and compare update/scan order."""
import json
from pathlib import Path
import subprocess
import sys
from probe_cps1_opcodes import capture
from probe_cps1_fm5 import LUA
from probe_cps1_oki5 import LUA as OKI

def measure(root,game,i,mixed=False,overlap=False,direct=False):
    overlap=overlap or direct
    mixed=mixed or overlap
    load,update=(0x300,0x1fc) if game=='qtono2j' else (0x30f,0x209)
    code=bytearray([0xf3,0x31,0xff,0xd7,0x3a,0xfe,0xd0,0xb7,0x28,0xfa])
    def store(addr,value):
        code.extend([0x3e,value,0x32,addr&255,addr>>8])
    def call(addr):
        code.extend([0xcd,addr&255,addr>>8])
    track=0xd200+80*i

    for addr,value in [(0xd031,254),(track+40,255),(track+42,113),(0xd029,3),
                       (0xd023,2),(0xd017 if game=='qtono2j' else 0xd019,112)]:
        store(addr,value)
    # $7000 effect image and $7100 music. NOTE duration 3, tempo 2 vs 3 ticks/update.
    payload=bytearray(25)
    payload[2+2*i]=25
    payload.extend([8,1,6,128,7,60,45,32,7,100,46,23])
    payload=payload.ljust(256,b'\0')+bytes([8,0,7,95,40,41,42,43,8,2,44,45,46,47,32,48,49,50,23])
    if mixed:
        j=i%4
        slot=0xd180+8*j
        store(slot+1,8<<j)
        payload[18+2*j]=48
        # OKI changes the shared tempo, then FM changes it before OKI runs.
        payload[48:61]=bytes([5,1,0,7,6,34,32,5,3,0,35,32,23])
        payload[25:40]=bytes([8,1,6,128,7,60,45,5,2,0,32,7,100,46,23])
    triggers={1:(0,6),2:(0,5),3:(0,6)}
    if overlap:
        # Additional pointer tables share the original $7000 song base.
        payload[64+2+2*i]=96
        payload[96:108]=bytes([5,1,128,8,1,7,90,47,32,48,32,23])
        payload[128+18+2*j]=160
        payload[160:169]=bytes([5,2,0,7,7,35,32,34,23])
        triggers={1:(0,6),2:(64,7),3:(0,6),4:(128,5),5:(0,5),6:(128,7)}
    records={}
    if direct:
        payload[161:163]=bytes([1,128])  # TEMPO 384 distinguishes rejection from release.
        triggers={1:(0,6),6:(128,5),10:(128,4)}
        records={2:[128,3,(16<<j)+1,5],5:[128,4,(16<<j)+2,6]}
    busy_passes=[1,3,5,7,10] if direct else [1,3,5,8,10]
    for n in range(12):
        store(0xd0ff,n)

        if n in records:
            ptr=len(payload)
            payload.extend(records[n])
            code.extend([0x21,ptr&255,112+(ptr>>8)])
            call(0x295 if game=='qtono2j' else 0x2a4)
        if n in triggers:
            offset,priority=triggers[n]
            code.extend([0x21,offset+1,112,0x3e,priority])
            call(load)
        code.extend([0xdd,0x21,0,210,0xfd,0x21,64,209,6,12])
        call(update)

        if mixed:
            store(0xd0fd,1<<j if n in busy_passes else 0)
            call(0x143 if game=='qtono2j' else 0x150)
        store(0xd0fc,n)
    code.append(0x76)
    bank=bytes(b for alg in (7,4,6) for b in [120,0,0,0,0,0,0,192+alg,*range(1,21),3,25,67,4])
    _,out=capture(root,game,code,payload,LUA+(OKI if mixed else "")+f"""
stateTap=s:install_write_tap(0xd0fc,0xd0fc,"slot",function(addr,n)
  local t={track}
  print("STATE "..n.." "..s:read_u8(t+37).." "..s:read_u8(t+3).." "..s:read_u8(t+43).." "..s:read_u8(t+78))
  if {int(mixed)}==1 then print("TEMPO "..n.." "..s:read_u16(0xd022)) end
  if {int(overlap)}==1 then
    local o={0xd480+80*(i%4)}
    print("OKITRACK "..n.." "..s:read_u8(o+37).." "..s:read_u8(o+3))
  end
end)
""",fm5=bank,tracks5=True,scan5=mixed)
    actual=[[tag,*map(int,values)] for line in out.splitlines() if line.startswith(('FM ','STATE ','CMD ','TEMPO ','OKITRACK '))
            for tag,*values in [line.split()]]
    options=[i,'5.00' if game=='qtono2j' else '5.02',list(payload),list(bank),mixed,triggers,overlap,records,busy_passes]
    expected=json.loads(subprocess.check_output(['node','--input-type=module','-e',PREVIEW,json.dumps(options)],
        cwd=Path(__file__).resolve().parents[1]/'docs/synth-cps1/sequencer'))
    if not actual or actual!=expected:
        k=next((n for n,pair in enumerate(zip(actual,expected)) if pair[0]!=pair[1]),min(len(actual),len(expected)))
        raise ValueError((game,i,k,actual[k:k+6],expected[k:k+6]))
    print(game,i+1,{tag:sum(r[0]==tag for r in actual) for tag in sorted(set(r[0] for r in actual))},'matched',flush=True)


PREVIEW = """
import {prepareEffect5} from './effect-song5.js';
import {FmEffects5,musicWrites5} from './fm-effects5.js';
import {OkiPoll5} from './oki-audition.js';
import {Cps1Score} from './score.js';
import {dispatchTick} from './dispatch.js';
const [i,version,input,bank,mixed,triggers,overlap,records,busy_passes]=JSON.parse(process.argv[1]),bytes=Uint8Array.from(input);
const slot='FM'+(i+1),fmInstrumentTable=Uint8Array.from(bank);
const score=new Cps1Score([{slot,bytes:bytes.slice(256)}],{version,fmInstrumentTable});
const fx=new FmEffects5(),rows=[],audible=new Set();
const poll=new OkiPoll5();
fx.tempo=poll.tempo=512;
let pc=0,okiPc=0;
for(let n=0;n<12;n++){
  const write=(r,v)=>rows.push(['FM',n,r,v]);
  if(records[n]){
    const r=records[n];
    fx.peers.direct(r,n);
    poll.requestEffect(r,null,0,44100,n);
  }
  if(triggers[n]){
    const [offset,priority]=triggers[n];
    const image=bytes.slice();
    image.set(bytes.slice(offset,offset+25));
    const song=prepareEffect5(image,version,[1,2],priority,0,fmInstrumentTable);
    fx.load(song,write);
    if(mixed)poll.loadSong(song);
  }
  fx.advance(write);
  const track=fx.tracks[i];
  if(track)pc=track.events[track.cursor-1].next;
  const frame=score.stepTick();
  for(const [item,g] of dispatchTick(frame,audible,version,[],1,1,null,'driver'))
    for(const w of musicWrites5(item,g.writes))
      if(fx.accept(w.register,w.value,w.owner5,w.patch5))write(w.register,w.value);
  const bgm=score.getState().tracks[slot];
  if(mixed){
    poll.updateTracks(id=>fx.peers.retire(id));
    poll.advanceSongs();
    if(fx.tempo!==poll.tempo)throw Error('tempo mismatch');
    for(const v of poll.scan(busy_passes.includes(n)?1<<(i%4):0)?.commands??[])rows.push(['CMD',n,v]);
  }
  rows.push(['STATE',n,track?.priority??0,pc,bgm.pc,bgm.instrument]);
  if(mixed)rows.push(['TEMPO',n,fx.tempo]);
  if(overlap){
    const t=poll.songs[i%4];
    if(t)okiPc=t.events[t.cursor-1].next;
    rows.push(['OKITRACK',n,poll.priorities[i%4]??0,okiPc]);
  }
  score.stepTick();score.stepTick();
}
console.log(JSON.stringify(rows));
"""


if __name__=='__main__':
    for game in ('qtono2j','megaman'):
        for i in range(8):
            measure(Path(sys.argv[1]),game,i,'--mixed' in sys.argv,'--overlap' in sys.argv,'--direct' in sys.argv)
