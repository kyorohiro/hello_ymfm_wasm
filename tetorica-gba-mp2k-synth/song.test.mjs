// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {compileSong,trackNoteVoices} from './pcm-song.mjs';

const track=(channel,notes)=>({channel,notes});
const note=(tick,duration,pitch=60)=>({tick,duration,note:pitch});

test('tempo segments carry sub-frame time across a long score',()=>{
  const changes=Array.from({length:4000},(_,i)=>({tick:i*480,bpm:i%2 ? 60 : 120}));
  const song={version:1,ppq:480,tempos:changes,endTick:1920000,tracks:[
    track(0,[note(1919520,480)]),track(1,[note(0,1919520)])
  ]};
  for (const length of [96,224,704]) {
    const {events,endFrame}=compileSong(song,length);
    const toFrame=seconds=>Math.ceil(seconds*16777216/280896);
    assert.equal(endFrame,toFrame(3000));
    assert.deepEqual(events.map(e=>[e.frame,e.track,!!e.off]),[
      [0,1,false],[toFrame(2999),1,true],[toFrame(2999),0,false],[endFrame,0,true]]);
  }
});

test('round only after sorting by tick, release before retrigger at the same tick',()=>{
  const score={version:1,ppq:1000,bpm:1000,tracks:[track(0,[note(1,2),note(2,3),note(3,1)])]};
  const {events}=compileSong(score);
  assert.deepEqual(events.map(e=>[e.frame,e.noteId,!!e.off]),[
    [1,0,false],[1,1,false],[1,0,true],[1,2,false],[1,2,true],[1,1,true]]);
});

test('invalid input and premature song endings report the failing field',()=>{
  for (const [patch,reason] of [[{version:2},/version/],[{tempos:[{tick:1,bpm:0}]},/tempo 0/],
    [{tracks:[track(0,[note(0,0)])]},/track 0 note 0 duration/],
    [{tracks:[track(0,[note(0,1,'H3')])]},/track 0 note 0 pitch/],
    [{tracks:[track(0,[]),track(0,[])]},/duplicates/],
    [{endTick:2,tracks:[track(0,[note(1,2)])]},/endTick/]]) {
    assert.throws(()=>compileSong({version:1,tracks:[],...patch}),reason);
  }
  assert.equal(compileSong({version:1,tracks:[],endTick:24}).endFrame,30);
});

let Processor;
async function workletClass() {
  if (Processor) return Processor;
  globalThis.AudioWorkletProcessor=class {port={postMessage(){}}};
  globalThis.registerProcessor=(_,value)=>{Processor=value;};
  await import('./worklet.mjs');
  return Processor;
}

test('worklet completes on the same update at 44.1, 48 and 96 kHz',async()=>{
  const Processor=await workletClass();
  const {events,endFrame}=compileSong({version:1,endTick:24,tracks:[track(0,[note(0,8),note(4,12)])]});
  for (const rate of [44100,48000,96000]) {
    const processor=new Processor();
    const buffer=[new Float32Array(128),new Float32Array(128)];
    const released=[];
    let done=false;
    processor.port.postMessage=message=>{if(message.sequence===1) done=true;};
    processor.startSequence({sequence:1,owner:1,endFrame,events:events.map(e=>({...e,id:1+e.noteId,key:e.note}))});
    globalThis.sampleRate=rate;
    let update=-1;
    const advance=processor.chip.advance.bind(processor.chip);
    processor.chip.advance=()=>{
      update++;
      advance();
      if (update===events[2].frame || update===events[3].frame)
        released.push(processor.chip.slots.filter(v=>v && !v.releasing).map(v=>v.id));
    };
    for (globalThis.currentFrame=0;!done && currentFrame<rate;globalThis.currentFrame+=128)
      processor.process([],[buffer]);
    assert.equal(done,true);
    assert.equal(update,endFrame);
    assert.deepEqual(released,[[2],[]]);
  }
});

test('ties span tempo changes and preserve the original attack within a chord',()=>{
  const score=notes=>({version:1,tempos:[{tick:24,bpm:72}],tracks:[track(0,notes),track(1,[note(24,12)])]});
  const joined=[{...note(24,12,'C4'),tie:true},{...note(36,4),tie:true}];
  assert.deepEqual(compileSong(score([...joined,{...note(0,24),velocity:88},note(0,9,67)])),
    compileSong(score([{...note(0,40),velocity:88},note(0,9,67)])));
  const tie={...note(4,2),tie:true};
  for (const notes of [[tie],[note(0,3),tie],[note(0,4,61),tie],[note(0,4),note(1,3),tie],
    [note(0,4),tie,tie],[note(0,4),{...tie,velocity:80}],[{...tie,tie:'yes'}]]) {
    assert.throws(()=>compileSong(score(notes)),/track 0 note \d+ tie/);
  }
});

test('track changes separate held notes, same-tick retriggers and other tracks',()=>{
  const change=(tick,control,value)=>({tick,control,value});
  const changes=[change(4,'program',2),change(4,'pan',0),change(4,'velocity',50),
    change(4,'priority',9),change(4,'pan',127),change(4,'bank',1),change(20,'program',3)];
  const score={version:1,tracks:[{channel:0,changes,notes:[
    note(0,4),note(4,4),{...note(4,4,62),priority:21,velocity:12},{...note(8,2),tie:true}
  ]},track(1,[note(4,4)])]};
  const {events,endFrame}=compileSong(score);
  assert.deepEqual(events.filter(e=>!e.off && !e.control).map(e=>[e.track,e.bank,e.program,e.velocity,e.priority]),
    [[0,0,0,100,8],[0,1,2,50,9],[0,1,2,12,21],[1,0,0,100,8]]);
  assert.deepEqual(events.slice(1,4).map(e=>e.off || [e.control,e.value]),[true,['pan',0],['pan',127]]);
  assert.ok(endFrame>events.at(-1).frame);
  for (const [control,value] of [[['pan'],63],['volume',128],['pitchLfo',{speed:1}],['pseudoEcho',{level:256,frames:0}]]) {
    assert.throws(()=>compileSong({version:1,tracks:[{channel:0,changes:[change(0,control,value)],notes:[]}]}),/track 0 change 0/);
  }
});


test('scheduled LFO combines with the wheel and each PCM attack keeps its echo settings',async()=>{
  const Processor=await workletClass();
  const processor=new Processor();
  processor.port.onmessage({data:{type:'pitchLfo',track:0,speed:0,depth:0,wheel:20}});
  const echo={level:32,frames:6},nextEcho={level:64,frames:8};
  processor.startSequence({owner:1,sequence:1,endFrame:4,events:[
    {frame:0,track:0,control:'pseudoEcho',value:echo},
    {frame:0,track:0,id:1,key:60,priority:8,velocity:100},
    {frame:1,track:0,control:'pseudoEcho',value:nextEcho},
    {frame:1,track:0,control:'pitchLfo',value:{speed:3,depth:120}},
    {frame:1,track:0,id:2,key:64,priority:8,velocity:100}
  ]});
  processor.chip.render(new Int8Array(2*processor.chip.frameLength),new Int8Array(2*processor.chip.frameLength));
  assert.deepEqual(processor.chip.slots.filter(Boolean).map(v=>v.pseudoEcho),[echo,nextEcho]);
  assert.equal(processor.chip.pitchLfo[0].speed,3);
  assert.equal(processor.chip.pitchLfo[0].depth,127);
  assert.equal(processor.chip.pitchLfo[1].depth,0);
});

const motif={endTick:7,tracks:[track(0,[note(0,7)])]};
const arrange=order=>({version:1,ppq:24,bpm:113,patterns:{motif},order});

test('calls return, repeat exactly and jump over unused phrases without cumulative rounding',()=>{
  const compiled=compileSong(arrange([{call:'motif',repeat:99},{jump:'coda'},
    {call:'motif'},{label:'coda'},{call:'motif'},{end:true},{call:'motif'}]));
  const flat=compileSong({version:1,ppq:24,bpm:113,tracks:[track(0,Array.from({length:100},(_,i)=>note(i*7,7)))]});
  assert.deepEqual(compiled,flat);
});
test('invalid order references and zero-time cycles fail before playback',()=>{
  for (const [order,reason] of [
    [[{jump:'missing'}],/jump label/],[[{end:true},{call:'absent'}],/Unknown pattern/],
    [[{label:'x'},{label:'x'}],/duplicate/],[[{label:'x'},{jump:'x'}],/advance time/],
    [[{call:'motif',repeat:0}],/repeat/],[[{call:'motif',end:true}],/step/]
  ]) assert.throws(()=>compileSong(arrange(order)),reason);
});

test('looped worklet matches 120 written phrases and Stop preserves a separate held note',async()=>{
  const Processor=await workletClass();
  const order=[{call:'motif'},{label:'loop'},{call:'motif',repeat:3},{jump:'loop'}];
  const loop=compileSong(arrange(order));
  const flat=compileSong(arrange([{call:'motif',repeat:121}]));
  const setup=score=>{
    const processor=new Processor();
    processor.chip.noteOn(9999,1,64,8,100,false,2);
    processor.startSequence({...score,owner:1,sequence:1,events:score.events.map(e=>({...e,id:e.noteId+1,key:e.note}))});
    return processor;
  };
  const actual=setup(loop),expected=setup(flat);
  const count=flat.endFrame*actual.chip.frameLength;
  const render=(p,n)=>{
    const a=new Int8Array(n),b=new Int8Array(n);
    p.chip.render(a,b);
    return [a,b];
  };
  const out=render(actual,count);
  assert.ok(out[0].some(Boolean));
  assert.deepEqual(out,render(expected,count));
  assert.ok(actual.sequence);
  actual.port.onmessage({data:{type:'cancelSchedule',sequence:1}});
  actual.port.onmessage({data:{type:'releaseNotes',owner:1}});
  render(actual,224);
  assert.equal(actual.sequence,null);
  assert.deepEqual(actual.chip.slots.filter(v=>v && !v.releasing).map(v=>v.owner),[2]);
});

test('a silent loop remains stoppable and a sub-update cycle is rejected',async()=>{
  const song={version:1,ppq:24,patterns:{rest:{tracks:[],endTick:24}},
    order:[{label:'wait'},{call:'rest'},{jump:'wait'}]};
  const compiled=compileSong(song);
  assert.deepEqual(compiled.events,[]);
  const Processor=await workletClass(),processor=new Processor();
  processor.startSequence({...compiled,owner:1,sequence:3});
  processor.chip.render(new Int8Array(16000),new Int8Array(16000));
  assert.equal(processor.sequence.sequence,3);
  processor.port.onmessage({data:{type:'cancelSchedule',sequence:3}});
  assert.equal(processor.sequence,null);
  assert.throws(()=>compileSong({...song,ppq:65535}),/at least one sound update/);
});

test('seek reconstructs PCM through attack, release and reverb, including backward seeks',async()=>{
  const Processor=await workletClass();
  const events=[
    {frame:0,track:0,id:1,key:60,velocity:110,priority:8},
    {frame:4,track:0,control:'pan',value:12},
    {frame:10,track:0,id:1,key:60,off:true}
  ];
  const play=()=>{
    const p=new Processor();
    p.startSequence({transport:true,sequence:1,owner:1,endFrame:50,events,
      initialChanges:[{track:0,control:'pan',value:64}]});
    return p;
  };
  const render=(p,n)=>{
    const a=new Int8Array(n),b=new Int8Array(n);
    p.chip.render(a,b);
    return [a,b];
  };
  const player=play(),length=player.chip.frameLength;
  for (const position of [8,13,2,0,19]) {
    const reference=play();
    render(reference,position*length);
    player.transport({action:'seek',position});
    while (player.seek) player.advanceSeek();
    assert.equal(player.run.position,position);
    assert.equal(player.chip.trackControls[0].pan,position>4?12:64);
    assert.deepEqual(render(player,length*2),render(reference,length*2));
  }
  const output=[new Float32Array(128),new Float32Array(128)];
  player.transport({action:'pause'});
  const cursor=player.run.position,remaining=player.chip.remaining;
  player.process([],[output]);
  assert.equal(player.run.position,cursor);
  assert.equal(player.chip.remaining,remaining);
  assert.ok(output.every(channel=>channel.every(value=>value===0)));
  player.transport({action:'replay'});
  player.advanceSeek();
  assert.equal(player.paused,false);
  assert.deepEqual(render(player,length),render(play(),length));
});

test('Stop can interrupt a long seek and only releases the sequence voices',async()=>{
  const Processor=await workletClass(),p=new Processor();
  p.chip.noteOn(7,1,65,8,100,false,5);
  p.startSequence({transport:true,owner:5,sequence:1,endFrame:2000,initialChanges:[],
    events:[{frame:0,track:0,key:60,id:8,velocity:100,priority:8}]});
  const block=()=>p.chip.render(new Int8Array(224),new Int8Array(224));
  block();
  p.transport({action:'seek',position:1900});
  p.advanceSeek();
  assert.ok(p.seek);
  p.port.onmessage({data:{type:'cancelSchedule',sequence:1}});
  block();
  assert.equal(p.seek,null);
  assert.deepEqual(p.chip.slots.filter(v=>v && !v.releasing).map(v=>v.id),[7]);
});

test('PSG seek restores the selected instrument, held pitch and release envelope',async()=>{
  const Processor=await workletClass();
  const play=()=>{
    const p=new Processor();
    p.startSequence({transport:true,sequence:3,owner:1,endFrame:80,initialChanges:[],
      sounds:new Map([[2,{type:'square2',duty:1,adsr:{attack:2,decay:3,sustain:8,release:2}}]]),
      events:[{frame:0,track:1,id:9,key:65,priority:8,velocity:100,sound:2},
        {frame:5,track:1,control:'bend',value:12},{frame:15,track:1,id:9,key:65,off:true}]});
    return p;
  };
  const actual=play();
  for (const position of [12,17,3]) {
    const expected=play(),length=position*expected.chip.frameLength;
    expected.chip.render(new Int8Array(length),new Int8Array(length));
    actual.transport({action:'seek',position});
    while (actual.seek) actual.advanceSeek();
    const voice=p=>{
      const {key,duty,env,hz,register,route}=p.chip.psgVoices[1];
      return {key,duty,stage:env.stage,level:env.level,hz,register,route};
    };
    assert.deepEqual(voice(actual),voice(expected));
  }
});

test('seek across loop turns keeps a separately played voice and its track settings',async()=>{
  const Processor=await workletClass(),p=new Processor();
  const score=compileSong(arrange([{label:'loop'},{call:'motif'},{jump:'loop'}]));
  p.startSequence({...score,transport:true,owner:1,sequence:1,initialChanges:[],
    events:score.events.map(e=>({...e,id:e.noteId+1,key:e.note}))});
  p.chip.setTrackControl(1,'pan',12);
  p.chip.noteOn(1000,1,65,8,100,false,2);
  p.chip.render(new Int8Array(224),new Int8Array(224));
  const held=p.chip.slots.find(v=>v?.owner===2);
  p.transport({action:'pause'});
  p.transport({action:'seek',position:3*score.endFrame+4});
  while (p.seek) p.advanceSeek();
  assert.equal(p.paused,true);
  assert.equal(p.run.position,3*score.endFrame+4);
  assert.ok(p.chip.slots.includes(held));
  assert.equal(p.chip.trackControls[1].pan,12);
  p.port.onmessage({data:{type:'cancelSchedule',sequence:1}});
  p.chip.render(new Int8Array(224),new Int8Array(224));
  assert.ok(p.chip.slots.includes(held));
  assert.equal(held.releasing,false);
});

test('BGM and SFX share PCM slots but keep independent clocks, CH1 controls and Stop',async()=>{
  const Processor=await workletClass();
  for (const stopEffect of [true,false]) {
    const p=new Processor(),done=[];
    p.port.postMessage=m=>{if (m.results) done.push(m.sequence);};
    const tick=()=>p.chip.render(new Int8Array(224),new Int8Array(224));
    const start=(effect,id,key,pan)=>p.port.onmessage({data:{type:'schedule',effect,sequence:id,owner:id,endFrame:20,
      events:[{frame:0,track:0,control:'pan',value:pan},{frame:0,track:0,id,key,velocity:127,priority:8},
        {frame:6,track:0,control:'pitchLfo',value:{speed:3,depth:7}},{frame:16,track:0,off:true,id,key}]}});
    start(false,1,60,12);
    for (let i=0;i<4;i++) tick();
    start(true,2,67,109);
    tick();
    assert.deepEqual([p.run.position,p.effectRun.position],[5,1]);
    assert.deepEqual(p.chip.slots.filter(Boolean).map(v=>[v.key,p.chip.trackControls[v.track].pan]),[[60,12],[67,109]]);
    p.port.onmessage({data:{type:'cancelSchedule',sequence:stopEffect?2:1}});
    tick();
    assert.deepEqual(p.chip.slots.filter(v=>v && !v.releasing).map(v=>v.key),[stopEffect?60:67]);
    for (let i=0;i<21;i++) tick();
    assert.deepEqual(done,[stopEffect?1:2]);
    assert.equal(p.chip.pitchLfo[stopEffect?0:16].depth,7);
  }
});

test('seeking the BGM preserves the effect clock, voice and remaining events',async()=>{
  const Processor=await workletClass(),p=new Processor();
  const tick=()=>p.chip.render(new Int8Array(224),new Int8Array(224));
  p.startSequence({transport:true,sequence:1,owner:1,events:[],endFrame:100,initialChanges:[]});
  p.startEffect({effect:true,sequence:2,owner:2,endFrame:12,events:[
    {frame:0,track:0,id:8,key:72,priority:8,velocity:120},
    {frame:3,track:0,key:72,id:8,off:true}]});
  tick();
  const v=p.chip.slots.find(Boolean);
  p.transport({action:'seek',position:40});
  while (p.seek) p.advanceSeek();
  assert.equal(p.effectRun.position,1);
  assert.ok(p.chip.slots.includes(v));
  tick();tick();tick();
  assert.equal(v.releasing,true);
  assert.equal(p.effectRun.position,4);
  assert.equal(p.run.position,43);
});

test('transport markers follow tempo and program changes without moving musical events',()=>{
  const phrase={tempos:[{tick:3,bpm:73}],tracks:[{channel:3,notes:[note(3,8)],
    changes:[{tick:3,control:'program',value:2}]}]};
  const song={version:1,bpm:112,patterns:{phrase},order:[{label:'start'},{call:'phrase'},{jump:'start'}]};
  const plain=compileSong(song),tracked=compileSong(song,undefined,true);
  assert.equal(tracked.endFrame,plain.endFrame);
  assert.equal(tracked.loop.duration,plain.loop.duration);
  assert.deepEqual(tracked.events.filter(e=>e.bpm===undefined && !e.voice),plain.events);
  assert.deepEqual(tracked.events.filter(e=>e.bpm).map(e=>e.bpm),[112,73]);
  assert.deepEqual(tracked.events.filter(e=>e.voice).map(e=>e.voice),[[0,0],[0,2]]);
  assert.equal(tracked.events.find(e=>e.bpm===73).frame,plain.events[0].frame);
  assert.equal(tracked.loop.times.length,tracked.events.length);
});

test('invalid pattern note identifies pattern, track, note and field',()=>{
  const song={version:1,patterns:{
    verse:{tracks:[track(0,[]),track(5,[note(0,1),note(4,0)])]}
  },order:[{call:'verse'}]};
  assert.throws(()=>compileSong(song),/Pattern verse: Invalid track 1 note 1 duration/);
});

test('selected slot reports the fixed read rate, raw phase and live envelope without advancing playback',async()=>{
  const Processor=await workletClass();
  const p=new Processor(),reports=[];
  p.port.postMessage=m=>{if(m.type==='slotState') reports.push(m);};
  p.chip.noteOn(1,0,60,8,90,false,0,0,{wav:'fixed.wav',rate:8000,samples:new Int8Array(65),
    loopStart:0,loop:true,playbackRate:'fixed',adsr:{attack:16,decay:200,sustain:88,release:140}});
  p.chip.render(new Int8Array(17),new Int8Array(17));
  p.port.onmessage({data:{type:'inspectSlot',slot:0}});
  const state=reports.at(-1).state;
  assert.equal(state.hz,16777216/p.chip.mode.divider);
  assert.deepEqual([state.position,state.phase,state.stage,state.level],[17,0,'attack',16]);
  assert.deepEqual(state.adsr,[16,200,88,140]);
  assert.deepEqual([state.left,state.right],[p.chip.slots[0].channel.gains.left,p.chip.slots[0].channel.gains.right]);
  p.chip.setFrameLength(704);
  p.reportSlot();
  assert.equal(reports.at(-1).state.hz,16777216/p.chip.mode.divider);
  assert.equal(reports.at(-1).state.position,17);
  p.port.onmessage({data:{type:'inspectSlot',slot:null}});
  p.reportSlot();
  assert.equal(reports.length,2);
});

test('release across a pattern return follows the next tempo and outlasts the last pattern',()=>{
  const base={version:1,ppq:24,bpm:150};
  const long=note(6,8,72), short=note(0,2,48);
  const riff={endTick:8,tracks:[track(1,[long])]};
  const end={endTick:2,tempos:[{tick:0,bpm:75}],tracks:[track(0,[short])]};
  const song={...base,patterns:{riff,end},order:[{call:'riff'},{call:'end'}]};
  const flat={...base,tempos:[{tick:8,bpm:75}],tracks:[track(1,[long]),track(0,[{...short,tick:8}])]};
  for (const length of [96,224,704]) assert.deepEqual(compileSong(song,length),compileSong(flat,length));
});

test('native scores preserve control values and pair overlapping note records',async()=>{
  const {compileNativeScore}=await import('./pcm-native-score.mjs');
  const base={version:1,bpm:150,tracks:[{channel:0,changes:[{tick:0,control:'tune',value:-12}],notes:[note(256,1)]}]};
  const {bytes}=compileNativeScore(base);
  assert.deepEqual([...bytes.slice(0,9)],[0,0,0,0,13,0,52,0,0]);
  const frame=compileSong(base).events[1].frame;
  assert.equal(new DataView(bytes.buffer).getUint32(12,true),frame);
  for (const [end,order] of [[4,[1,2]],[8,[2,1]]]) {
    const {bytes}=compileNativeScore({...base,tracks:[track(0,[note(0,end),note(2,3)])]});
    const pairs=[];
    for(let i=0;i<bytes.length;i+=12) if(bytes[i+4]!==4) pairs.push([bytes[i+4],bytes[i+9]]);
    assert.deepEqual(pairs,[[18,1],[18,2],...order.map(tag=>[19,tag])]);
  }
  assert.throws(()=>compileNativeScore(arrange([{label:'loop'},{call:'motif'},{jump:'loop'}])),/finite/);
});

test('native bundle snapshots the used program and the physical lookahead of a shortened loop',async()=>{
  const {compileNativeBundle}=await import('./pcm-native-bundle.mjs');
  const song={version:1,tracks:[track(0,[note(0,4),note(8,4)])]};
  const samples=Int8Array.of(-9,-8,-7,-6,-5,-4);
  let calls=0;
  const resolve=()=>{calls++;return {samples,rate:16000,rootKey:51,loop:true,loopStart:1,loopEnd:3};};
  const files=compileNativeBundle(song,resolve);
  samples.fill(0);
  const info=JSON.parse(new TextDecoder().decode(files['voice-group.json']));
  assert.equal(calls,1);
  const [pcm]=info.programs;
  assert.deepEqual([pcm.rootKey,pcm.rate1024,pcm.loopStart,pcm.length],[51,16000*1024,1,3]);
  assert.deepEqual([...new Int8Array(files[pcm.file].buffer)],[-9,-8,-7,-6]);
  assert.throws(()=>compileNativeBundle(song,()=>({type:'square1'})),/program 0/);
});

test('retrigger replaces only the effect and preserves the BGM clock and PCM phase',async()=>{
  const Processor=await workletClass();
  function render(triggers) {
    const p=new Processor(),output=[];
    p.chip.reverbDepth=0;
    const start=(effect,id,key)=>p.port.onmessage({data:{type:'schedule',effect,owner:effect?2:1,
      sequence:id,endFrame:32,events:[
        {frame:0,track:0,id,key,velocity:127,priority:8},
        {frame:effect?8:28,track:0,id,key,off:true}
      ]}});
    start(false,1,48);
    for (let frame=0;frame<24;frame++) {
      if (triggers.includes(frame)) start(true,100+frame,67);
      const a=new Int8Array(224),b=new Int8Array(224);
      p.chip.render(a,b);
      assert.equal(p.run.position,frame+1);
      assert.ok(p.chip.slots.filter(v=>v?.track===16).length<=1);
      output.push([...a,...b]);
    }
    return output;
  }
  const repeated=render([4,7]),late=render([7]);
  assert.notDeepEqual(repeated.slice(4,7),late.slice(4,7));
  assert.deepEqual(repeated.slice(7),late.slice(7));
});

test('mixed banks reserve all root program numbers before packing a split child',async()=>{
  const {compileNativeBundle}=await import('./pcm-native-bundle.mjs');
  const tracks=[[1,0],[7,0],[7,1]].map(([bank,program],channel)=>({
    bank,program,channel,notes:[note(0,8)]}));
  const square=duty=>({type:'square2',duty});
  const resolve=(bank,program)=>bank===1?square(0):program===1?square(1):
    {type:'key-split',keys:{60:{playKey:60,sample:square(2)}}};
  const files=compileNativeBundle({version:1,tracks},resolve);
  const manifest=JSON.parse(new TextDecoder().decode(files['voice-group.json']));
  assert.deepEqual(manifest.sourcePrograms.map(p=>[p.bank,p.program,p.nativeProgram]),[[1,0,0],[7,0,2],[7,1,1]]);
  assert.equal(manifest.programs.find(p=>p.program===2).map[60],3);
  assert.equal(manifest.programs.find(p=>p.program===3).duty,2);
});

test('native bundle rejects the 129th bank/program pair',async()=>{
  const {compileNativeBundle}=await import('./pcm-native-bundle.mjs');
  const notes=Array.from({length:129},(_,i)=>note(i,1));
  const changes=notes.map(({tick})=>({tick,control:'program',value:tick%128}));
  changes.push({tick:128,control:'bank',value:1});
  const song={version:1,tracks:[{channel:0,notes,changes}]};
  assert.throws(()=>compileNativeBundle(song,()=>({type:'square2',duty:2})),/exceeds 128 programs/);
});

test('standalone PCM pan shares one voice with centred PCM and kit keys',async()=>{
  const {compileNativeBundle}=await import('./pcm-native-bundle.mjs');
  const sample={samples:Int8Array.of(-7,5,1),rate:12000,playbackRate:'fixed'};
  const voices=[{...sample,drumPan:0},{...sample,drumPan:127},sample,
    {type:'drum-kit',keys:{60:{sample:{...sample,drumPan:23},playKey:48}}}];
  const tracks=voices.map((_,program)=>({...track(program,[note(0,4)]),program}));
  const files=compileNativeBundle({version:1,tracks},(_,id)=>voices[id]);
  const {programs}=JSON.parse(new TextDecoder().decode(files['voice-group.json']));
  assert.equal(programs.length,4);
  const byId=id=>programs.find(p=>p.program===id);
  assert.equal(byId(2).type,'pcm');
  assert.equal(byId(2).playbackRate,'fixed');
  assert.equal(Object.keys(files).filter(path=>path.endsWith('.pcm')).length,1);
  for(const [id,pan] of [[0,0],[1,127]]) {
    const kit=byId(id);
    assert.ok(kit.map.every(child=>child===2));
    assert.deepEqual(kit.pitches,Array.from({length:128},(_,key)=>key));
    assert.ok(kit.pan.every(value=>value===(128|pan)));
  }
  assert.deepEqual([byId(3).map[60],byId(3).pitches[60],byId(3).pan[60]],[2,48,151]);
});

test('BGM editor controls precede score events and stay outside the loop and effect',async()=>{
  const {trackDefaults}=await import('./pcm-song.mjs');
  const {compileNativeBundle}=await import('./pcm-native-bundle.mjs');
  const phrase={endTick:12,tracks:[{channel:1,notes:[note(0,8)],
    changes:[{tick:0,control:'volume',value:99},{tick:7,control:'pan',value:82}]}]};
  const bgm={version:1,patterns:{phrase},order:[{label:'repeat'},{call:'phrase'},{jump:'repeat'}]};
  const effect={version:1,...phrase};
  const state=[{...trackDefaults,pan:5},{...trackDefaults,volume:82,pan:31,bend:11,bendRange:7,
    keyShift:2,tune:12,speed:12,depth:5,echoLevel:15,echoFrames:4}];
  const pack=states=>compileNativeBundle(bgm,()=>({type:'square2',duty:2}),224,effect,0,15,8,states);
  const plain=pack(),files=pack(state);
  const prefix=[[5,82],[6,31],[7,75],[8,7],[12,2],[13,76],[9,12],[10,5],[15,15,4]];
  const bytes=files['bgm/score.bin'];
  for(const [i,[kind,value,extra=0]] of prefix.entries())
    assert.deepEqual([...bytes.slice(i*12,i*12+8)],[0,0,0,0,kind,1,value,extra]);
  assert.deepEqual(bytes.slice(prefix.length*12),plain['bgm/score.bin']);
  const loop=group=>JSON.parse(new TextDecoder().decode(group['bgm/voice-group.json'])).loop;
  assert.deepEqual(loop(files),{...loop(plain),firstRow:loop(plain).firstRow+prefix.length});
  assert.deepEqual(files['effect/score.bin'],plain['effect/score.bin']);
  assert.deepEqual(pack([trackDefaults,trackDefaults]),plain);
});

test('editor voice follows the original attack through ties and same-tick program changes',()=>{
  const part=track(0,[{...note(4,4),tie:true},note(4,2,67),note(0,4)]);
  part.bank=1;
  part.changes=[{tick:4,control:'bank',value:7},{tick:4,control:'program',value:3}];
  assert.deepEqual(trackNoteVoices(part,{}).map(({bank,program})=>[bank,program]),[[1,0],[7,3],[1,0]]);
});

for (const [target,kind] of [['pan',20],['volume',21]]) test('export PCM '+target+' LFO with its note delay in one native event',async()=>{
  const {compileNativeScore}=await import('./pcm-native-score.mjs');
  const song={version:1,tracks:[{channel:0,notes:[note(0,1)],changes:[
    {tick:0,control:'pitchLfo',value:{target,speed:17,depth:31,delay:4}}
  ]}]};
  const {bytes}=compileNativeScore(song,224);
  assert.deepEqual([...bytes.slice(4,9)],[kind,0,17,31,4]);
});

test('command duet bends the held lead up two semitones and back with the bass steady',async()=>{
  const {factorySongs}=await import('./pcm-song-files.mjs');
  const song=JSON.parse(factorySongs['held-lead-bend.json']);
  const score=compileSong(song);
  const Worklet=await workletClass(),processor=new Worklet();
  processor.startSequence({...score,sequence:1,owner:1,events:score.events.map(e=>({...e,id:1+e.noteId,key:e.note}))});
  const chip=processor.chip;
  const block=new Int8Array(chip.frameLength);
  const initial=[],frequencies=[];
  const bends=score.events.filter(e=>e.control==='bend');
  assert.deepEqual(bends.map(e=>[e.track,e.value]),[[1,16],[1,32],[1,16],[1,0]]);
  const lfo=score.events.filter(e=>e.control==='pitchLfo');
  assert.deepEqual(lfo.map(e=>[e.track,e.value.speed,e.value.depth]),[[1,16,0],[1,16,8],[1,16,0]]);
  const vibratoFrequencies=[];
  let steadyA;
  for (let frame=0;frame<=bends.at(-1).frame;frame++) {
    chip.render(block,new Int8Array(block.length));
    const [bass,lead]=chip.slots;
    if (!frame) {
      initial.push(bass,lead);
      frequencies.push(bass.channel.readSample.frequency,lead.channel.readSample.frequency);
    }
    assert.equal(bass,initial[0]);
    assert.equal(lead,initial[1]);
    assert.equal(bass.channel.readSample.frequency,frequencies[0]);
    const frequency=lead.channel.readSample.frequency;
    if (frame===bends[1].frame) steadyA=frequency;
    if (frame>=lfo[1].frame && frame<lfo[2].frame) vibratoFrequencies.push(frequency);
    if (frame>=lfo[2].frame && frame<bends[2].frame) assert.equal(frequency,steadyA);
    const bend=bends.find(event=>event.frame===frame);
    if (bend) {
      assert.equal(lead.bend,bend.value);
      assert.equal(lead.bendRange,4);
      const ratio=lead.channel.readSample.frequency/frequencies[1];
      assert.ok(Math.abs(ratio-2**(bend.value/16/12))<0.001);
    }
  }
  assert.ok(Math.min(...vibratoFrequencies)<steadyA && Math.max(...vibratoFrequencies)>steadyA);
});

test('MODT switches one held PCM voice between pitch, volume and stereo pan',async()=>{
  const {factorySongs}=await import('./pcm-song-files.mjs');
  const song=JSON.parse(factorySongs['held-lfo-targets.json']);
  const Worklet=await workletClass();
  function player(source) {
    const score=compileSong({...song,commandTracks:[source]});
    const processor=new Worklet();
    processor.startSequence({...score,sequence:1,owner:1,events:score.events.map(e=>({...e,id:1+e.noteId,key:e.note}))});
    return processor.chip;
  }
  const source=song.commandTracks[0];
  const chip=player(source),plain=player(source.replace('MOD 24','MOD 0'));
  const buffer=new Int8Array(chip.frameLength),left=new Int8Array(chip.frameLength);
  const seen=new Set();
  const releaseFrame=compileSong(song).events.find(e=>e.off).frame;
  let original;
  for (let frame=0;frame<releaseFrame;frame++) {
    chip.render(buffer,left);plain.render(buffer,left);
    const voice=chip.slots[0],reference=plain.slots[0].channel;
    original??=voice;
    assert.equal(voice,original);
    const {target,depth}=chip.pitchLfo[0];
    const {readSample,gains}=voice.channel;
    const pitch=readSample.frequency!==reference.readSample.frequency;
    const volume=gains.left!==reference.gains.left || gains.right!==reference.gains.right;
    if (target!=='pitch' || !depth) assert.equal(pitch,false);
    if (target==='pitch' || !depth) assert.deepEqual(gains,reference.gains);
    if (target==='volume') assert.ok(Math.abs(gains.left-gains.right)<=1);
    if (target==='pan' && Math.abs(gains.left-gains.right)>2) seen.add(target);
    if (target==='volume' && volume || target==='pitch' && pitch) seen.add(target);
  }
  assert.deepEqual([...seen],['pitch','volume','pan']);
});
