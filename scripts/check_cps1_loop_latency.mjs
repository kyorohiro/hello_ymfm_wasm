// SPDX-License-Identifier: BSD-3-Clause
// Measure render-frame intervals, including the port round trip in host mode.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';

import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {sf2ceLoopTiming} from '../docs/synth-cps1/timed-audio.js';
import {measureOnsets,onsetMeter} from './cps1_render_onsets.mjs';
const gates=process.argv.includes('--gates');

// Inspect actual chip render positions without changing the shipped processor.
const measuredProcessor=`
class Measured extends OkiProcessor {
  setLoops(loops){
    super.setLoops(loops);
    const tick=loops[0]?.music?.tick;
    if(tick!=null)this.port.postMessage({received:tick,at:this.chip.frames??0});
  }
  scheduleScan(){
    const frame=this.chip.frames??0;
    const current=this.loops[0],pending=this.pendingTicks[0]?.[0];
    const late=this.pollLate,last=this.lastLoopTick;
    super.scheduleScan();
    const group=!this.loopPhase && pending ? pending : current;
    this.port.postMessage({poll:{frame,group,late,last,phase:this.loopPhase,used:this.lastLoopTick}});
    for(const e of this.scan)e.origin??=frame;
  }
  sendLoopPair(event){
    this.port.postMessage({pair:{frame:this.chip.frames??0,origin:event.origin,retry:event.retry}});
    super.sendLoopPair(event);
  }
}
registerProcessor('cps1-oki',Measured);`;

async function measureGates(page){
  const probe=fileURLToPath(new URL('./cps1_fade_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--loop-changing-gates'],{maxBuffer:8*1024*1024}));
  const results=[];
  for(const workerMode of [false,true])for(const mask of [0x55,0xaa])for(const stall of [0,35]){
    const {patch}=trials.find(t=>t.fmMask===mask && t.voice===4);
    const slice=(start,n)=>Array.from({length:n},(_,i)=>patch[start+i]);
    const params={workerMode,stall,score:slice(0x23b6,Math.max(...Object.keys(patch).map(Number))-0x23b6+1),bank:slice(0x1222,40)};
    const {polls,pairs,sent,received,rate}=await page.evaluate(async ({score,bank,stall,workerMode})=>{
      const {createSequenceApi}=await import('/synth-cps1/sequencer/code-api.js');
      const ctx=new AudioContext({sampleRate:48000});
      await ctx.audioWorklet.addModule('/measure.js');
      await ctx.audioWorklet.addModule('/synth-cps1/oki-worklet.js');
      await ctx.resume();
      const node=new AudioWorkletNode(ctx,'cps1-oki',{numberOfInputs:0,outputChannelCount:[2]});
      const mute=ctx.createGain();
      mute.gain.value=0;
      node.connect(mute).connect(ctx.destination);
      const polls=[],pairs=[],sent=[],received=[];
      const {sequenceClock,postSequence}=await import('/synth-cps1/timed-audio.js');
      const clock=sequenceClock(ctx);
      const host={
        prepare:rom=>node.port.postMessage({rom,epoch:1}),
        write:(_,commands,ticket,loops,retries,ms)=>{
          const at=clock.frame(ms);
          if(!commands.length && !loops)return;
          const tick=loops?.[0]?.music?.tick;
          if(tick!=null)sent.push(tick);
          postSequence(node.port,{commands,ticket,loops,retries},at);
        },
        stop:()=>node.port.postMessage({epoch:2,commands:[120]}),
        error:e=>{throw e;}
      };
      const api=createSequenceApi(host);
      const worker=workerMode && new Worker('/synth-cps1/code-worker.js',{type:'module'});
      node.port.onmessage=({data})=>{
        if(data.received!=null)received.push([data.received,data.at]);
        if(data.poll)polls.push(data.poll);
        if(data.pair)pairs.push(data.pair);
        if(data.voices && data.ticket){
          const busy=data.voices[3].playing?8:0;
          if(worker)worker.postMessage({okiReport:{ticket:data.ticket,busy,local:data.local}});
          else api.reportOki(data.ticket,busy,data.local);
        }
      };
      async function play(sequence,score,bank){
        const rom=new Uint8Array(0x40000);
        rom.set([0,16,0,0,16,62],8);
        rom.fill(0x19,4096,4096+63);
        const song=sequence.create(Uint8Array.from(score),{version:'4.25',base:0x23b6,
          fmInstrumentTable:Uint8Array.from(bank),okiMode:'driver',sampleBank:rom});
        await song.play();
        song.effect(4,1,{loop:true});
        return song;
      }
      // Let the output device start before the first song deadline.
      const deadline=performance.now()+3000;
      while(ctx.currentTime<0.05){
        if(performance.now()>deadline)throw Error('AudioContext did not start');
        await new Promise(resolve=>setTimeout(resolve,10));
      }
      let song;
      if(worker){
        await new Promise((resolve,reject)=>{
          worker.onerror=e=>reject(Error(e.message));
          worker.onmessage=({data})=>{
            if(data.error)return reject(Error(data.error));
            if(data.status==='Sequence active')resolve();
            const a=data.sequenceAction;
            if(a?.action==='prepare'){
              host.prepare(a.bank);
              worker.postMessage({sequenceReply:a.request});
            }
            if(a?.action==='write')host.write(a.writes,a.commands,a.ticket,a.loops,a.retries,a.at);
          };
          worker.postMessage({path:'/index.js',source:
            'await ('+play.toString()+')(cps1.sequence,'+JSON.stringify(score)+','+JSON.stringify(bank)+');'});
        });
      }else song=await play(api.sequence,score,bank);
      const block=stall && setInterval(()=>{const end=performance.now()+stall;while(performance.now()<end){}},120);
      await new Promise(resolve=>setTimeout(resolve,1450));
      clearInterval(block);
      if(worker)worker.terminate();else song.stop();
      await ctx.close();
      return {polls,pairs,sent,received,rate:ctx.sampleRate};
    },params);
    assert.ok(polls.length>200 && pairs.length>60,'Insufficient polls/pairs: '+polls.length+'/'+pairs.length);
    const scans=new Map(polls.map(p=>[p.frame,p]));
    const used=polls.filter(p=>!p.phase && p.used!==p.last).map(p=>p.used);
    // Limit comparison to the complete independent-rhythm window.
    const window=t=>t>=21 && t<75;
    const updates=sent.filter(window);
    assert.deepEqual(updates,Array.from({length:54},(_,i)=>21+i));
    const arrival=new Map(received);
    assert.deepEqual(received.map(([t])=>t).filter(window),updates,'Lost or reordered port messages');
    assert.deepEqual(used.filter(window),updates,'Skipped or reordered live timing updates');
    const waits=polls.filter(p=>!p.phase && p.used!==p.last && window(p.used))
      .map(p=>(p.frame-arrival.get(p.used))*1000/rate);
    let maxError=0;
    for(const {frame,origin,retry} of pairs){
      const {group,phase,late,last}=scans.get(origin);
      const timing=sf2ceLoopTiming(group,0,phase,8,group.music.tick!=null && group.music.tick!==last,late);
      const ideal=(timing.clocks+(retry?timing.retry:0))*rate/3579545;
      maxError=Math.max(maxError,Math.abs(frame-origin-ideal));
    }
    assert.ok(maxError<=0.5,'Loop command outside nearest render frame');
    results.push({path:workerMode?'worker':'page',mask:mask.toString(16),stall,received:updates.length,
      used:used.filter(window).length,maxWaitMs:Math.max(...waits).toFixed(2),pairs:pairs.length,maxFrameError:maxError.toFixed(4)});
  }
  console.table(results);
}

const root=new URL('../docs/',import.meta.url);
const server=createServer(async(req,res)=>{
  try {
    if(req.url==='/') {res.setHeader('Content-Type','text/html');return res.end('<button>Start</button>');}
    const file=new URL('.'+req.url,root);
    if(req.url==='/generated/ym2151_wasm.wasm'){
      res.setHeader('Content-Type','application/wasm');
      return res.end(await readFile(file));
    }
    if(!file.href.startsWith(root.href)||!file.pathname.endsWith('.js'))throw Error();
    res.setHeader('Content-Type','text/javascript');
    if(req.url==='/onsets.js')return res.end(onsetMeter);
    if(req.url==='/measure.js')return res.end(`
      import {Oki6295AudioEngine} from '/js/okim6295audioengine.js';
      const chip=Oki6295AudioEngine.prototype;
      const render=chip.processFrames, start=chip.startVoice;
      chip.processFrames=function(n){
        const out=render.call(this,n);
        this.frames=(this.frames??0)+n;
        return out;
      };
      chip.startVoice=function(...args){
        this.measurePort.postMessage({frame:this.frames??0,phrase:this.voices[args[0]].sample});
        start.apply(this,args);
      };
    `);
    const js=await readFile(file,'utf8');
    if(req.url==='/synth-cps1/fm-worklet.js' && process.argv.includes('--onsets'))
      return res.end(js.replace('super.apply(data,...args);',`
        super.apply(data,...args);
        if(data.method==='writeRegister' && data.args[0]===8)
          this.port.postMessage({key:data.args[1],frame:currentFrame});`));
    res.end(req.url==='/synth-cps1/oki-worklet.js'?
      js.replace('this.gates=new Map();','this.chip.measurePort=this.port; this.gates=new Map();')
        .replace("registerProcessor('cps1-oki',OkiProcessor);",match=>gates?measuredProcessor:match):js);
  }catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await chromium.launch();
  const page=await browser.newPage();
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.click('button');
  if(process.argv.includes('--onsets'))await measureOnsets(page);
  else if(gates)await measureGates(page);
  else for(const version of ['2.00','4.25'])for(const length of [11,200]){
    const results=await page.evaluate(async ({version,length})=>{
      const {createSequenceApi}=await import('/synth-cps1/sequencer/code-api.js');
      const context=new AudioContext({sampleRate:48000});
      await context.audioWorklet.addModule('/measure.js');
      await context.audioWorklet.addModule('/synth-cps1/oki-worklet.js');
      await context.resume();
      const mute=context.createGain();
      mute.gain.value=0;
      mute.connect(context.destination);
      const rom=new Uint8Array(0x40000);
      rom.set([0,16,0,0,16,length-1],8);
      rom.copyWithin(16,8,14);
      rom.fill(0x19,4096,4096+length);
      const results=[];
      for(const local of [false,true]){
        const node=new AudioWorkletNode(context,'cps1-oki',{numberOfInputs:0,outputChannelCount:[2]});
        node.connect(mute);
        const frames=[],handoffs=[];
        let interrupt;
        const api=createSequenceApi({
          prepare:bank=>node.port.postMessage({rom:bank,epoch:1}),
          write:(_,commands,ticket,loops,retries)=>node.port.postMessage({commands,ticket,retries,loops:local?loops:undefined}),
          stop:()=>node.port.postMessage({epoch:2,commands:[120]})
        });
        node.port.onmessage=({data})=>{
          if(data.frame!==undefined)frames.push(data.frame);
          if(data.phrase===2)interrupt=data.frame;
          if(data.phrase===1 && interrupt!==undefined){
            handoffs.push(data.frame-interrupt);
            interrupt=undefined;
          }
          if(data.voices)api.reportOki(data.ticket,+data.voices[0].playing,data.local);
        };
        const song=api.sequence.create({OKI1:[['REST',2],['END']]},
          {version,okiMode:'driver',sampleBank:rom});
        await song.step();
        song.effect(1,1,{loop:true});
        const block=setInterval(()=>{const end=performance.now()+35;while(performance.now()<end){}},120);
        await new Promise(r=>setTimeout(r,1600));
        clearInterval(block);
        const gaps=frames.slice(1).map((f,i)=>f-frames[i]).sort((a,b)=>a-b);
        const starts=frames.length;
        for(let i=0;i<8;i++){
          song.effect(1,2,{priority:7});
          const end=performance.now()+90;
          while(performance.now()<end){}
          await new Promise(r=>setTimeout(r,40));
          if(song.getState().oki.slots[0].priority!==1)throw Error('Loop priority not restored');
        }
        song.stop();
        node.disconnect();
        results.push({version,local,length,starts,median:gaps[Math.floor(gaps.length/2)],max:gaps.at(-1),
          resumed:handoffs.length,minResume:Math.min(...handoffs),maxResume:Math.max(...handoffs)});
      }
      await context.close();
      return results;
    },{version,length});
    console.table(results);
    assert.ok(results.every(r=>r.starts>10 && r.resumed===8));
    const retry=version==='4.25';
    const period=48000*(retry?224*64:11*1024)/3579545;
    // V1 has no earlier voices. Phase zero spends another 158 clocks
    // before triggering, even with no FM tracks. Two-scan loops can
    // alternate between the two rounded offsets.
    const offset=Math.round(48000*(retry?934:200)/3579545);
    const maxOffset=retry ? Math.round(48000*(934+158)/3579545) : offset;
    const duration=length*2*132*48000/1e6;
    assert.ok(results[1].minResume>=duration-7 && results[1].maxResume<=Math.max(duration+period+maxOffset+7,retry?Math.ceil(2*period)+maxOffset:0),
      'Local handoff outside expected scan window');
    const ticks=Math.max(retry?2:1,Math.ceil((duration+offset)/period));
    assert.ok(Math.abs(results[1].median-ticks*period)<1+maxOffset-offset,'Unexpected loop cadence');
    assert.ok(results[1].max<=Math.ceil(ticks*period)+maxOffset,'Local loop missed its scan');
  }
}finally{await browser?.close();server.close();}
