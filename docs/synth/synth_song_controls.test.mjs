import test from 'node:test';
import assert from 'node:assert/strict';
import {setupSynthSongControls} from './synth_song_controls.js';
import {createYm2612RegisterState} from './synth_song_state.js';
import {createPsgRegisterState} from './synth_song_psg_state.js';
import {createPcmRegisterState} from './synth_song_pcm_state.js';
import {createPcmBuiltinPreset,pcmSampleBytes} from './synth_pcm.js';

class Element {
  constructor(){this.dataset={};this.attributes=new Map();this.children=[];this.listeners=new Map();this.value='';this.textContent='';this.disabled=false;this.hidden=false;this.checked=false;}
  get options(){return this.children;}
  replaceChildren(...children){this.children=children;this.value=children[0]?.value??'';}
  addEventListener(name,callback){if(!this.listeners.has(name))this.listeners.set(name,[]);this.listeners.get(name).push(callback);}
  async fire(name,event={}){for(const callback of this.listeners.get(name)??[])await callback({preventDefault(){},stopPropagation(){},...event});}
  setAttribute(name,value){this.attributes.set(name,String(value));}
  getAttribute(name){return this.attributes.get(name);}
  focus(){globalThis.document.activeElement=this;}
  blur(){this.blurred=true;if(globalThis.document.activeElement===this)globalThis.document.activeElement=null;}
}
function snapshots(frame,attenuation=6,volume=64) {
  const fm=createYm2612RegisterState();fm.write(0,0xa4,0x22);fm.write(0,0xa0,0x40);fm.write(0,0x28,0xf0);
  const psg=createPsgRegisterState();
  for(let channel=0;channel<3;channel++){psg.write(0x80|(channel<<5)|4);psg.write(12+channel);psg.write(0x90|(channel<<5)|attenuation);}
  psg.write(0xe4);psg.write(0xf0|attenuation);
  const pcm=createPcmRegisterState(),sample=pcmSampleBytes(createPcmBuiltinPreset('sine').sample);
  const bytes=new Uint8Array(sample.length+33).fill(255);bytes.set(sample);
  pcm.write(7,0x80);pcm.loadBankedMemory(bytes,0);
  for(let channel=0;channel<8;channel++) {
    pcm.write(7,0xc0|channel);pcm.write(0,volume+channel);pcm.write(1,0xef);
    pcm.write(2,channel);pcm.write(3,8);pcm.write(4,0);pcm.write(5,0);pcm.write(6,0);
  }
  pcm.write(8,0);
  return {liveState:fm.snapshot(frame),psgLiveState:psg.snapshot(frame),pcmLiveState:pcm.snapshot(frame)};
}
function fixture(copyResult=true,{empty=false,mix,local=null,target='0',showPcmDetails,showAll=()=>false,onOverview=()=>{}}={}) {
  const old=Object.getOwnPropertyDescriptor(globalThis,'document'),elements=new Map();
  const byId=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id);};
  const visibility=new Set(),timers=new Map();let timerId=0;
  const format=new Element();globalThis.document={hidden:false,getElementById:byId,querySelector:()=>format,createElement:()=>new Element(),
    addEventListener(name,fn){if(name==='visibilitychange')visibility.add(fn);},removeEventListener(name,fn){if(name==='visibilitychange')visibility.delete(fn);}};
  const channel=byId('synthSongChannelSelect');channel.children=['synth','0','1','2','3','4','5'].map(value=>Object.assign(new Element(),{value}));channel.value=target;
  byId('synthSongLiveToggle').checked=true;
  let state={playback:'stopped',name:'tune.vgm',consumedFrames:0,...snapshots(0)},emit,previewOptions;
  const views=[],targets=[],copies=[],messages=[],mixUpdates=[],mixCloses=[],transport=[];
  const project={selectedPath:empty?null:'/vgm/tune.vgm',listEntries:()=>empty?[]:[{path:'/vgm/tune.vgm',type:'file',revision:1}],
    fs:{getRevision:()=>1,get:()=>({type:'binary',data:new Uint8Array()})},onDidChange:()=>()=>{}};
  const controls=setupSynthSongControls({project,getAudio:()=>{},getVolume:()=>1,mix,showPcmDetails,showAll,onOverview,getLocalState:()=>local,
    scheduleLocal:(callback,delay)=>{const id=++timerId;timers.set(id,{callback,delay});return id;},unscheduleLocal:id=>timers.delete(id),
    onLiveView:view=>views.push(view),onTargetState:target=>targets.push(target),
    onCopyToSynth:async(preset,name,metadata)=>{copies.push({preset,name,metadata});return typeof copyResult==='function'?copyResult(preset,name,metadata):copyResult;},onStatus:message=>messages.push(message),
    createPreview:options=>{
      previewOptions=options;const {onState}=options;
      emit=patch=>{state={...state,...patch};onState(state);};
      return {getState:()=>state,load(){},clear(){},setVolume(){},stop:()=>{transport.push('stop');emit({playback:'stopped'});},pause:()=>{transport.push('pause');emit({playback:'paused'});},
        play:async()=>{transport.push('play');emit({playback:'playing'});},resume:async()=>{transport.push('resume');emit({playback:'playing'});},dispose(){}};
    },setupSeek:()=>({update(){},cancelDraft(){},dispose(){}}),setupMix:()=>({update:value=>mixUpdates.push(value),close:()=>mixCloses.push(true),dispose(){}}),
  });
  return {controls,emit,views,targets,copies,messages,mixUpdates,mixCloses,byId,channel,timers,transport,
    setLocal(value,refresh=true){local=value;if(refresh)controls.refreshLocal();},tick(){const [id,task]=timers.entries().next().value??[];if(task){timers.delete(id);task.callback();}},
    visibility(value){globalThis.document.hidden=value;for(const fn of visibility)fn();},get previewOptions(){return previewOptions;},
    cleanup(){controls.dispose();old?Object.defineProperty(globalThis,'document',old):delete globalThis.document;}};
}

test('collapsing VGM keeps the selected song and its playback state',async()=>{
  const h=fixture();
  try {
    const toggle=h.byId('synthSongToggle'),body=h.byId('synthSongControls');
    assert.equal(h.byId('synthSongName').textContent,' · tune.vgm');
    await h.byId('synthSongPlayButton').fire('click');
    await toggle.fire('click');
    h.emit({consumedFrames:512});
    assert.equal(body.hidden,true);
    assert.equal(toggle.getAttribute('aria-expanded'),'false');
    await toggle.fire('click');
    assert.equal(body.hidden,false);
    assert.equal(h.byId('synthSongPlayButton').textContent,'Pause');
    assert.deepEqual(h.transport,['play']);
  }finally{h.cleanup();}
});

test('the optional common mix reaches preview and remains available with no VGM or during a seek',()=>{
  const commonMix={marker:'shared instance'},h=fixture(true,{empty:true,mix:commonMix});
  try {
    assert.equal(h.previewOptions.mix,commonMix);
    assert.equal(h.byId('synthSongPlayer').hidden,true,'only the reference transport needs a file');
    assert.equal(h.byId('synthSongMixButton').disabled,false);
    const state={groups:[{id:'ym2612',volume:0.9},{id:'psg',volume:0.5},{id:'pcm',volume:1},{id:'pwm',volume:1}],channels:[]};
    h.emit({mix:state});assert.equal(h.mixUpdates.at(-1),state);
    const closed=h.mixCloses.length;
    h.emit({playback:'seeking',seekProgress:0.5,mix:state});
    assert.equal(h.byId('synthSongMixButton').disabled,false,'shared volumes remain available while reference playback seeks');
    assert.equal(h.mixCloses.length,closed,'seeking does not close a shared Mixer');
    h.controls.selectTarget('synth');assert.equal(h.mixUpdates.at(-1),state);
  }finally{h.cleanup();}
  const standalone=fixture();
  try{assert.equal(Object.hasOwn(standalone.previewOptions,'mix'),false,'the default preview keeps its normal options');}
  finally{standalone.cleanup();}
});

test('playing chip selection keeps reference targets and remembers each chip channel without choosing Synth',async()=>{
  const h=fixture();
  try {
    h.emit({playback:'playing',...snapshots(100)});h.controls.selectTarget('4');
    assert.equal(h.targets.at(-1).target,4);
    assert(h.controls.selectChip('psg'));assert.equal(h.targets.at(-1).target,'synth');h.controls.selectTarget('psg:0');assert.equal(h.views.at(-1).chip,'psg');
    assert.deepEqual(h.channel.options.map(item=>item.textContent),['Auto','Tone 1','Tone 2','Tone 3','Noise']);
    h.controls.selectTarget('psg:3');assert.match(h.byId('synthSongLiveStatus').textContent,/PSG Noise.*Attenuation 6/);
    assert(!h.byId('synthSongLiveStatus').textContent.includes('Gate'));
    h.controls.selectChip('ym2612');assert.equal(h.targets.at(-1).target,4);
    h.controls.selectChip('pcm');assert.equal(h.targets.at(-1).target,'pcm:0');assert.equal(h.views.at(-1).chip,'pcm');
    assert.deepEqual(h.channel.options.map(item=>item.textContent),['Auto','CH1','CH2','CH3','CH4','CH5','CH6','CH7','CH8']);
    h.controls.selectTarget('pcm:7');
    const status=h.byId('synthSongLiveStatus').textContent;
    assert.match(status,/Live PCM CH8/);
    assert.match(status,/Step 2055 · Rate [\d.]+ Hz · Volume 71 · Pan L15 \/ R14 · Start \$0000 · Loop \$0000/);
    assert(!h.byId('synthSongLiveStatus').textContent.includes('Gate'),'PCM speed is not invented as a musical note');
    h.controls.selectChip('psg');assert.equal(h.targets.at(-1).target,'psg:3');
    h.controls.selectChip('pcm');assert.equal(h.targets.at(-1).target,'pcm:7');
    h.controls.selectChip('psg');
    const count=h.targets.length;assert(h.controls.selectChip('psg'));assert.equal(h.targets.length,count,'same-chip selection cannot recurse through callbacks');
    h.controls.selectTarget('synth');h.controls.selectChip('ym2612');assert.equal(h.targets.at(-1).target,4);
    h.controls.selectChip('psg');assert.equal(h.targets.at(-1).target,'synth','Auto is retained for this chip only');
    h.controls.selectChip('pcm');assert.equal(h.targets.at(-1).target,'pcm:7');
    assert.equal(h.controls.selectTarget('psg:4'),false);assert.equal(h.controls.selectTarget('6'),false);assert.equal(h.controls.selectTarget('pcm:8'),false);assert.equal(h.controls.selectTarget('pcm:-1'),false);
  } finally {h.cleanup();}
});

test('PCM discovers the first sounding VGM channel, retains it on Stop and respects an explicit Auto',()=>{
  const h=fixture();
  try{
    h.controls.selectChip('pcm');
    const state=snapshots(200),pcm=state.pcmLiveState;
    const playing=channel=>({...pcm,channels:pcm.channels.map(v=>({...v,active:v.channel===channel}))});
    h.emit({playback:'playing',pcmLiveState:playing(-1)});assert.equal(h.targets.at(-1).target,'synth');
    h.emit({pcmLiveState:playing(5)});assert.equal(h.views.at(-1).channel,5);
    h.emit({pcmLiveState:playing(3)});assert.equal(h.views.at(-1).channel,5);
    h.emit({playback:'stopped'});assert.equal(h.targets.at(-1).target,'pcm:5');assert(h.views.at(-1).pcmDraft);
    h.emit({playback:'playing',pcmLiveState:playing(3)});assert.equal(h.views.at(-1).channel,5);
    h.controls.selectTarget('synth');h.emit({pcmLiveState:playing(5)});
    assert.equal(h.targets.at(-1).target,'synth');assert.equal(h.views.at(-1),null);
  }finally{h.cleanup();}
});

test('PCM key-off and Stop retain the last sounding sample and each paused channel edit until playback resumes', async()=>{
  const h=fixture();
  try{
    const source=snapshots(100),pcm=source.pcmLiveState;
    h.emit({playback:'playing',...source});h.controls.selectTarget('pcm:2');
    const silent={...pcm,frame:200,channels:pcm.channels.map(v=>({...v,active:false,step:0,volume:0}))};
    h.emit({playback:'paused',pcmLiveState:silent});
    const draft=h.views.at(-1).pcmDraft;
    assert.equal(draft.preset.settings.volume,66);
    draft.preset.settings.volume=31;
    h.controls.selectTarget('pcm:1');assert.equal(h.views.at(-1).pcmDraft.preset.settings.volume,65);
    h.emit({playback:'stopped',pcmLiveState:null});h.controls.selectTarget('pcm:2');
    assert.equal(h.views.at(-1).pcmDraft,draft);
    await h.byId('synthSongCopyButton').fire('click');
    assert.equal(h.copies.at(-1).preset.settings.volume,31);
    assert.equal(pcm.channels[2].volume,66);
    h.emit({playback:'playing',...source});h.controls.selectTarget('pcm:2');
    assert.equal(h.views.at(-1).pcmDraft,null);
  }finally{h.cleanup();}
});

test('Live Off freezes all three chips together; Pause and Seek refresh the exact destination without crossing chip snapshots',()=>{
  const h=fixture();
  try {
    h.emit({playback:'playing',...snapshots(100,4)});h.controls.selectTarget('psg:0');
    h.byId('synthSongLiveToggle').checked=false;
    h.emit({playback:'playing',...snapshots(200,10)});
    assert.equal(h.views.at(-1).snapshot.frame,100);assert.equal(h.views.at(-1).snapshot.channels[0].attenuation,4);
    h.controls.selectChip('ym2612');assert.equal(h.views.at(-1).snapshot.frame,100);
    h.controls.selectTarget('pcm:0');assert.equal(h.views.at(-1).snapshot.frame,100);assert.equal(h.views.at(-1).snapshot.channels[0].volume,64);
    h.emit({playback:'playing',...snapshots(225,11,96)});assert.equal(h.views.at(-1).snapshot.frame,100);assert.match(h.byId('synthSongLiveStatus').textContent,/Frozen PCM CH1/);
    h.controls.selectChip('psg');h.emit({playback:'paused',...snapshots(250,9)});
    assert.equal(h.views.at(-1).snapshot.frame,250);assert.equal(h.views.at(-1).snapshot.channels[0].attenuation,9);
    assert(h.views.at(-1).paused);assert.match(h.byId('synthSongLiveStatus').textContent,/Keyboard: this CH/);
    assert(h.views.at(-1).editable);
    h.controls.editPsg({channel:3,changes:{noiseType:'periodic',noiseRate:'tone3',period:175}});
    h.controls.selectTarget('psg:3');
    assert.equal(h.views.at(-1).snapshot.channels[3].period,175);
    assert.equal(h.views.at(-1).snapshot.channels[2].period,175);
    h.controls.selectChip('pcm');assert.equal(h.views.at(-1).snapshot.frame,250);
    h.emit({playback:'seeking',psgLiveState:null,pcmLiveState:null,liveState:null});assert.equal(h.views.at(-1),null);assert(h.channel.disabled);
    h.emit({playback:'paused',...snapshots(600,7,80)});assert.equal(h.views.at(-1).snapshot.frame,600);assert.equal(h.views.at(-1).snapshot.channels[0].volume,80);assert(!h.channel.disabled);
    h.controls.selectChip('psg');assert.equal(h.views.at(-1).snapshot.frame,600);
    h.controls.selectTarget('psg:0');assert.equal(h.views.at(-1).snapshot.channels[2].auditionPeriod,undefined);
    h.emit({playback:'stopped'});assert(h.views.at(-1).retained);assert.equal(h.targets.at(-1).target,'psg:0');
    h.controls.editPsg({channel:0,changes:{attenuation:3}});assert.equal(h.views.at(-1).snapshot.channels[0].attenuation,3);
  } finally {h.cleanup();}
});

test('PCM Copy creates a detached sample instrument and chooses Synth only after a successful save',async()=>{
  for(const success of [false,true]) {
    const h=fixture(success);
    try {
      const source=snapshots(500,8,72);
      const sampleBefore=[...source.pcmLiveState.ram];
      h.emit({playback:'playing',...source});h.controls.selectTarget('pcm:7');assert(h.byId('synthSongCopyButton').disabled);
      h.emit({playback:'paused'});assert(!h.byId('synthSongCopyButton').disabled);assert.match(h.byId('synthSongLiveStatus').textContent,/Paused.*PCM CH8.*edit and play/);
      await h.byId('synthSongCopyButton').fire('click');assert.equal(h.copies.length,1);
      const {preset,name}=h.copies[0];assert.equal(preset.kind,'tetorica-rf5c164');assert.equal(preset.settings.volume,79);
      assert.equal(preset.settings.panLeft,15);assert.equal(preset.settings.panRight,14);assert.equal(preset.settings.rootNote,60);
      assert.equal(preset.settings.loopEnabled,true);assert.equal(preset.settings.loopStart,0);assert.equal(preset.settings.loopEnd,256);
      assert.equal(preset.sample.sampleRate,12500000/384*2055/2048);assert.match(name,/-PCM-CH8$/);
      assert.deepEqual([...source.pcmLiveState.ram],sampleBefore,'Copy never changes source RAM');
      assert.equal(h.targets.at(-1).target,success?'synth':'pcm:7');assert.equal(h.views.at(-1)?.chip,success?undefined:'pcm');
    } finally {h.cleanup();}
  }
});

test('PCM missing/unsupported snapshots retain the selected target and explain why Copy is unavailable',()=>{
  const h=fixture();
  try {
    h.emit({playback:'playing',pcmLiveState:null});h.controls.selectTarget('pcm:6');
    assert.equal(h.targets.at(-1).target,'pcm:6');assert.equal(h.views.at(-1),null);
    assert.match(h.byId('synthSongLiveStatus').textContent,/No Mega CD PCM in this VGM/);assert(h.byId('synthSongCopyButton').disabled);
    const source=snapshots(350),voice=source.pcmLiveState.channels[6];
    const channels=source.pcmLiveState.channels.map(item=>item.channel===6?{...voice,step:0}:item);
    h.emit({playback:'paused',pcmLiveState:{...source.pcmLiveState,channels}});
    assert.equal(h.views.at(-1).channel,6);assert(h.byId('synthSongCopyButton').disabled);
    assert.match(h.byId('synthSongLiveStatus').textContent,/step|speed|rate/i);assert.match(h.byId('synthSongCopyButton').title,/step|speed|rate/i);
    assert.equal(h.targets.at(-1).target,'pcm:6');
  } finally {h.cleanup();}
});

test('PSG Copy creates an editable software-envelope-Off instrument and selects Synth only after success',async()=>{
  for(const success of [false,true]) {
    const h=fixture(success);
    try {
      h.emit({playback:'paused',...snapshots(500,8)});h.controls.selectTarget('psg:3');assert(!h.byId('synthSongCopyButton').disabled);
      await h.byId('synthSongCopyButton').fire('click');assert.equal(h.copies.length,1);
      const {preset,name}=h.copies[0];assert.equal(preset.kind,'tetorica-sega-psg');assert.equal(preset.settings.source,'noise');
      assert.equal(preset.settings.attenuation,8);assert.equal(preset.settings.envelope.enabled,false);assert.match(name,/-PSG-Noise$/);
      assert.equal(h.targets.at(-1).target,success?'synth':'psg:3');assert.equal(h.views.at(-1)?.chip,success?undefined:'psg');
    } finally {h.cleanup();}
  }
});

test('a missing chip never fabricates Live settings or silently changes the selected reference target',()=>{
  const h=fixture();
  try {
    h.emit({playback:'playing',...snapshots(100),psgLiveState:null});h.controls.selectTarget('psg:0');
    assert.equal(h.targets.at(-1).target,'psg:0');assert.equal(h.views.at(-1),null);
    assert.match(h.byId('synthSongLiveStatus').textContent,/No PSG in this VGM/);assert(h.byId('synthSongCopyButton').disabled);
    h.emit({playback:'loading',liveState:null,psgLiveState:null});
    h.emit({playback:'playing',...snapshots(200),liveState:null});assert.equal(h.views.at(-1).snapshot.kind,'segapsg');
    h.controls.selectChip('ym2612');assert.equal(h.targets.at(-1).target,0);
    assert.equal(h.views.at(-1),null);assert.match(h.byId('synthSongLiveStatus').textContent,/No YM2612 in this VGM/);
  } finally {h.cleanup();}
});

const localState=(source,frame,attenuation=6,volume=64)=>{
  const state=snapshots(frame,attenuation,volume);
  return {source,snapshots:{ym2612:state.liveState,psg:state.psgLiveState,pcm:state.pcmLiveState}};
};
const childTabs=h=>h.byId('synthChannelTabs').children;

test('without VGM the child tabs stay available in Auto and can select an uninitialized physical CH',async()=>{
  const h=fixture(true,{empty:true,target:'synth'});
  try {
    assert.equal(h.byId('synthSongPlayer').hidden,true);assert.equal(h.byId('synthChannelControls').hidden,false);
    assert.equal(h.byId('synthChannelSource').textContent,'Normal');
    assert.deepEqual(childTabs(h).map(button=>button.textContent),['Auto','CH1','CH2','CH3','CH4','CH5','CH6']);
    assert.equal(childTabs(h)[0].getAttribute('aria-selected'),'true');assert.equal(h.timers.size,0);
    await childTabs(h)[4].fire('click');
    assert.equal(h.targets.at(-1).source,'local');assert.equal(h.targets.at(-1).target,3);
    assert.equal(h.views.at(-1),null);assert.match(h.byId('synthSongLiveStatus').textContent,/Normal.*CH4.*enable audio/);
    assert.equal(childTabs(h)[4].getAttribute('aria-selected'),'true');assert.equal(childTabs(h)[4].blurred,true);
    assert.equal(h.timers.size,0,'waiting for initialization never starts a polling timer');
    assert.equal(h.byId('synthSongCopyButton').disabled,true);
  }finally{h.cleanup();}
});

test('Normal and Code use the same persistent per-chip tabs without changing any channel settings',async()=>{
  const initial=localState('normal',128),before=structuredClone(initial),h=fixture(true,{empty:true,target:'synth',local:initial});
  try {
    await childTabs(h)[2].fire('click');assert.equal(h.views.at(-1).source,'local');assert.equal(h.views.at(-1).channel,1);
    assert.equal(h.views.at(-1).editable,true);assert.equal(h.views.at(-1).paused,false);assert.equal(h.views.at(-1).snapshot.frame,128);
    h.controls.selectChip('psg');assert.deepEqual(childTabs(h).map(button=>button.textContent),['Auto','Tone 1','Tone 2','Tone 3','Noise']);
    await childTabs(h)[4].fire('click');assert.equal(h.targets.at(-1).target,'psg:3');assert.equal(h.views.at(-1).channel,3);
    h.controls.selectChip('pcm');assert.equal(childTabs(h).length,9);await childTabs(h)[8].fire('click');
    assert.equal(h.targets.at(-1).target,'pcm:7');assert.equal(h.views.at(-1).snapshot.channels[7].volume,71);
    h.controls.selectChip('ym2612');assert.equal(h.targets.at(-1).target,1);
    h.setLocal(localState('code',256));assert.equal(h.byId('synthChannelSource').textContent,'Code');
    assert.equal(h.views.at(-1).snapshot.frame,256);assert.equal(h.targets.at(-1).source,'local');
    assert.match(h.byId('synthSongLiveStatus').textContent,/Code.*Live CH2/);assert.deepEqual(initial,before);
    assert.equal(h.copies.length,0,'channel selection never captures or imports a sound');
  }finally{h.cleanup();}
});

test('Live Off freezes coherent local snapshots while source changes and VGM Stop retains the PCM instrument',async()=>{
  const h=fixture(true,{local:localState('normal',100,4,80)});
  try {
    assert.equal(h.views.at(-1).snapshot.frame,100);
    h.byId('synthSongLiveToggle').checked=false;await h.byId('synthSongLiveToggle').fire('change');
    h.setLocal(localState('normal',200,12,100));assert.equal(h.views.at(-1).snapshot.frame,100);
    h.controls.selectTarget('psg:0');assert.equal(h.views.at(-1).snapshot.channels[0].attenuation,4);
    h.controls.selectTarget('pcm:0');assert.equal(h.views.at(-1).snapshot.channels[0].volume,80);
    h.setLocal(localState('code',300,9,120));assert.equal(h.views.at(-1).snapshot.frame,300,'a new performance source cannot show the old source snapshot');
    h.emit({playback:'playing',...snapshots(400,5,70)});
    assert.equal(h.targets.at(-1).source,'vgm');assert.equal(h.byId('synthChannelSource').textContent,'VGM');
    assert.equal(h.views.at(-1).snapshot.frame,400);assert.equal(h.views.at(-1).source,'vgm');
    h.setLocal(localState('normal',500,6,110),false);h.emit({playback:'stopped'});
    assert.equal(h.targets.at(-1).source,'vgm');assert.equal(h.views.at(-1).snapshot.frame,400);
    assert.equal(h.byId('synthChannelSource').textContent,'VGM');assert.equal(h.targets.at(-1).target,'pcm:0');
  }finally{h.cleanup();}
});

test('local polling is bounded to 20 Hz and stops for Auto, Live Off, hidden page/row, VGM and disposal',async()=>{
  const h=fixture(true,{empty:true,target:'synth',local:localState('normal',1)});
  try {
    assert.equal(h.timers.size,0);h.controls.selectTarget('2');assert.equal(h.timers.size,1);
    assert.equal([...h.timers.values()][0].delay,50);
    h.controls.refreshLocal();h.controls.refreshLocal();assert.equal(h.timers.size,1,'repeated activity never queues parallel polls');
    h.setLocal(localState('normal',2),false);h.tick();assert.equal(h.views.at(-1).snapshot.frame,2);assert.equal(h.timers.size,1);
    h.byId('synthSongLiveToggle').checked=false;await h.byId('synthSongLiveToggle').fire('change');assert.equal(h.timers.size,0);
    h.byId('synthSongLiveToggle').checked=true;await h.byId('synthSongLiveToggle').fire('change');assert.equal(h.timers.size,1);
    h.visibility(true);assert.equal(h.timers.size,0);h.visibility(false);assert.equal(h.timers.size,1);
    h.controls.setVisible(false);assert.equal(h.timers.size,0);h.controls.setVisible(true);assert.equal(h.timers.size,1);
    h.emit({playback:'playing',...snapshots(3)});assert.equal(h.timers.size,0);
    h.emit({playback:'stopped'});assert.equal(h.timers.size,0,'retained VGM voices do not poll the local chip');
    h.setLocal(localState('code',4));assert.equal(h.timers.size,1);
    h.controls.selectTarget('synth');assert.equal(h.timers.size,0);
    h.controls.selectTarget('0');assert.equal(h.timers.size,1);h.controls.dispose();assert.equal(h.timers.size,0);
  }finally{h.cleanup();}
});

test('child-tab keyboard navigation selects physical channels and seeks lock the same controls',async()=>{
  const h=fixture(true,{empty:true,target:'synth',local:localState('normal',1)});
  try {
    await childTabs(h)[0].fire('keydown',{key:'End'});assert.equal(h.targets.at(-1).target,5);
    assert.equal(globalThis.document.activeElement,childTabs(h)[6]);assert.equal(childTabs(h)[6].tabIndex,0);
    await childTabs(h)[6].fire('keydown',{key:'ArrowRight'});assert.equal(h.targets.at(-1).target,'synth');
    assert.equal(childTabs(h)[0].tabIndex,0);
    h.emit({playback:'seeking'});assert(childTabs(h).every(button=>button.disabled));assert(h.byId('synthSongLiveToggle').disabled);
    await childTabs(h)[2].fire('click');assert.equal(h.targets.at(-1).target,'synth','seeking cannot select a new target');
    h.emit({playback:'paused',...snapshots(4)});assert(childTabs(h).every(button=>!button.disabled));
  }finally{h.cleanup();}
});

test('Auto and physical targets are remembered independently for every chip',()=>{
  const h=fixture(true,{empty:true,target:'synth',local:localState('normal',1)});
  try {
    h.controls.selectTarget('2');h.controls.selectChip('psg');assert.equal(h.targets.at(-1).target,'synth');
    h.controls.selectTarget('psg:3');h.controls.selectChip('pcm');assert.equal(h.targets.at(-1).target,'synth');
    h.controls.selectTarget('pcm:5');h.controls.selectChip('ym2612');assert.equal(h.targets.at(-1).target,2);
    h.controls.selectChip('psg');assert.equal(h.targets.at(-1).target,'psg:3');h.controls.selectTarget('synth');
    h.controls.selectChip('pcm');assert.equal(h.targets.at(-1).target,'pcm:5');
    h.controls.selectChip('ym2612');assert.equal(h.targets.at(-1).target,2);
    h.controls.selectChip('psg');assert.equal(h.targets.at(-1).target,'synth');
  }finally{h.cleanup();}
});

test('a local manual projection updates touched fields while Live Off retains every other frozen value',async()=>{
  let feedback=null;
  const projectSnapshot=(chip,frozen)=>chip!=='ym2612'||feedback===null?frozen:{...frozen,
    channels:frozen.channels.map((voice,index)=>index===1?{...voice,preset:{...voice.preset,feedback}}:voice)};
  const initial={...localState('code',10),projectSnapshot},h=fixture(true,{empty:true,target:'1',local:initial});
  try {
    const frozen=structuredClone(h.views.at(-1).snapshot);
    h.byId('synthSongLiveToggle').checked=false;await h.byId('synthSongLiveToggle').fire('change');
    feedback=6;const next=structuredClone(localState('code',20));next.snapshots.ym2612.channels[1].preset.algorithm=5;
    h.setLocal({...next,projectSnapshot});
    const projected=h.views.at(-1).snapshot;
    assert.equal(projected.frame,10);assert.equal(projected.channels[1].preset.feedback,6);
    assert.equal(projected.channels[1].preset.algorithm,frozen.channels[1].preset.algorithm);
    assert.deepEqual(projected.channels[0],frozen.channels[0]);assert.deepEqual(projected.channels[2],frozen.channels[2]);
    assert.equal(initial.snapshots.ym2612.channels[1].preset.feedback,frozen.channels[1].preset.feedback,'projection never rewrites a saved frozen snapshot');
    assert.equal(h.timers.size,0,'manual refresh does not restart disabled following');
  }finally{h.cleanup();}
});

test('Normal and Code Save CH capture fresh FM, PSG and PCM state without selecting Auto or touching transport',async()=>{
  for(const source of ['normal','code'])for(const [chip,target,number,suffix] of [
    ['ym2612','1',1,'CH2'],['psg','psg:2',2,'PSG-Tone3'],['pcm','pcm:7',7,'PCM-CH8'],
  ]) {
    const initial=localState(source,10,4,64),h=fixture(true,{empty:true,target:'synth',local:initial});
    try {
      h.controls.selectTarget(target);
      const copy=h.byId('synthSongCopyButton');
      assert.equal(copy.disabled,false);assert.equal(copy.textContent,'Save CH');
      assert.equal(copy.getAttribute('aria-label'),'Save selected channel to presets');
      const next=structuredClone(localState(source,20,11,96));next.snapshots.ym2612.channels[1].preset.algorithm=6;
      h.setLocal(next,false); // Save must not wait for the next display poll.
      assert.equal(h.views.at(-1).snapshot.frame,10);
      await copy.fire('click');
      assert.equal(h.copies.length,1);
      const saved=h.copies[0];
      assert.equal(saved.name,`${source==='code'?'Code':'Normal'}-${suffix}`);
      assert.deepEqual(saved.metadata,{source:'local',context:source,chip,channel:number,frame:20,following:true});
      if(chip==='ym2612')assert.equal(saved.preset.algorithm,6);
      if(chip==='psg'){assert.equal(saved.preset.settings.attenuation,11);assert.equal(saved.preset.settings.envelope.enabled,false);}
      if(chip==='pcm'){assert.equal(saved.preset.settings.volume,103);assert.equal(pcmSampleBytes(saved.preset.sample).length,256);}
      assert.equal(h.channel.value,target);assert.equal(h.targets.at(-1).source,'local');
      assert.equal(h.byId('synthChannelSource').textContent,source==='code'?'Code':'Normal');
      assert.equal(h.byId('synthSongPlayer').dataset.state,'stopped');assert.deepEqual(h.transport,[]);
      assert.equal(copy.disabled,false,'saving keeps the physical channel available');
      assert.deepEqual(initial,localState(source,10,4,64),'capturing never edits the source settings');
    }finally{h.cleanup();}
  }
});

test('Live Off Save CH captures the visible frozen state with manual edits instead of later automatic writes',async()=>{
  for(const [chip,target] of [['ym2612','1'],['psg','psg:1'],['pcm','pcm:1']]) {
    let edited=false;
    const projectSnapshot=(selected,frozen)=>!edited||selected!==chip?frozen:{...frozen,
      channels:frozen.channels.map((voice,index)=>index!==1?voice:chip==='ym2612'?{...voice,preset:{...voice.preset,feedback:7}}:
        chip==='psg'?{...voice,attenuation:7}:{...voice,volume:88})};
    const initial={...localState('code',10,4,64),projectSnapshot},h=fixture(true,{empty:true,target:'synth',local:initial});
    try {
      h.controls.selectTarget(target);
      h.byId('synthSongLiveToggle').checked=false;await h.byId('synthSongLiveToggle').fire('change');
      edited=true;
      const next=structuredClone(localState('code',20,12,96));next.snapshots.ym2612.channels[1].preset.algorithm=6;
      h.setLocal({...next,projectSnapshot});
      const visible=structuredClone(h.views.at(-1).snapshot);
      await h.byId('synthSongCopyButton').fire('click');
      const saved=h.copies[0];assert.equal(saved.metadata.frame,10);assert.equal(saved.metadata.following,false);
      if(chip==='ym2612'){
        assert.equal(saved.preset.algorithm,visible.channels[1].preset.algorithm);assert.notEqual(saved.preset.algorithm,6);
        assert.equal(saved.preset.feedback,7);
      }
      if(chip==='psg')assert.equal(saved.preset.settings.attenuation,7);
      if(chip==='pcm')assert.equal(saved.preset.settings.volume,88);
      assert.equal(h.views.at(-1).snapshot.frame,10);assert.equal(h.channel.value,target);assert.deepEqual(h.transport,[]);
    }finally{h.cleanup();}
  }
});

test('a local capture stays detached while Code advances and rejects duplicate saves or target changes until completion',async()=>{
  let finish;
  const pending=new Promise(resolve=>{finish=resolve;}),initial=structuredClone(localState('code',10,4,64));
  const h=fixture(()=>pending,{empty:true,target:'synth',local:initial});
  try {
    h.controls.selectTarget('pcm:7');
    const copying=h.byId('synthSongCopyButton').fire('click');
    assert.equal(h.copies.length,1);assert.equal(h.byId('synthSongCopyButton').disabled,true);
    assert.equal(h.channel.disabled,true);assert.equal(h.controls.selectTarget('0'),false);assert.equal(h.controls.selectChip('psg'),false);
    await h.byId('synthSongCopyButton').fire('click');assert.equal(h.copies.length,1);
    const captured=structuredClone(h.copies[0]);
    initial.snapshots.pcm.ram.fill(0);initial.snapshots.pcm.channels[7].volume=0;
    h.setLocal(localState('code',20,8,100));
    assert.equal(h.views.at(-1).snapshot.frame,20,'Code continues to update its physical channel during the save');
    assert.deepEqual(h.copies[0],captured,'the captured PCM and settings are owned by the pending save');
    finish(true);await copying;
    assert.equal(h.channel.value,'pcm:7');assert.equal(h.channel.disabled,false);assert.equal(h.views.at(-1).snapshot.frame,20);
    assert.equal(h.byId('synthChannelSource').textContent,'Code');assert.deepEqual(h.transport,[]);
  }finally{h.cleanup();}
});

test('an unfinished local save retains its capture when the performance source changes',async()=>{
  let finish;const pending=new Promise(resolve=>{finish=resolve;});
  const h=fixture(()=>pending,{local:localState('code',10),target:'1'});
  try {
    const copying=h.byId('synthSongCopyButton').fire('click');
    h.emit({playback:'paused',...snapshots(30)});
    assert.equal(h.byId('synthChannelSource').textContent,'VGM');
    finish(true);await copying;
    assert.equal(h.copies[0].metadata.source,'local');assert.equal(h.copies[0].metadata.context,'code');assert.equal(h.copies[0].metadata.frame,10);
    assert.equal(h.channel.value,'1');assert.equal(h.views.at(-1).snapshot.frame,30);
    assert.equal(h.byId('synthChannelSource').textContent,'VGM');assert.deepEqual(h.transport,[]);
  }finally{h.cleanup();}
});

test('local unavailable snapshots and Auto cannot create a preset even through a synthetic click',async()=>{
  const h=fixture(true,{empty:true,target:'synth',local:localState('code',10)});
  try {
    await h.byId('synthSongCopyButton').fire('click');assert.equal(h.copies.length,0);
    assert.match(h.byId('synthSongCopyButton').title,/Select a YM2612 channel/);
    for(const [target,chip,mutate,reason] of [
      ['5','ym2612',snapshot=>{snapshot.dacEnabled=true;},/DAC/],
      ['psg:1','psg',snapshot=>{snapshot.channels[1].period=0;},/constant output/],
      ['pcm:2','pcm',snapshot=>{snapshot.channels[2].step=0;},/step|speed|rate/i],
    ]) {
      const state=structuredClone(localState('code',20));mutate(state.snapshots[chip]);h.setLocal(state);h.controls.selectTarget(target);
      assert.equal(h.byId('synthSongCopyButton').disabled,true);assert.match(h.byId('synthSongCopyButton').title,reason);
      await h.byId('synthSongCopyButton').fire('click');assert.equal(h.copies.length,0);assert.equal(h.channel.value,target);
    }
    h.setLocal({source:'code',snapshots:{}});assert.equal(h.byId('synthSongCopyButton').disabled,true);
    await h.byId('synthSongCopyButton').fire('click');assert.equal(h.copies.length,0);assert.deepEqual(h.transport,[]);
  }finally{h.cleanup();}
});

test('local save rejection or failure keeps the channel, source and current settings',async()=>{
  for(const result of [false,()=>{throw Error('Storage unavailable');}]) {
    const state=localState('code',10),h=fixture(result,{empty:true,target:'1',local:state});
    try {
      const before=structuredClone(state);
      await h.byId('synthSongCopyButton').fire('click');
      assert.equal(h.copies.length,1);assert.equal(h.channel.value,'1');assert.deepEqual(state,before);
      assert.equal(h.byId('synthChannelSource').textContent,'Code');assert.equal(h.byId('synthSongCopyButton').disabled,false);
      assert.equal(h.channel.disabled,false);assert.deepEqual(h.transport,[]);
      if(typeof result==='function')assert.match(h.messages.at(-1),/Save failed: Storage unavailable/);
    }finally{h.cleanup();}
  }
});

test('an older VGM copy completion cannot choose Auto after a newer transport, source or target session',async()=>{
  for(const change of ['transport','source','target']) {
    let finish;const pending=new Promise(resolve=>{finish=resolve;});
    const h=fixture(()=>pending,{local:localState('code',40)});
    try {
      h.emit({playback:'paused',...snapshots(10)});h.controls.selectTarget('1');
      const copying=h.byId('synthSongCopyButton').fire('click');
      assert.equal(h.copies[0].metadata.source,'vgm');
      if(change==='transport'){h.emit({playback:'playing'});h.emit({playback:'paused',...snapshots(20)});}
      if(change==='source'){h.emit({playback:'stopped'});h.emit({playback:'paused',...snapshots(20)});}
      if(change==='target'){
        // Native UI disables the control while busy; an external controller
        // may still move the hidden compatibility select.
        h.channel.value='2';await h.channel.fire('change');
      }
      finish(true);await copying;
      assert.equal(h.channel.value,change==='target'?'2':'1');assert.equal(h.byId('synthSongPlayer').dataset.state,'paused');
    }finally{h.cleanup();}
  }
});

test('Show all follows Auto without changing the target and stops polling when disabled',()=>{
  const data=snapshots(42);
  const local={source:'code',snapshots:{ym2612:data.liveState,psg:data.psgLiveState,pcm:data.pcmLiveState}};
  const views=[];
  let enabled=false;
  const h=fixture(true,{local,target:'synth',showAll:()=>enabled,onOverview:(chip,snapshot)=>views.push([chip,snapshot])});
  try {
    assert.equal(views.length,0);
    enabled=true;
    h.controls.refreshLocal();
    for(const [chip,count] of [['ym2612',6],['psg',4],['pcm',8]]){
      h.controls.selectChip(chip);
      h.controls.selectTarget('synth');
      assert.equal(h.channel.value,'synth');
      assert.equal(views.at(-1)[0],chip);
      assert.equal(views.at(-1)[1].channels.length,count);
      assert.equal([...h.timers.values()][0].delay,125);
    }
    enabled=false;
    h.controls.refreshLocal();
    assert.equal(h.timers.size,0);
  }finally{h.cleanup();}
});

test('PCM status details can be switched off while retaining the target and audition hint',()=>{
  let enabled=true;
  const h=fixture(true,{showPcmDetails:()=>enabled});
  try{
    h.emit({playback:'playing',pcmManualReady:true,...snapshots(10)});
    h.controls.selectTarget('pcm:0');
    for(const show of [false,true]){
      enabled=show;h.controls.refreshLocal();
      const status=h.byId('synthSongLiveStatus').textContent;
      assert.match(status,/Live PCM CH1/);
      assert.equal(status.includes('Step 2048'),show);
      assert.doesNotMatch(status,/temporary edits|later VGM writes/);
    }
  }finally{h.cleanup();}
});
