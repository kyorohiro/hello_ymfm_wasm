import {processWithHesFade} from './hes/fade.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
function processor(path,frames=4,fadeFrames=0){
 let Type;const messages=[];
 vm.runInNewContext(readFileSync(new URL(path,import.meta.url),'utf8'),{
  AudioWorkletProcessor:class{constructor(){this.port={postMessage:m=>messages.push(m)};}},
  registerProcessor:(_,t)=>Type=t,Float32Array,
 });
 const p=new Type({processorOptions:{startupFrames:frames,fadeFrames}});
 const send=data=>p.port.onmessage({data});
 const enqueue=values=>send({type:'enqueue',left:Float32Array.from(values).buffer,right:Float32Array.from(values,v=>-v).buffer});
 const output=n=>{const l=new Float32Array(n),r=new Float32Array(n);p.process([],[[l,r]]);return [Array.from(l),Array.from(r)];};
 return {p,send,enqueue,output,messages};
}
for(const path of ['../../tetorica_src/runtime/vgm-output-worklet.js','../js/vgm-output-worklet.js']){
 test(`${path}: startup retains first sample and full amplitude until threshold`,()=>{
  const w=processor(path);w.enqueue([.25,.5]);assert.deepEqual(w.output(2),[[0,0],[0,0]]);
  assert.equal(w.p.consumedFrames,0);assert.equal(w.p.queuedFrames,2);
  w.enqueue([.75,1]);assert.deepEqual(w.output(2),[[.25,.5],[-.25,-.5]]);
  w.send({type:'end'});assert.deepEqual(w.output(2),[[.75,1],[-.75,-1]]);
  assert.equal(w.messages.at(-1).ended,true);
 });
 test(`${path}: short and empty tracks drain on end; pause and flush preserve startup behavior`,()=>{
  const w=processor(path);w.enqueue([.75]);w.send({type:'pause'});w.send({type:'end'});
  assert.deepEqual(w.output(2),[[0,0],[0,0]]);assert.equal(w.p.queuedFrames,1);
  w.send({type:'resume'});assert.equal(w.output(2)[0][0],.75);assert.equal(w.messages.at(-1).ended,true);
  w.send({type:'flush'});w.enqueue([.5]);assert.equal(w.output(1)[0][0],0);
  w.send({type:'end'});assert.equal(w.output(1)[0][0],.5);
  w.send({type:'flush',startupFrames:1});w.enqueue([.25]);assert.equal(w.output(1)[0][0],.25);
  w.send({type:'flush'});w.send({type:'end'});w.output(2);assert.equal(w.messages.at(-1).ended,true);
 });
}
const source=readFileSync(new URL('./vgm_analyzer.js',import.meta.url),'utf8');
const start=source.indexOf('function pumpWorkletChunks('),end=source.indexOf('\nasync function startWorkletStream',start);
for(const length of [0,13,4096,5000])test(`Analyzer pump completes ${length}-sample track without startup deadlock or lost tail`,()=>{
 const w=processor('../js/vgm-output-worklet.js',4096);let cursor=0;
 const expected=Float32Array.from({length},(_,i)=>(i%100+1)/128);
 const pending=[];
 const context=vm.createContext({Float32Array,performance:{now:()=>cursor / 100},player:{isPaused:()=>false,
  stats:()=>({playing:cursor<length,paused:false,queuedFrames:0}),
  process(l,r,n){const count=Math.min(n,length-cursor);l.set(expected.subarray(cursor,cursor+count));r.set(expected.subarray(cursor,cursor+count));cursor+=count;}},
  activeStream:{mode:'worklet',renderMs:0,maxRenderMs:0,chunkFrames:2048,workletQueuedFrames:0,endSent:false,node:{port:{postMessage:data=>w.send(data)}}},
  processWithHesFade, lastParseInfo:null,
  currentWorkletTargetFrames:()=>4096,applyAnalyzerMuteToBuffer(){},requestPlaybackUiRender(){},scheduleWorkletPump(){pending.push(true);},
 });
 vm.runInContext(source.slice(start,end),context);
 context.pumpWorkletChunks();
 assert.equal(context.activeStream.renderMs,Math.min(length,2048)/100);
 assert.equal(context.activeStream.maxRenderMs,context.activeStream.renderMs);
 if(length>2048){assert.deepEqual(w.output(128)[0],Array(128).fill(0));assert.equal(w.p.consumedFrames,0);}
 while(pending.pop())context.pumpWorkletChunks();
 const result=[];
 for(let step=0;step<100;step++){
  result.push(...w.output(128)[0]);
  const state=w.messages.at(-1);
  if(state?.ended)break;
  context.activeStream.workletQueuedFrames=w.p.queuedFrames;
  context.pumpWorkletChunks();while(pending.pop())context.pumpWorkletChunks();
 }
 assert.equal(w.messages.at(-1).ended,true);
 assert.deepEqual(result.slice(0,length),Array.from(expected));
 assert(result.slice(length).every(v=>v===0));
});

for (const path of ['../../tetorica_src/runtime/vgm-output-worklet.js','../js/vgm-output-worklet.js']) {
 test(`${path}: fades retain a tail across chunks and end at zero`, () => {
  const w=processor(path,4,4);
  w.enqueue(Array(8).fill(1));
  assert.deepEqual(w.output(4)[0],[0,.25,.5,.75]);
  // Last four frames are retained until we know whether more audio follows.
  assert.deepEqual(w.output(4)[0],[0,0,0,0]);
  assert.equal(w.p.queuedFrames,4);
  w.enqueue(Array(4).fill(1));w.send({type:'end'});
  assert.deepEqual(w.output(8)[0],[1,1,1,1,.75,.5,.25,0]);
  assert.equal(w.messages.at(-1).ended,true);
 });
 test(`${path}: manual stop fades queued audio and reports completion`, () => {
  const w=processor(path,4,4);w.enqueue(Array(5000).fill(1));w.output(4);
  w.send({type:'stop'});
  assert.deepEqual(w.output(8)[0],[.75,.5,.25,0,0,0,0,0]);
  assert.equal(w.messages.at(-1).ended,true);
 });
 test(`${path}: fade bypass and short tracks`, () => {
  const w=processor(path,4,4);w.enqueue([1,1]);w.send({type:'end'});
  assert.deepEqual(w.output(4)[0],[0,0,0,0]);
  assert.equal(w.messages.at(-1).ended,true);
  w.send({type:'flush'});w.send({type:'fade',frames:0});w.enqueue([.5,.5]);w.send({type:'end'});
  assert.deepEqual(w.output(4)[0],[.5,.5,0,0]);
 });
}

test('stopping fades the old worklet without disconnecting the replacement', () => {
 const pending=[], sent=[];let disconnected=0;
 const old={mode:'worklet',node:{port:{postMessage:m=>sent.push(m)},disconnect(){disconnected++;}}};
 const context=vm.createContext({releaseEffectsChain(){},activeStream:old,playbackFade:{checked:true},audioContext:{state:'running'},
  setTimeout:fn=>{pending.push(fn);return 1;},clearTimeout(){pending.length=0;}});
 const start=source.indexOf('function stopActiveStream('),end=source.indexOf('\nfunction updatePlaybackButtons',start);
 vm.runInContext(source.slice(start,end),context);context.stopActiveStream();
 assert.equal(context.activeStream,null);assert.equal(disconnected,0);assert.equal(sent[0].type,'stop');
 const replacement={mode:'worklet'};context.activeStream=replacement;
 old.node.port.onmessage({data:{ended:true}});
 assert.equal(disconnected,1);assert.equal(context.activeStream,replacement);assert.equal(pending.length,0);
});

for(const path of ['../../tetorica_src/runtime/vgm-output-worklet.js','../js/vgm-output-worklet.js'])test(`${path}: mute flush bridges held PWM level to silence and refilled output`,()=>{
 const w=processor(path,4);w.enqueue(Array(8).fill(.8));w.output(4);
 w.send({type:'flush',startupFrames:4,smoothFrames:4});
 const tail=w.output(5)[0];assert(Math.abs(tail[0]-.8)<1e-6);assert.equal(tail[4],0);
 for(let i=1;i<tail.length;i++)assert(Math.abs(tail[i]-tail[i-1])<.201);
 w.enqueue(Array(8).fill(-.8));const resumed=w.output(5)[0];assert.equal(resumed[0],0);assert(Math.abs(resumed[4]+.8)<1e-6);
 for(let i=1;i<resumed.length;i++)assert(Math.abs(resumed[i]-resumed[i-1])<.201);
 assert.equal(w.p.consumedFrames,5);
 // A second immediate toggle starts from the last audible value, not from zero.
 w.send({type:'flush',startupFrames:4,smoothFrames:4});w.enqueue(Array(8).fill(.8));assert(Math.abs(w.output(1)[0][0]+.8)<1e-6);
});

for(const path of ['../../tetorica_src/runtime/vgm-output-worklet.js','../js/vgm-output-worklet.js'])test(`${path}: mute refill reports current revision and keeps pause intact`,()=>{
 const w=processor(path,8192);
 w.send({type:'flush',queueRevision:3,startupFrames:8192,paused:true});
 w.enqueue(Array(2048).fill(.5));w.output(128);
 assert.equal(w.p.paused,true);assert.equal(w.p.consumedFrames,0);
 w.send({type:'resume'});w.output(128);
 assert.equal(w.messages.at(-1).queueRevision,3);
 assert.equal(w.messages.at(-1).queuedFrames,2048);
 // Reports below the refill threshold wake a stalled producer.
 w.enqueue(Array(6144).fill(.5));assert.equal(w.output(128)[0][0],.5);
 assert.equal(w.p.consumedFrames,128);
});

test('Analyzer ignores pre-mute queue/end reports and accepts current refill reports',async()=>{
 const w=processor('../js/vgm-output-worklet.js',8192);
 let scheduled=0,stopped=0,paused=false;
 const node={context:{sampleRate:44100},port:{postMessage:data=>w.send(data)}};
 const c=vm.createContext({audioContext:{audioWorklet:{},sampleRate:44100},workletModuleReady:true,workletQueueMultiplier:4,
  AudioWorkletNode:function(){return node;},playbackFade:{checked:false},activeStream:null,
  player:{clearQueuedAudio(){},isPaused:()=>paused},currentWorkletTargetFrames:()=>8192,
  scheduleWorkletPump(){scheduled++;},rewireAudioGraph(){},pumpWorkletChunks(){},
  stopActiveStream(){stopped++;},resetTimelineToStart(){},requestPlaybackUiRender(){},setStatus(){},currentStatusSuffix(){},advancePlaylist(){},
 });
 const start=source.indexOf('async function startWorkletStream('),end=source.indexOf('\nfunction startScriptProcessorStream',start);
 vm.runInContext(source.slice(start,end),c);
 const flush=source.indexOf('function flushPendingAudio(');
 vm.runInContext(source.slice(flush,source.indexOf('\nfunction toggleSourceMute',flush)),c);
 await c.startWorkletStream(44100);
 c.activeStream.workletQueuedFrames=8192;c.flushPendingAudio();
 assert.equal(c.activeStream.queueRevision,1);assert.equal(w.p.queueRevision,1);
 const count=scheduled;
 node.port.onmessage({data:{queueRevision:0,queuedFrames:8192,ended:true}});
 assert.equal(stopped,0);assert.equal(scheduled,count);assert.equal(c.activeStream.workletQueuedFrames,0);
 w.output(128);node.port.onmessage({data:w.messages.at(-1)});
 assert.equal(scheduled,count+1);
 paused=true;c.flushPendingAudio();assert.equal(w.p.paused,true);
 assert.equal(c.activeStream.queueRevision,2);
 c.timelineSeekController=null;c.timelineSelectionPending=false;
 c.player.resume=()=>{paused=false;};c.player.stats=()=>({});c.audioContext.resume=async()=>{};c.updatePlaybackButtons=()=>{};
 const resume=source.indexOf('async function resumeTimelinePlayback(');
 vm.runInContext(source.slice(resume,source.indexOf('\nvar songTimeline',resume)),c);
 await c.resumeTimelinePlayback();assert.equal(w.p.paused,false);assert.equal(paused,false);
 node.port.onmessage({data:{queueRevision:1,queuedFrames:8192}});assert.equal(c.activeStream.workletQueuedFrames,0);
});

test('PSG-only Game Gear uses no phantom FM monitor channels',()=>{
 const start=source.indexOf('function createChannelMonitorState('),end=source.indexOf('\nfunction buildMonitorChannel',start);
 const c=vm.createContext({currentChipKind:'ym2612',noteishHeader:{psgClock:3579545},buildMonitorChannel:channel=>({channel})});
 vm.runInContext(source.slice(start,end),c);
 assert.equal(c.createChannelMonitorState().length,0);
 c.noteishHeader.ym2612Clock=7670454;assert.equal(c.createChannelMonitorState().length,6);
 c.currentChipKind='ym2203';c.noteishHeader={ym2203Clock:4000000};assert.equal(c.createChannelMonitorState().length,3);
 c.currentChipKind='t6w28';c.noteishHeader={psgClock:0xc02ee000};assert.equal(c.createChannelMonitorState().length,0);
});
