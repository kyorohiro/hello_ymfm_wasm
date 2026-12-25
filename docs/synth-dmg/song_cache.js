// SPDX-License-Identifier: BSD-3-Clause
// VgmPlayer.saveState is instance-local. A seek must keep the old player
// alive for cancellation, so copy the native state to a fresh DMG instance.
// Only this module produces these bytes. No external state is accepted.
function nativeState(chip,bytes){
  const m=chip.module,size=m._gameboy_apu_save_state(chip.handle,0);
  if(!size||size>65536||(bytes&&bytes.length!==size))throw Error('Unexpected DMG state size');
  const ptr=m._malloc(size);
  if(!ptr)throw Error('Could not allocate DMG state');
  try{
    const memory=new Uint8Array(m.HEAPF32.buffer,ptr,size);
    if(bytes){
      memory.set(bytes);
      if(!m._gameboy_apu_load_state(chip.handle,ptr,size))throw Error('DMG state restore failed');
    }else{
      m._gameboy_apu_save_state(chip.handle,ptr);
      return memory.slice();
    }
  }finally{m._free(ptr);}
}

// One-pass DMG files contain only register writes and waits (no data banks).
const counters=['queuedFrames','waitAccumulator','pendingWaitSamples','processedEvents','processedWaitSamples'];
export function createSongCache(){
  const points=new Map();
  let enabled=true,restoredFrame=0;
  function clear(){points.clear();restoredFrame=0;}
  function capture(run,frame){
    const {engine,player,timeline,interaction,sampleRate}=run;
    const slot=Math.floor(frame/(5*sampleRate));
    if(!enabled||!slot||points.has(slot)||run.manual||!engine.supportsState?.()||
      !player.isPlaying()||player.queuedFrames>2048||timeline.pendingEvents>2048)return;
    try{
      const point={frame,sampleRate,chip:nativeState(engine.gameboy),parser:player.parser.savePlaybackState(),
        counters:Object.fromEntries(counters.map(k=>[k,player[k]])),queue:structuredClone(player.chunkQueue),
        timeline:timeline.save(),interaction:interaction.read()};
      if(points.size>=32)points.delete(points.keys().next().value);
      points.set(slot,point);
    }catch{run.manual=true;} // An unavailable checkpoint must not interrupt playback.
  }
  function restore({engine,player,timeline,interaction,sampleRate},target){
    restoredFrame=0;
    const point=[...points.values()].filter(p=>p.sampleRate===sampleRate&&p.frame<=target).sort((a,b)=>b.frame-a.frame)[0];
    if(!point)return 0;
    try{
      nativeState(engine.gameboy,point.chip);
      player.parser.loadPlaybackState(point.parser);
      Object.assign(player,point.counters,{chunkQueue:structuredClone(point.queue)});
      timeline.restore(point.timeline);
      interaction.restore(point.interaction);
      restoredFrame=point.frame;
    }catch{clear();player.reset();player.play();}
    return restoredFrame;
  }
  return {capture,restore,clear,setEnabled(value){enabled=value;if(!enabled)clear();},
    read:()=>({enabled,count:points.size,restoredFrame})};
}
