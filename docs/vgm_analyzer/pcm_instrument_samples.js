// SPDX-License-Identifier: BSD-3-Clause
import {encodeMonoSampleWav} from './vgm_wav.js';
import {SongSampleMemory} from '../synth-cps1/song-samples.js';
import {drawWave} from '../synth-cps1/sample-view.js';

export function sampleCollection(addressMask){
  const items=[], current=new Map(), versions=new Map(), memory=new SongSampleMemory();
  let mask=0, stored=0;
  function observe(offset,length,size){
    memory.observe(offset,length,size);
    mask=addressMask ?? (size ? 2**Math.ceil(Math.log2(size))-1 : 0);
    current.clear();
  }
  function record(hit,sampleAt){
    const {address,length,codec}=hit, key=[address,length,codec].join('/');
    if(current.has(key))return current.get(key);
    // Resolve ROM mirroring exactly as sampleAt does, but distinguish holes in
    // a partial data block from an explicitly supplied 0xff sample.
    let pcm=null, covered=0;
    while(memory.size && covered<length){
      const offset=(address+covered)&mask;
      const range=memory.ranges.find(([a,b])=>a<=offset && offset<b);
      if(!range)break;
      covered+=Math.min(range[1]-offset,length-covered);
    }
    if(covered===length){
      pcm=Int16Array.from({length},(_,i)=>sampleAt(address+i,codec));
    }
    // A later ROM update may replace this range, or only touch another bank.
    const previous=versions.get(key)??[];
    let item=previous.find(old=>pcm ? old.pcm && pcm.every((v,i)=>v===old.pcm[i]) : !old.pcm);
    if(!item){
      stored+=pcm?.byteLength??0;
      if(stored>64*1024*1024 || items.length>=16384)throw Error('PCM instrument scan exceeded the sample storage limit.');
      item={...hit,pcm};
      items.push(item);previous.push(item);versions.set(key,previous);
    }
    current.set(key,item);
    return item;
  }
  return {items,observe,record};
}

export function instrumentWav(item){
  return item.pcm && encodeMonoSampleWav(item.pcm.length,item.rate,i=>item.pcm[i]/32768);
}

export function drawInstrumentWave(canvas,item){
  canvas.hidden=!item?.pcm;
  if(!item?.pcm)return;
  const width=Math.min(canvas.width,item.pcm.length);
  const min=new Float32Array(width).fill(1),max=new Float32Array(width).fill(-1);
  item.pcm.forEach((sample,i)=>{
    const bin=Math.floor(i*width/item.pcm.length),v=sample/32768;
    min[bin]=Math.min(min[bin],v);max[bin]=Math.max(max[bin],v);
  });
  drawWave(canvas,min,max);
}
