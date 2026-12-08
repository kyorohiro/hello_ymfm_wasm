// SPDX-License-Identifier: BSD-3-Clause
import {encodeAdpcmB} from '../js/adpcm_b_sample.js';

const SCALES = [57,57,57,57,77,102,128,153];
const BLOCK = 16, HORIZON = 32, MAX_BEAM = 16, SHORT_SAMPLE = 4096;
const STEP_BUCKET = Uint8Array.from({length:24577},(_,step) => step < 127 ? 0 : Math.floor(Math.log2(step/127)*2));
const clampPredictor = value => Math.max(-32768,Math.min(32767,value));
const nextStep = (step,code) => Math.max(127,Math.min(24576,Math.floor(step*SCALES[code&7]/64)));
const delta = (step,code) => Math.floor((2*(code&7)+1)*step/8)*(code&8?-1:1);
const codeAt = (bytes,index) => bytes[index>>1]>>(index&1?0:4)&15;

function targetsFor({channels,sampleRate},encoded) {
  const mono = new Float32Array(channels[0].length);
  for(let index=0;index<mono.length;index++) {
    let value=0;
    for(const channel of channels)value+=Math.max(-1,Math.min(1,channel[index]))/channels.length;
    mono[index]=value;
  }
  const targets=new Int32Array(encoded.paddedFrames);
  for(let index=0;index<encoded.frames;index++) {
    const position=Math.min(index*sampleRate/encoded.sampleRate,mono.length-1),first=Math.floor(position),fraction=position-first;
    const value=mono[first]*(1-fraction)+mono[Math.min(first+1,mono.length-1)]*fraction;
    targets[index]=Math.round(value*(value<0?32768:32767));
  }
  return targets;
}

// ymfm 3057ed7 discards the three pending nibbles preceding the last
// nibble at End. The predictor restarts at zero on the following cycle.
function metrics(bytes,targets) {
  let predictor=0,step=127,previous=0,first=0;
  let error=0,max=0,minValue=32767,maxValue=-32768,maxJump=0;
  for(let index=0;index<targets.length;index++) {
    const code=codeAt(bytes,index);
    predictor=clampPredictor(predictor+delta(step,code));step=nextStep(step,code);
    error+=(predictor-targets[index])**2;
    max=Math.max(max,Math.abs(predictor-targets[index]));
    minValue=Math.min(minValue,predictor);maxValue=Math.max(maxValue,predictor);
    maxJump=Math.max(maxJump,Math.abs(predictor-previous));
    if(!index)first=predictor;
    previous=predictor;
  }
  return {error,max,minValue,maxValue,maxJump,seam:Math.abs(predictor-first)};
}

// Keep long WAV work bounded: inspect the whole ordinary encoding, then search
// its first128 frames and sixteen worst16-frame regions. All other frames use
// greedy encoding from the candidate's actual state, never splice incompatible
// predictor histories. Short instrument cycles can afford full lookahead.
function searchRegions(bytes,targets) {
  if(targets.length<=SHORT_SAMPLE)return null;
  const selected=new Set(Array.from({length:8},(_,index) => index));
  const worst=[],scores=[];
  let predictor=0,step=127,score=0,lowest=0;
  for(let index=0;index<targets.length;index++) {
    const code=codeAt(bytes,index);
    predictor=clampPredictor(predictor+delta(step,code));step=nextStep(step,code);
    score+=(predictor-targets[index])**2;
    if(index%BLOCK!==BLOCK-1)continue;
    if(worst.length<16){worst.push(Math.floor(index/BLOCK));scores.push(score);}
    else if(score>scores[lowest]){worst[lowest]=Math.floor(index/BLOCK);scores[lowest]=score;}
    lowest=0;for(let at=1;at<scores.length;at++)if(scores[at]<scores[lowest])lowest=at;
    score=0;
  }
  for(const block of worst){selected.add(block);if(block)selected.add(block-1);}
  return selected;
}

function workspace() {
  return {p:new Int32Array(MAX_BEAM),s:new Int32Array(MAX_BEAM),cost:new Float64Array(MAX_BEAM),
    np:new Int32Array(MAX_BEAM),ns:new Int32Array(MAX_BEAM),nc:new Float64Array(MAX_BEAM),
    cp:new Int32Array(MAX_BEAM*16),cs:new Int32Array(MAX_BEAM*16),cc:new Float64Array(MAX_BEAM*16),
    parent:new Uint8Array(HORIZON*MAX_BEAM),code:new Uint8Array(HORIZON*MAX_BEAM),
    chosen:new Int16Array(MAX_BEAM),bucket:new Int16Array(MAX_BEAM),path:new Uint8Array(HORIZON)};
}

function search(targets,offset,predictor,step,width,diverse,w,bounds) {
  let count=1;w.p[0]=predictor;w.s[0]=step;w.cost[0]=0;
  const depth=Math.min(HORIZON,targets.length-offset);
  for(let time=0;time<depth;time++) {
    const candidates=count*16,target=targets[offset+time];
    for(let parent=0;parent<count;parent++)for(let code=0;code<16;code++) {
      const index=parent*16+code,p=clampPredictor(w.p[parent]+delta(w.s[parent],code));
      w.cp[index]=p;w.cs[index]=nextStep(w.s[parent],code);
      w.cc[index]=p<bounds.minValue||p>bounds.maxValue||Math.abs(p-w.p[parent])>bounds.maxJump?Infinity:w.cost[parent]+(p-target)**2;
    }
    let nextCount=0;
    if(diverse) {
      // Keep different adaptation speeds alive. A plain least-error beam drops
      // the larger-step paths before it can see a coming square-wave edge.
      w.bucket.fill(-1);
      for(let index=0;index<candidates;index++) {
        if(!Number.isFinite(w.cc[index]))continue;
        const bucket=STEP_BUCKET[w.cs[index]],old=w.bucket[bucket];
        if(old<0||w.cc[index]<w.cc[old])w.bucket[bucket]=index;
      }
      const indices=Array.from(w.bucket).filter(index => index>=0).sort((a,b) => w.cc[a]-w.cc[b]);
      nextCount=Math.min(width,indices.length);for(let index=0;index<nextCount;index++)w.chosen[index]=indices[index];
    } else {
      nextCount=Math.min(width,candidates);
      for(let selected=0;selected<nextCount;selected++) {
        let best=-1;
        for(let index=0;index<candidates;index++)if(best<0||w.cc[index]<w.cc[best])best=index;
        if(!Number.isFinite(w.cc[best])){nextCount=selected;break;}
        w.chosen[selected]=best;w.nc[selected]=w.cc[best];w.cc[best]=Infinity;
      }
    }
    if(!nextCount)return null;
    for(let index=0;index<nextCount;index++) {
      const chosen=w.chosen[index];
      w.np[index]=w.cp[chosen];w.ns[index]=w.cs[chosen];
      if(diverse)w.nc[index]=w.cc[chosen];
      w.parent[time*MAX_BEAM+index]=Math.floor(chosen/16);w.code[time*MAX_BEAM+index]=chosen&15;
    }
    w.p.set(w.np);w.s.set(w.ns);w.cost.set(w.nc);count=nextCount;
  }
  let index=0;
  for(let time=depth-1;time>=0;time--){w.path[time]=w.code[time*MAX_BEAM+index];index=w.parent[time*MAX_BEAM+index];}
  return w.path;
}

function candidate(targets,regions,diverse,bounds) {
  const bytes=new Uint8Array(Math.ceil(targets.length/2)),w=workspace();
  let predictor=0,step=127;
  for(let offset=0;offset<targets.length;offset+=BLOCK) {
    const path=!regions||regions.has(offset/BLOCK)?search(targets,offset,predictor,step,diverse?16:8,diverse,w,bounds):null;
    for(let at=0;at<Math.min(BLOCK,targets.length-offset);at++) {
      const index=offset+at;
      let code=path?.[at];
      if(code===undefined) {
        let error=Infinity;
        for(let option=0;option<16;option++) {
          const distance=Math.abs(clampPredictor(predictor+delta(step,option))-targets[index]);
          if(distance<error){error=distance;code=option;}
        }
      }
      bytes[index>>1]|=code<<(index&1?0:4);
      predictor=clampPredictor(predictor+delta(step,code));step=nextStep(step,code);
    }
  }
  return bytes;
}

function cycleTargets(stored,frames,phase) {
  return Int32Array.from({length:frames},(_,index)=>{
    const position=(phase+index*stored.length/frames)%stored.length;
    const left=Math.floor(position),fraction=position-left;
    return Math.round(stored[left]*(1-fraction)+stored[(left+1)%stored.length]*fraction);
  });
}

/** Bounded lookahead for PCM imports and software waves. Score only the
 * nibbles clocked by the OPNA core, preserving rate and address metadata. */
export function encodeFm2608Adpcm(pcm,outputRate,maxBytes=0x200000,{repeat=false}={}) {
  const baseline=encodeAdpcmB(pcm,outputRate,maxBytes);
  const stored=targetsFor(pcm,baseline), frames=stored.length-3;
  const fullCycle=repeat && baseline.frames===stored.length && stored.length<=SHORT_SAMPLE;
  // For a short periodic tone with a full-height edge at the wrap, put
  // the reset inside the cycle. Favor a low-amplitude point away from edges.
  let phase=0;
  if(fullCycle && stored.length<=128 && Math.abs(stored[0]-stored.at(-1))>32768) {
    phase=Math.floor(stored.length*.75);
    for(let i=Math.floor(stored.length*.25);i<stored.length*.75;i++)
      if(Math.abs(stored[i])<Math.abs(stored[phase]))phase=i;
  }
  const baselineTargets=fullCycle?cycleTargets(stored,frames,0):stored.subarray(0,frames);
  const targets=phase?cycleTargets(stored,frames,phase):baselineTargets;
  // Align the stored stream with ymfm's End prefetch before scoring it.
  const original=baseline.bytes.slice(0,Math.ceil(frames/2));
  original[original.length-1]=(baseline.bytes.at(-1)&15)<<4;
  const reference=metrics(original,baselineTargets);
  const regions=searchRegions(original,targets);
  let best=original,bestError=reference.error;
  for(const diverse of regions?[true]:[false,true]) {
    const bytes=candidate(targets,regions,diverse,reference);
    const measured=metrics(bytes,targets);
    if(measured.error>=bestError || measured.max>reference.max ||
        measured.minValue<reference.minValue || measured.maxValue>reference.maxValue ||
        measured.maxJump>reference.maxJump || (repeat && measured.seam>reference.seam))continue;
    bestError=measured.error;best=bytes;
  }
  if(best===original)return baseline;
  const bytes=baseline.bytes.slice();
  bytes.set(best.subarray(0,-1));
  bytes[bytes.length-1]=(bytes.at(-1)&240)|(best.at(-1)>>4);
  return {...baseline,bytes};
}
