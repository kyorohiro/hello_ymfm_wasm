// SPDX-License-Identifier: BSD-3-Clause
// Local observations only. No audio, payload bytes or per-song traces exported.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {gbsTracks} from '../synth-dmg/gbs.js';
import {createGbsDriver,readGbsHeader} from '../vgm_analyzer/gbs/driver.js';
import {sequenceProfile} from './analyzer/gbs_sequence.js';

const layouts={
  ffa:[0xff92,0x7b3c,0x7b86],
  ffl1:[0xffe4,0x6bc7,0x6c0f],
  ffl2:[0xffb2,0x7ac5,0x7b37],
  ffl3:[0xffbc,0x66f2,0x6774]
};

function prepare(bytes,track,redirect,onRomRead){
  const next=createGbsDriver(bytes,track,{onRomRead});
  next();
  if(redirect){
    // II only. Change the INIT mailbox destination in the emulated checkpoint.
    const state=next.save();
    state.ram[0xffb0]=state.ram[0xffb1];
    state.ram[0xffb1]=0;
    next.restore(state);
  }
  for(let i=0;i<15;i++)next();
  return next;
}

function request(next,slot,id){
  const state=next.save();
  state.ram[slot]=id;
  next.restore(state);
  return next();
}

export function probe(bytes){
  const digest=createHash('sha256').update(bytes).digest('hex');
  const profile=sequenceProfile(digest);
  if(!profile)throw Error('Unrecognized GBS revision');
  const {load,count}=readGbsHeader(bytes);
  const [slot,pulse,noise]=layouts[profile],size=(noise-pulse)/2;
  const at=a=>112+a-load;
  const redirected=profile==='ffl2';
  function scan(redirect){
    let accepted=0;
    for(let track=1;track<=count;track++){
      const reads=new Set();
      const next=prepare(bytes,track,redirect,a=>reads.add(a));
      reads.clear();
      request(next,slot,1);
      if(!next.save().ram[slot]&&reads.has(pulse)&&reads.has(noise))accepted++;
    }
    return accepted;
  }
  const reads=new Set();
  const next=prepare(bytes,1,redirected,a=>reads.add(a)),baseline=next.save();
  const active=[0,0,0,0];
  for(let id=1;id<=size;id++){
    next.restore(baseline);
    reads.clear();
    request(next,slot,id);
    assert.equal(next.save().ram[slot],0);
    let mask=0;
    for(const [bit,base] of [pulse,noise].entries()){
      const addr=base+2*(id-1);
      assert(reads.has(addr)&&reads.has(addr+1));
      const dest=bytes[at(addr)]|bytes[at(addr)+1]<<8;
      if(profile==="ffl3"&&dest===0){assert(!reads.has(0));continue;}
      assert(dest>=noise+2*size&&at(dest)<bytes.length);
      assert(reads.has(dest));
      if(bytes[at(dest)])mask|=1<<bit;
    }
    active[mask]++;
  }
  return {profile,count,normal:scan(false),redirected:redirected?scan(true):null,
    size,active,timing:timing(bytes,profile),conflict:conflict(bytes,profile,count)};
}

// Redirect ID 1 in a private copy to two synthetic records plus terminators.
// Track reads at the record boundaries independently of background writes.
function synthetic(original,profile,oneShot){
  const [slot,pulse,noise]=layouts[profile];
  const bytes=new Uint8Array(original),at=a=>112+a-readGbsHeader(bytes).load;
  const start=2*noise-pulse;
  const p=start,n=start+16;
  bytes.set([p&255,p>>8],at(pulse));
  bytes.set([n&255,n>>8],at(noise));
  bytes.set([3,0,64,0x88,23,128,2,0,64,0x88,24,128,0],at(p));
  bytes.set([2,0x78,47,4,0x78,48,0],at(n));
  if(oneShot){
    bytes[at(p)]=bytes[at(n)]=32;
    bytes[at(p+6)]=bytes[at(n+3)]=0;
  }
  return {bytes,p,n,slot};
}

function conflict(original,profile,count){
  const {bytes,slot}=synthetic(original,profile,true);
  const totals=[];
  const residual=[0,0,0,0,0];
  for(let track=1;track<=count;track++){
    const ref=prepare(bytes,track,profile==='ffl2');
    const fx=prepare(bytes,track,profile==='ffl2');
    request(fx,slot,1);
    ref();
    for(let i=1;i<=64;i++){
      const region=i<32?0:i===32?1:2;
      const groups=totals[region]??=Array.from({length:3},()=>[0,0,0]);
      const a=ref(),b=fx();
      if(i<32)for(const {register:r} of b)if(r<=4)residual[r]++;
      for(const [g,match] of [r=>r>=0&&r<=4,r=>r>=16&&r<=19,
          r=>r>=5&&r<=14||r>=32&&r<=47].entries()){
        const project=w=>w.filter(x=>match(x.register)).map(x=>[x.register,x.value]);
        const x=project(a),y=project(b);
        groups[g][0]+=x.length;
        groups[g][1]+=y.length;
        if(JSON.stringify(x)!==JSON.stringify(y))groups[g][2]++;
      }
    }
  }
  return {totals,residual};
}

function timing(original,profile){
  const {bytes,p,n,slot}=synthetic(original,profile,false);
  const events=[];
  for(const retrigger of [false,true]){
    const reads=new Set();
    const next=prepare(bytes,1,profile==='ffl2',a=>reads.add(a));
    const calls=[[],[]];
    for(let i=0;i<10;i++){
      reads.clear();
      const writes=i===0||retrigger&&i===1?request(next,slot,1):next();
      for(const [ch,base] of [p,n].entries()){
        const stride=ch?3:6;
        for(let j=0;j<=2;j++){
          if(!reads.has(base+j*stride))continue;
          calls[ch].push(i);
          if(j<2)assert(writes.some(w=>w.register===(ch?18:3)&&w.value===(ch?47:23)+j));
        }
      }
    }
    events.push(calls);
  }
  return events;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  for(const file of process.argv.slice(2)){
    const {tracks}=await gbsTracks(new File([await readFile(file)],file));
    for(const bytes of new Set([...tracks.values()].map(t=>t.bytes)))
      console.log(JSON.stringify(probe(bytes)));
  }
}
