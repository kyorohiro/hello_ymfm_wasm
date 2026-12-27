// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {journeyProject,runProject} from './project/files.js';
import {projectZip,importProject} from './project/archive.js';
import {savedEffect} from './project/effect_player.js';
import {createSfx} from './sfx.js';
import {outputEngine} from './output.mjs';

test('Journey ZIP loops all three parts in sync without triggering noise',async()=>{
  const fs=await importProject(projectZip(journeyProject()));
  const apu=await outputEngine(44100);
  for(const [name,tempo,beats] of [['01-field',108,4],['02-battle',148,4],['03-town',80,3]]){
    const {events,trace:{frames,offsets,words}}=runProject(fs,'/sequences/'+name+'.seq',33);
    const loops=events.filter(e=>e.instruction.name==='JUMP');
    for(const ch of [1,2,3]){
      const times=loops.filter(e=>e.channel===ch).map(e=>e.call);
      for(let i=1;i<=2;i++)assert.equal(times[i-1],1+Math.ceil((8*beats*12*i*256-59)/tempo));
    }
    apu.reset();
    let noiseEnvelope=0,peak=0,energy=0,prev=0;
    for(let i=0;i<frames.length-1;i++){
      for(const w of words.subarray(offsets[i],offsets[i+1])){
        if(w>>8===17)noiseEnvelope=w&0xf8;
        if(w>>8===19&&(w&128))assert.equal(noiseEnvelope,0);
        apu.writeGameboyApu(w>>8,w&255);
      }
      for(const x of apu.processFrames(frames[i+1]-frames[i]).left){
        peak=Math.max(peak,Math.abs(x));
        energy+=(x-prev)**2;
        prev=x;
      }
    }
    assert(peak<1&&energy/frames.at(-1)>0.00001,name);
  }
});

test('Journey one-shots release their channels within half a second',()=>{
  const fs=journeyProject();
  for(const name of ['confirm','cancel','strike','recover']){
    let noise=0;
    const fx=createSfx('ffl2',(reg,v)=>{if(reg===17&&v>>4)noise++;});
    fx.start(savedEffect(fs,'ffl2','/sfx/'+name+'.sfx'));
    const ended=[];
    for(let i=0;i<30;i++)ended.push(...fx.tick(255));
    assert.deepEqual(ended.sort(),[1,4]); // FFL2 sends END on an omitted channel.
    assert.equal(noise,name==='strike'?1:0);
  }
});

test('Journey liveLoop plays the same three parts twice without reading .seq files',async()=>{
  const fs=await importProject(projectZip(journeyProject()));
  const {channelVoice}=await import('./project/code_settings.js');
  const {noteToHz}=await import('../js/soundchip_pitch.js');
  for(const name of ['01-field','02-battle','03-town']){
    const path=name==='01-field'?'/index.js':'/examples/'+name+'.js';
    const {events}=runProject(fs,'/sequences/'+name+'.seq',33);
    const expected=[],actual=[],octaves=[],voices=[];
    let tempo,bpm,loop,beats=0;
    for(const {channel,call,instruction:{data:[op,arg]}} of events){
      if(op===0xe7)tempo=arg;
      if(op>=0xd0&&op<0xd8)octaves[channel]=op&7;
      if(op<0xd0)expected.push([call,channel,(op&15)===15?null:36+octaves[channel]*12+(op&15)]);
    }
    function event(ch,midi){
      actual.push([1+Math.ceil((beats*12*256-59)/tempo),ch+1,midi]);
    }
    const gb={
      setInstrument(ch,settings){voices[ch]=channelVoice(fs,'ffl2',ch,settings);},
      noteOn(ch,key){
        const midi=Math.round(69+12*Math.log2(noteToHz(key)/440));
        assert(voices[ch].noteOn(midi).length>0);
        event(ch,midi);
      },
      noteOff(ch){voices[ch].noteOff();event(ch,null);}
    };
    // Execute only the built-in example with a deterministic beat clock.
    const AsyncFunction=(async()=>{}).constructor;
    const run=new AsyncFunction('useSoundChip','CH1','CH2','CH3','setBpm','liveLoop','beat',fs.get(path).data);
    await run(chip=>{assert.equal(chip,'square-gb');return gb;},0,1,2,
      value=>{bpm=value;},(_,fn)=>{loop=fn;},n=>{beats+=n;});
    for(let i=0;i<16;i++)await loop();
    assert(Math.abs(bpm-60*4194304/70224*tempo/(256*12))<0.001);
    assert.equal(beats,name==='03-town'?48:64);
    assert.deepEqual(actual,expected.filter(([call])=>call<1+Math.ceil((beats*12*256-59)/tempo)));
  }
});
