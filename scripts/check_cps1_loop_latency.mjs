// SPDX-License-Identifier: BSD-3-Clause
// Measure render-frame intervals, including the port round trip in host mode.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const root=new URL('../docs/',import.meta.url);
const server=createServer(async(req,res)=>{
  try {
    if(req.url==='/') {res.setHeader('Content-Type','text/html');return res.end('<button>Start</button>');}
    const file=new URL('.'+req.url,root);
    if(!file.href.startsWith(root.href)||!file.pathname.endsWith('.js'))throw Error();
    res.setHeader('Content-Type','text/javascript');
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
    res.end(req.url==='/synth-cps1/oki-worklet.js'?
      js.replace('this.gates=new Map();','this.chip.measurePort=this.port; this.gates=new Map();'):js);
  }catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await chromium.launch();
  const page=await browser.newPage();
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.click('button');
  for(const version of ['2.00','4.25'])for(const length of [11,200]){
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
    const offset=Math.round(48000*(retry?934:200)/3579545);
    const duration=length*2*132*48000/1e6;
    assert.ok(results[1].minResume>=duration-7 && results[1].maxResume<=Math.max(duration+period+offset+7,retry?2*period+offset+1:0),
      'Local handoff outside expected scan window');
    const ticks=Math.max(retry?2:1,Math.ceil((duration+offset)/period));
    assert.ok(Math.abs(results[1].median-ticks*period)<1,'Unexpected loop cadence');
    assert.ok(results[1].max<=Math.ceil(ticks*period)+offset,'Local loop missed its scan');
  }
}finally{await browser?.close();server.close();}
