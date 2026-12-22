# SPDX-License-Identifier: BSD-3-Clause
"""Compare CPS1 5.x host fade state and synthetic FM/OKI attacks with local MAME."""
import json
from pathlib import Path
import subprocess
import sys
from probe_cps1_opcodes import capture
from probe_cps1_fm5 import LUA

CASES = [(0,0,0),(248,0,1),(248,255,1),(0,0,63),(249,1,3),
         (249,128,20),(248,255,255),(249,255,1),(0,0,127),(0,0,129),
         (0,0,1),(248,255,128),(249,0,1),(248,255,255),(0,0,2),(0,0,1)]
PREVIEW = """
import {Cps1Score} from './score.js';
import {updateMs5} from './timer5.js';
import {MusicFade5} from './fade5.js';
import {dispatchTick} from './dispatch.js';
const [version,cases,bank,fm,oki]=JSON.parse(process.argv[1]);
const score=new Cps1Score([{slot:'FM1',bytes:Uint8Array.from([...fm,23])},
  {slot:'OKI1',bytes:Uint8Array.from([...oki,23])}],{version,fmInstrumentTable:Uint8Array.from(bank)});
const fade=new MusicFade5(),rows=[],audible=new Set();
let timeMs=0;
for(const [i,[cmd,speed,steps]] of cases.entries()){
  if(cmd)fade.send(cmd,speed);
  const frame=score.stepTick();
  timeMs+=steps*updateMs5/2;
  fade.apply({...frame,timeMs});
  const {active,phase,command}=fade.state;
  rows.push(['STATE',i,phase,active?(command===248?1:255):0]);
  for(const [,group] of dispatchTick(frame,audible,version,[11],1,1,null,'driver')){
    for(const w of group.writes)rows.push(['FM',i,w.register,w.value]);
    for(const byte of group.commands)rows.push(['OKI',i,byte]);
  }
  score.stepTick();score.stepTick();
}
console.log(JSON.stringify(rows));
"""


def compare(root,game,version):
    host,update,note,scan=(0x25a,0x1bb,0x673,0x143) if game=='qtono2j' else (0x267,0x1c8,0x67d,0x150)
    bank=[]; fm=[]; oki=[]
    for i in range(len(CASES)):
        bank.extend([120,0,0,0,0,0,0,192+i%8,*range(20),3,25,67,249 if i==7 else 4])
        fm.extend([8,i,7,127,45])
        oki.extend([7,8,44])
    code=bytearray([0xf3,0x31,0xff,0xd7,0x3a,0xfe,0xd0,0xb7,0x28,0xfa])
    def store(addr,value):
        code.extend([0x3e,value,0x32,addr&255,addr>>8])
    def call(addr):
        code.extend([0xcd,addr&255,addr>>8])
    for addr,v in [(0xd005,255),(0xd031,254),(0xd22a,112),(0xd4aa,113),
                   (0xd021,3),(0xd181,8)]:
        store(addr,v)
    for i,(cmd,speed,steps) in enumerate(CASES):
        store(0xd0ff,i)
        if cmd:
            store(0xd100,cmd)
            if game=='qtono2j':
                store(0xd140,speed)
                store(0xd011,1)
                store(0xd012,0)
            else:
                store(0xd101,speed)
                store(0xd012,2)
                store(0xd013,0)
            call(host)
        if steps:
            code.extend([6,steps,0xc5])
            call(update)
            code.extend([0xc1,0x10,0xf9])
        store(0xd0fc,i)
        for ch,track in [(0,0xd228),(8,0xd4a8)]:
            store(0xd004,ch)
            code.extend([0xdd,0x21,track&255,track>>8,0xfd,0x21,0x80,0xd1])
            call(note)
        call(scan)
        store(0xd180,0)
    code.append(0x76)
    payload=bytes(fm).ljust(256,b'\0')+bytes(oki)
    _,out=capture(root,game,code,payload,LUA+"""
stateTap=s:install_write_tap(0xd0fc,0xd0fc,"state",function(addr,i)
  print("STATE "..i.." "..s:read_u16(0xd034).." "..s:read_u8(0xd036))
end)
busyTap=s:install_read_tap(0xf002,0xf002,"busy",function() return 0 end)
okiTap=s:install_write_tap(0xf002,0xf002,"cmd",function(addr,data)
  print("OKI "..s:read_u8(0xd0ff).." "..data)
end)
""",fm5=bytes(bank),scan5=True,fade5=True)
    actual=[[tag,*map(int,values)] for line in out.splitlines() if line.startswith(('FM ','OKI ','STATE '))
            for tag,*values in [line.split()]]
    expected=json.loads(subprocess.check_output(['node','--input-type=module','-e',PREVIEW,
        json.dumps([version,CASES,bank,fm,oki])],cwd=Path(__file__).resolve().parents[1]/'docs/synth-cps1/sequencer'))
    if actual!=expected:
        for tag in ('STATE','FM','OKI'):
            a,b=([r for r in data if r[0]==tag] for data in (actual,expected))
            if a!=b:
                k=next((i for i,pair in enumerate(zip(a,b)) if pair[0]!=pair[1]),min(len(a),len(b)))
                print(tag,k,a[k:k+5],b[k:k+5])
        raise ValueError(game)
    print(game,{tag:sum(r[0]==tag for r in actual) for tag in ('STATE','FM','OKI')},'matched')


if __name__=='__main__':
    for game,version in [('qtono2j','5.00'),('megaman','5.02')]:
        compare(Path(sys.argv[1]),game,version)
