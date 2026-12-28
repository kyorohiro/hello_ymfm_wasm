// SPDX-License-Identifier: BSD-3-Clause
import {crc32} from '../vgm_analyzer/stored_zip.js';

export function checkDriver(bytes) {
  if(bytes.length!==4872 || crc32(bytes)!==0x75fb2442)
    throw Error('Expected the Sonic 2 Z80Drv_0925_Final.bin revision.');
}

// Use the final rip naming convention only with the validated driver.
export function musicCommand(driver,path) {
  const match=/^([12])-([0-9a-f]{2})(?=[ ._-])/i.exec(path.split('/').pop());
  if(!match) return;
  const index=parseInt(match[2],16);
  if(index>31) return;
  const key=(match[1]==='2'?128:0)|index;
  const i=driver.subarray(0x11f5,0x11f5+31).findIndex(v=>(v&0x9f)===key);
  if(i>=0) return 0x81+i;
}

// Restrict full-tree imports to this game's retail samples.
export function sampleId(path) {
  if(/(^|\/)(Music_[^/]*|Compressed_Data|__MACOSX)\//i.test(path)) return null;
  if(/(^|\/)smps-rips[^/]*\//i.test(path) &&
     !/\/Z80\/Sonic The Hedgehog 2\/DAC\//i.test(path)) return null;
  const match=/(?:^|\/)DAC_(8[1-7])\.bin$/i.exec(path);
  return match ? parseInt(match[1],16) : null;
}

export function readDAC(driver,samples) {
  checkDriver(driver);
  const view=new DataView(driver.buffer,driver.byteOffset,driver.byteLength);
  const decoded=new Map();
  for(let id=0x81;id<=0x87;id++) {
    const data=samples.get(id);
    if(!data) throw Error('Missing DAC_'+id.toString(16)+'.bin');
    if(data.length!==view.getUint16(0x1235+(id-0x81)*4,true))
      throw Error('Wrong length for DAC_'+id.toString(16)+'.bin');
    decoded.set(id,decodeDPCM(data,driver.subarray(0x1b3,0x1c3)));
  }
  const bank=new Map();
  for(let i=0;i<17;i++) {
    const offset=0x124f+i*2;
    const id=driver[offset];
    bank.set(0x81+i,{id,delay:driver[offset+1],pcm:decoded.get(id)});
  }
  return bank;
}

export function decodeDPCM(data,deltas) {
  const pcm=new Uint8Array(data.length*2);
  let value=128,i=0;
  for(const byte of data) {
    value=(value+deltas[byte>>4])&255;
    pcm[i++]=value;
    value=(value+deltas[byte&15])&255;
    pcm[i++]=value;
  }
  return pcm;
}

export function initDAC(song,write) {
  if(!write) return null;
  const fm6=song.tracks.some(t=>t.label==='FM6');
  if(!fm6 && (!song.dac || !song.tracks.some(t=>t.label==='DAC'))) return null;
  if(fm6) {
    write(0x2b,0,0);
    return null;
  }
  write(0x28,6,0);
  if(song.profile==='sonic1') {
    for(const reg of [0x42,0x4a,0x46,0x4e]) write(reg,127,1);
  } else for(let reg=0x42;reg<=0x4e;reg+=4) write(reg,255,1);
  write(0xb6,0xc0,1);
  write(0x2a,128,0);
  write(0x2b,128,0);
  return {bank:song.dac,write,active:false};
}

// Keep the idle poll phase even on frames that bypass renderDAC.
export function advanceDACIdle(d,n,rate) {
  d.rate=rate;
  d.remaining=(d.remaining??0)-n*dacClock+(d.pauseCycles??0)*rate;
  d.pauseCycles=0;
}

function requestSonic1(d,sample) {
  // remaining is scaled by the output rate. Keep fractional cycles at frame boundaries.
  const left=(d.remaining??0)/(d.rate??1);
  const phase=t=>((t%21)+21)%21;
  if(!d.sample) d.startCycles=410+phase(5+left);
  else if(!d.active) {
    // The last byte still has a request check before returning to idle.
    const poll=left-153;
    const idle=poll+75;
    d.startCycles=poll>=0 ? poll+445 : 410+(idle>=0 ? idle : phase(idle));
  } else if(!d.startCycles) {
    if(d.index===0 && left>=410) {
      d.sample=sample;
      return;
    }
    if(d.index===0 && left>=382) return; // request cleared during dispatch
    // The request is sampled 153 cycles before a high nibble. Finish both
    // nibbles if that check already passed. The mailbox holds one request.
    const boundary=d.index===0 ? 2 : d.index%2 ? d.index+1 : d.index+(left<153 ? 2 : 0);
    d.pending={index:Math.min(boundary,d.sample.pcm.length),sample};
    return;
  }
  d.sample=sample;
  d.index=d.remaining=0;
  d.active=true;
}

export function triggerDAC(d,event) {
  // A rest queues nothing. A duration alone retriggers the saved drum.
  if(event==null || event===128) return;
  const sample=d.bank.get(event);
  if(!sample) throw Error('Unknown DAC drum $'+event.toString(16));
  d.event=event;
  // The 68k sequencer retunes the timpani slot until the next speed command.
  if(sample.cycles && sample.id===0x83 && event!==0x83) d.timpani=sample;
  if(sample.cycles) return requestSonic1(d,event===0x83 && d.timpani ? d.timpani : sample);
  d.sample=sample;
  d.index=d.remaining=0;
  d.active=true;
}

// Uninterrupted Z80 cycles between successive $2A writes, excluding IRQ work.
export const dacClock=3579545;
export function dacCycles(delay) {
  return 144+13*(delay-1);
}

// Fitted UpdateMusic bus hold, not instruction costs. The YM write count
// already includes key-ons and voice batches, hence the two corrections.
// See SOURCES.md for the 68000 reference and validation split.
export function estimateSonic1Hold({counters,tracks,frame},carry) {
  let cycles=1107+(carry?0:397)+296*counters.fmWrites+12*counters.psgWrites
    +221*counters.commands-1861*counters.voiceLoads;
  for(const t of tracks) {
    const event=t.lastFrame===frame;
    if(t.fm) {
      if(!t.stopped) cycles+=133+(t.fm.enabled?78:0);
      if(event) cycles+=t.fm.key?122:457;
    } else if(t.psg) {
      if(!t.stopped) cycles+=164+(t.psg.enabled?183:0)+(t.psg.voiceId?243:0)+(t.psg.key?67:0);
      if(event) cycles+=505;
    } else if(t.label==='DAC') {
      if(!t.stopped) cycles+=101;
      if(event) cycles+=217;
    }
  }
  // One output frame is the upper limit of this single-update model.
  return Math.min(Math.floor(dacClock/60),Math.max(0,Math.round(cycles*7/15)));
}

// Approximate IRQ work from local traces. See SOURCES.md for the fit and limits.
// The sequencer starts after loading, so no ROM decompression time is added.
export function estimateRestorePause(tracks) {
  // Copy the saved state, reload active FM voices and silence active PSGs.
  let cycles=9600;
  for(const t of tracks) {
    if(!t.stopped) cycles+=t.fm ? 7500 : t.psg ? 110 : 0;
  }
  return cycles;
}

export function estimateDACPause({dac,counters=dac,tracks,frame,fadeFrames,oneUp},carry) {
  // A lone DAC track has much less variable work than a normal music IRQ.
  if(oneUp && tracks.every(t=>t.stopped || (t.label==='DAC' && t.lastFrame!==frame))
    && !counters.fmWrites && !counters.psgWrites) return carry ? 2160 : 2450;
  // In a dense batch of voice loads the normal per-event fit double counts
  // setup work. Estimate these fade updates from the bus traffic alone.
  if(fadeFrames && counters.fmWrites>=150)
    return 355*counters.fmWrites+400*counters.psgWrites;
  let cycles=1970+(carry?0:360)+313*counters.fmWrites+42*counters.psgWrites;
  if(fadeFrames && fadeFrames<=120 && fadeFrames%3===0) cycles+=2000;
  for(const t of tracks) {
    const event=t.lastFrame===frame;
    if(t.fm) {
      if(!t.stopped) cycles+=224;
      if(event) cycles+=577;
      if(t.fm.enabled) cycles+=146;
    } else if(t.psg) {
      if(!t.stopped) cycles+=298;
      if(event) cycles+=793;
      if(t.psg.voiceId && t.psg.key) cycles+=234;
    } else if(t.label==='DAC' && event) {
      cycles+=279;
      if(!fadeFrames && t.last.op<0xe0 && t.event>128) cycles+=349+10*dac.sample.delay;
    }
  }
  return cycles;
}

// Split generation at DAC writes. WASM views are reused on every call.
export function renderDAC(d,chip,n,rate) {
  const hz=dacClock;
  // Hold the previous output during the IRQ. Consume this delay only once,
  // including when a caller renders the update in several chunks.
  if(d.pauseCycles) {
    d.remaining+=rate*d.pauseCycles;
    d.pauseCycles=0;
  }
  // Sonic 1 decodes two nibbles per loop. Crossing a byte boundary
  // costs 77 more Z80 cycles. Keep the mean for rate display only.
  d.rate=rate;
  if(d.startCycles) {
    d.remaining+=rate*d.startCycles;
    d.startCycles=0;
  }
  if(!d.out || d.out.left.length<n)
    d.out={left:new Float32Array(n),right:new Float32Array(n)};
  for(let offset=0;offset<n;) {
    if(d.active && d.remaining<=0) {
      if(d.pending?.index===d.index) {
        d.sample=d.pending.sample;
        d.pending=null;
        d.index=0;
        d.remaining+=292*rate;
        continue;
      }
      d.write(0x2a,d.sample.pcm[d.index++],0);
      const interval=d.sample.cycles==null ? dacCycles(d.sample.delay)
        : d.sample.cycles+((d.index&1) ? -38.5 : 38.5);
      d.remaining+=rate*interval;
      if(d.index===d.sample.pcm.length && !d.pending) d.active=false;
    }
    const size=d.active ? Math.min(n-offset,Math.ceil(d.remaining/hz)) : n-offset;
    const {left,right}=chip.generateStereoView(size);
    for(let i=0;i<size;i++) {
      d.out.left[offset+i]=left[i];
      d.out.right[offset+i]=right[i];
    }
    offset+=size;
    d.remaining-=size*hz;
  }
  return d.out;
}
