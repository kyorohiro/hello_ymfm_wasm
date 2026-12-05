// SPDX-License-Identifier: BSD-3-Clause
import {prepareGameboySongSource} from '../docs/synth-dmg/song_preview.js';
import {createGameboySongTimeline} from '../docs/synth-dmg/song_state.js';
import {GameboyApuAudioEngine} from '../docs/js/gameboyapuaudioengine.js';
import {VgmPlayer} from '../docs/js/vgmplayer.js';
import factory from '../docs/generated/gameboy_apu_wasm.js';

let engine,player,timeline,frame=0;
self.onmessage=async({data})=>{
  try {
    if (data.method==='open') {
      const {bytes,header}=await prepareGameboySongSource(await data.file.arrayBuffer());
      engine=await GameboyApuAudioEngine.create({moduleFactory:factory,clock:header.gameBoyDmgClock,outputSampleRate:data.sampleRate});
      timeline=createGameboySongTimeline(engine,header.gameBoyDmgClock);
      player=new VgmPlayer(engine);
      player.setPrefetchFactor(1);
      player.setLoopEnabled(false);
      player.load(bytes,{logger:null});
      player.reset();
      player.play();
      self.postMessage({value:{sampleRate:engine.sampleRate()}});
    } else if (data.method==='render') {
      const left=new Float32Array(2048),right=new Float32Array(2048);
      const count=player.process(left,right,left.length);
      frame+=count;
      const registers=timeline.read(frame).registers;
      self.postMessage({value:{left:left.subarray(0,count),right:right.subarray(0,count),registers,
        ended:!player.isPlaying() && !player.queuedFrames}},[left.buffer,right.buffer]);
    }
  } catch(error) {self.postMessage({error:error.message});}
};
