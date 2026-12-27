// SPDX-License-Identifier: BSD-3-Clause
// Local observations only. No audio, payload bytes or per-song traces exported.
import {streamWithSfx} from './sfx_stream.mjs';
import {createSfx} from './sfx.mjs';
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

function prepare(bytes,track,redirect,onRomRead,onApuWrite){
  const next=createGbsDriver(bytes,track,{onRomRead,onApuWrite});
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
    size,active,timing:timing(bytes,profile),conflict:conflict(bytes,profile,count),
    durations:durations(bytes,profile),comparison:compareSfx(bytes,profile,count),
    replacement:replacement(bytes,profile,count),
    independent:independent(bytes,profile,count),
    split:[1,4].map(ch=>compareSfx(bytes,profile,count,ch)),
    loops:loops(bytes,profile),recovery:recovery(bytes,profile,count),
    nullRecovery:profile==='ffl3'?recovery(bytes,profile,count,true):null};
}

// Redirect ID 1 in a private copy to two synthetic records plus terminators.
// Track reads at the record boundaries independently of background writes.
function synthetic(original,profile,oneShot){
  const [slot,pulse,noise]=layouts[profile];
  const bytes=new Uint8Array(original),at=a=>112+a-readGbsHeader(bytes).load;
  const start=2*noise-pulse;
  const p=start,n=start+24;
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

function loops(original,profile){
  const {bytes,p,n,slot}=synthetic(original,profile,false);
  const at=a=>112+a-readGbsHeader(bytes).load;
  const first=profile==='ffl1';
  const results=[];
  for(let count=0;count<16;count++){
    const reads=new Set();
    for(const base of [p,n]){
      const data=base===p?[2,0,64,136,23,128]:[3,120,47];
      bytes.set([(first?0xe0:0xf0)+count,...data,first?0xf0:0xef,(base+1)&255,(base+1)>>8,0],at(base));
    }
    const next=prepare(bytes,1,profile==='ffl2',a=>reads.add(a));
    const stats=[[0,null],[0,null]];
    for(let i=0;i<=768;i++){
      reads.clear();
      if(i===0)request(next,slot,1);
      else next();
      for(const [ch,base] of [p,n].entries()){
        if(reads.has(base+1)){
          assert.equal(i,stats[ch][0]*(ch?3:2));
          stats[ch][0]++;
        }
        if(reads.has(base+(ch?7:10)))stats[ch][1]=i;
      }
      if(stats.every(s=>s[1]!=null))break;
    }
    results.push(stats);
  }
  return results;
}

// Compare a single nonempty stream to the same PLAY calls without a request.
function recovery(original,profile,count,nullPointer=false){
  return [0,1].map(ch=>{
    const {bytes,p,n,slot}=synthetic(original,profile,true);
    const at=a=>112+a-readGbsHeader(bytes).load;
    if(nullPointer)bytes.set([0,0],at(layouts[profile][ch?1:2]));
    else bytes[at(ch?p:n)]=0;
    const stats={other:0,held:0,paired:0,matched:0,baselinePairs:0,end:{},after:0,last:0};
    const target=r=>ch?r>=16&&r<=19:r<=4;
    const other=r=>ch?r<=4:r>=16&&r<=19;
    const select=(events,filter)=>events.filter(w=>filter(w.register));
    for(let track=1;track<=count;track++){
      const ref=prepare(bytes,track,profile==='ffl2');
      const fx=prepare(bytes,track,profile==='ffl2');
      ref();
      request(fx,slot,1);
      for(let i=1;i<=160;i++){
        const a=ref(),b=fx();
        if(JSON.stringify(select(a,other))!==JSON.stringify(select(b,other)))stats.other++;
        const x=select(a,target),y=select(b,target);
        if(i<32){
          stats.held+=y.length;
          const pairs=list=>list.filter((w,j)=>w.register===2&&w.value===8&&
            list[j+1]?.register===4&&list[j+1].value===128).length;
          const emitted=pairs(y),baseline=pairs(x);
          stats.paired+=emitted;
          stats.baselinePairs+=baseline;
          stats.matched+=Math.min(emitted,baseline);
        }else if(i===32){
          const key=y.map(w=>w.register).join(',')||'none';
          stats.end[key]=(stats.end[key]??0)+1;
        }else if(JSON.stringify(x)!==JSON.stringify(y)){
          stats.after++;
          stats.last=Math.max(stats.last,i);
        }
      }
    }
    return stats;
  });
}

const shadowAddresses={
  ffa:{nr11:0xc124,nr12:0xc128,nr13:0xc1c9,nr14:0xc1ca,pulseRoute:0xc12a},
  ffl1:{nr11:0xce18,nr12:0xce19,nr13:0xce1a,nr14:0xce1b},
  ffl2:{nr11:0xcb24,nr12:0xcb28,pulseRoute:0xcb2a},
  ffl3:{nr11:0xcb30,pulseRoute:0xcb31,noiseRoute:0xcb61}
};

function musicState(profile,ram){
  return Object.fromEntries(Object.entries(shadowAddresses[profile]).map(([key,a])=>[key,ram[a]]));
}

// Align the bus observer at SFX dispatch, after BGM.
function compareSfx(original,profile,count,early=0){
  const {bytes,p,n,slot}=synthetic(original,profile,false);
  const {load}=readGbsHeader(bytes);
  const first=profile==='ffl1';
  const stats={plays:0,writes:0,ends:0,endWrites:0};
  for(let track=1;track<=count;track++){
    const times=track<=16?track-1:3;
    const length=track%4+1;
    function stream(base,data,second){
      const target=base+1;
      const short=early===(base===p?1:4);
      const source=short?Uint8Array.of(length,...data,0):early?Uint8Array.of(length,...data,3,...second,0):
        Uint8Array.of((first?0xe0:0xf0)|times,base===p?1:length,...data,base===p?length:1,...second,
        first?0xf0:0xef,target&255,target>>8,0);
      bytes.set(source,112+base-load);
      return {base,bytes:source};
    }
    const input={pulse:stream(p,[0x21,0x81,0x98,23,0x83],[0,64,136,24,1]),noise:stream(n,[0x78,47],[0x87,48])};
    const entry={ffl1:0x6adf,ffa:0x4965,ffl2:0x4949,ffl3:0x478e}[profile];
    let route,nr51,observing=false,ends=0,bgm,ending=false;
    const actual=[],expected=[];
    const next=prepare(bytes,track,profile==='ffl2',a=>{
      if(a===entry){
        observing=true;
        nr51=route;
        if(ending)bgm=musicState(profile,next.save().ram);
      }
      if(a===p+input.pulse.bytes.length-1)ends|=1;
      if(a===n+input.noise.bytes.length-1)ends|=2;
    },(r,v)=>{
      if(observing)expected.push([r,v]);
      if(r===21)route=v;
    });
    const driver=createSfx(profile,(r,v)=>actual.push([r,v]));
    driver.start(input);
    const end=early?length+3:(length+1)*(times||256);
    const pulseEnd=early===1?length:end,noiseEnd=early===4?length:end;
    for(let i=0;i<=end;i++){
      observing=false;
      actual.length=expected.length=0;
      ends=0;
      const mask=(i===pulseEnd?1:0)|(i===noiseEnd?2:0);
      ending=mask!==0;
      bgm=undefined;
      const checkpoint=!early&&i===end?next.save():null;
      if(i===0)request(next,slot,1);
      else next();
      assert(observing);
      assert.equal(ends,mask);
      assert.deepEqual(driver.tick(nr51,bgm),[1,4].filter((ch,j)=>mask&(1<<j)));
      assert.deepEqual(actual,expected,`${profile} track ${track} early ${early} PLAY +${i}`);
      if(ending){
        stats.ends++;
        stats.endWrites+=actual.length;
        if(checkpoint){
          // Replay this PLAY with one changed BGM byte at a time. The music
          // handler can overwrite it before dispatch, so count surviving changes.
          const baseline=bgm;
          stats.changed??={};
          for(const [key,address] of Object.entries(shadowAddresses[profile])){
            const prior=checkpoint.ram[address];
            checkpoint.ram[address]^=key==='pulseRoute'?0x11:key==='noiseRoute'?0x88:1;
            next.restore(checkpoint);
            checkpoint.ram[address]=prior;
            observing=false;
            route=checkpoint.ram[0xff25];
            expected.length=actual.length=0;
            next();
            assert(observing);
            driver.start({pulse:{base:p,bytes:Uint8Array.of(0)},noise:{base:n,bytes:Uint8Array.of(0)}});
            driver.tick(nr51,bgm);
            assert.deepEqual(actual,expected,`${profile} changed ${key}`);
            if(bgm[key]!==baseline[key])stats.changed[key]=(stats.changed[key]??0)+1;
          }
        }
      }else{
        stats.plays++;
        stats.writes+=actual.length;
      }
    }
  }
  return stats;
}

function durations(original,profile){
  const {bytes,p,n,slot}=synthetic(original,profile,true);
  const {load}=readGbsHeader(bytes);
  const at=a=>112+a-load;
  let end=0;
  const next=prepare(bytes,1,profile==='ffl2',a=>{
    if(a===p+6)end|=1;
    if(a===n+3)end|=2;
  });
  const state=next.save(),max=profile==='ffl1'?223:238;
  for(let length=1;length<=max;length++){
    bytes[at(p)]=bytes[at(n)]=length;
    next.restore(state);
    end=0;
    request(next,slot,1);
    for(let i=1;i<=length;i++){
      assert.equal(end,0);
      next();
    }
    assert.equal(end,3);
  }
  return max;
}

// Compare complete PLAY batches. Only the CPU side gets an injected request.
// No CPU state, routing or observed writes enter the sequence model.
function independent(original,profile,count){
  const {bytes,p,n,slot}=synthetic(original,profile,true);
  const {load}=readGbsHeader(bytes);
  const at=a=>112+a-load;
  const stats={cases:0,plays:0,writes:0};
  for(const start of [16,96])for(const length of [1,2,4,8,16,32,64])for(const early of [0,1,4]){
    bytes[at(p)]=length+(early===4?3:0);
    bytes[at(n)]=length+(early===1?3:0);
    const input={pulse:{base:p,bytes:bytes.slice(at(p),at(p)+7)},
      noise:{base:n,bytes:bytes.slice(at(n),at(n)+4)}};
    for(let track=1;track<=count;track++){
      const cpu=prepare(bytes,track,profile==='ffl2');
      const seq=streamWithSfx(original,track,profile);
      for(let i=0;i<start;i++)seq();
      for(let i=16;i<start;i++)cpu();
      seq.start(input);
      stats.cases++;
      const last=length+(early?3:0)+32;
      for(let i=0;i<=last;i++){
        const {words}=seq();
        const expected=(i?cpu():request(cpu,slot,1)).filter(w=>w.register!==undefined)
          .map(w=>w.register<<8|w.value);
        if(words.length!==expected.length||words.some((w,j)=>w!==expected[j]))
          throw Error(`${profile} track ${track} request ${start} length ${length} early ${early} PLAY +${i}`);
        stats.plays++;
        stats.writes+=words.length;
      }
    }
  }
  return stats;
}

// Replace two active streams before, on and after record boundaries.
// Swap the table entries to test both request orders with identical inputs.
function replacement(original,profile,count){
  const {bytes,p,n,slot}=synthetic(original,profile,false);
  const [,pt,nt]=layouts[profile];
  const {load}=readGbsHeader(bytes);
  const at=a=>112+a-load;
  const stream=(base,length)=>({base,bytes:bytes.slice(at(base),at(base)+length)});
  const initial={pulse:stream(p,13),noise:stream(n,7)};
  const stats={cases:0,plays:0,writes:0};
  const modes=['both','pulse','noise','end'];
  if(profile==='ffl3')modes.push('skipPulse','skipNoise');
  for(const mode of modes){
    const a=p+14,b=n+14;
    bytes.set([mode==='noise'||mode==='end'?0:2,0,128,136,99,128,0],at(a));
    bytes.set([mode==='pulse'||mode==='end'?0:3,120,55,0],at(b));
    const second={pulse:mode==='skipPulse'?null:stream(a,7),
      noise:mode==='skipNoise'?null:stream(b,4)};
    for(const id of [1,2]){
      for(const [table,ch] of [[pt,'pulse'],[nt,'noise']]){
        const view=new DataView(bytes.buffer,bytes.byteOffset+at(table),4);
        view.setUint16(2*(id-1),initial[ch].base,true);
        view.setUint16(2*(2-id),second[ch]?.base??0,true);
      }
      for(const delay of [1,2,3,5,6])for(let track=1;track<=count;track++){
        const cpu=prepare(bytes,track,profile==='ffl2');
        const seq=streamWithSfx(original,track,profile);
        for(let i=0;i<16;i++)seq();
        stats.cases++;
        for(let i=0;i<=Math.max(6,delay+3)+32;i++){
          if(i===0||i===delay)seq.start(i?second:initial);
          const batch=i===0||i===delay?request(cpu,slot,i?3-id:id):cpu();
          const expected=batch.filter(w=>w.register!==undefined).map(w=>w.register<<8|w.value);
          const {words}=seq();
          if(words.length!==expected.length||words.some((w,j)=>w!==expected[j]))
            throw Error(`${profile} track ${track} ID ${id} ${mode} delay ${delay} PLAY +${i}`);
          stats.plays++;
          stats.writes+=words.length;
        }
      }
    }
  }
  return stats;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  for(const file of process.argv.slice(2)){
    const {tracks}=await gbsTracks(new File([await readFile(file)],file));
    for(const bytes of new Set([...tracks.values()].map(t=>t.bytes)))
      console.log(JSON.stringify(probe(bytes)));
  }
}
