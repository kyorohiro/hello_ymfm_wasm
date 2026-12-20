// SPDX-License-Identifier: BSD-3-Clause
// Observe the UI's actual MessagePort and chip without shipping diagnostics.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {cps1Server} from './cps1_browser_server.mjs';

function instrument(source){
  return source.replace("registerProcessor('cps1-oki',OkiProcessor);",`
    class Probe extends OkiProcessor {
      constructor(){
        super();
        const receive=this.port.onmessage;
        this.port.onmessage=e=>{
          const d=e.data;
          if(d.batch?.commands?.length){
            this.port.postMessage({probe:{kind:'arrival',frame:currentFrame,target:d.sequenceFrame,sent:d.sent,commands:d.batch.commands}});
          }
          if(d.auditionPaused!==undefined)
            this.port.postMessage({probe:{kind:d.auditionPaused?'pause':'resume',frame:currentFrame,shift:d.sequenceShift}});
          receive(e);
        };
        const chip=this.chip, render=chip.processFrames.bind(chip), start=chip.startVoice.bind(chip);
        chip.processFrames=n=>{
          const out=render(n);
          this.offset+=n;
          this.age+=n;
          return out;
        };
        const reset=chip.reset.bind(chip);
        chip.reset=()=>{this.age=0;reset();};
        chip.startVoice=(v,...args)=>{
          if(this.epoch!==undefined)this.port.postMessage({probe:{kind:'start',frame:currentFrame+this.offset,
            age:this.age,phase:chip.phase,phrase:chip.voices[v].sample}});
          start(v,...args);
        };
      }
      process(...args){this.offset=0;return super.process(...args);}
    }
    registerProcessor('cps1-oki',Probe);`);
}
const server=cps1Server(new URL('../docs/',import.meta.url),instrument);
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await chromium.launch();
  for(const rate of [44100,48000])for(const feedback of [true,false]){
    const page=await browser.newPage();
    await page.route('https://cdnjs.cloudflare.com/**',route=>route.abort());
    await page.addInitScript(({rate,feedback})=>{
      window.eventsOki=[];
      window.AudioContext=class extends AudioContext {
        constructor(options){super({...options,sampleRate:rate});}
      };
      window.AudioWorkletNode=class extends AudioWorkletNode {
        constructor(ctx,name,options){
          super(ctx,name,options);
          if(name!=='cps1-oki')return;
          const post=this.port.postMessage.bind(this.port);
          this.port.postMessage=(d,...args)=>{
            if(d.batch?.commands?.length)d={...d,sent:Math.round(ctx.currentTime*ctx.sampleRate)};
            post(d,...args);
          };
          this.port.addEventListener('message',event=>{
            const {data}=event;
            if(data.probe)eventsOki.push(data.probe);
            // Negative control: reproduce the prequeued test's missing busy feedback.
            if(!feedback && data.voices)event.stopImmediatePropagation();
          });
        }
      };
    },{rate,feedback});
    await page.goto('http://127.0.0.1:'+server.address().port+'/synth-cps1/index.html');
    await page.click('#seqMode');
    await page.selectOption('#seqFile','/sequences/bass-and-drums.seq');
    await page.check('#seqDriverOki');
    await page.click('#seqPlay');
    const wait=n=>page.waitForFunction(n=>eventsOki.filter(e=>e.kind==='start').length>=n,n,{timeout:8000});
    await wait(2);
    await page.click('#seqPause');
    await page.waitForTimeout(180);
    await page.click('#seqPause');
    await wait(8);
    const events=await page.evaluate(()=>eventsOki);
    const select=kind=>events.filter(e=>e.kind===kind);
    const arrivals=select('arrival'),starts=select('start');
    const pause=select('pause').at(-1),resume=select('resume').at(-1);
    const offsets=starts.map((s,i)=>s.frame-arrivals[i].target);
    const stops=arrivals.filter(a=>a.commands[0]===8).length;
    console.log({rate,feedback,delivery:arrivals.map(e=>e.frame-e.sent),lead:arrivals.map(e=>e.target-e.frame),
      offsets,stops,paused:resume.frame-pause.frame,shift:resume.shift});
    assert.equal(arrivals.length,8);
    assert.deepEqual(starts.map(s=>s.phrase),[11,1,11,1,11,1,11,1]);
    for(const s of starts){
      const expected=(s.age*1000000%(132*rate))/(132*rate);
      assert.ok(Math.abs(expected-s.phase)<1e-9);
      assert.ok(s.frame<=pause.frame || s.frame>=resume.frame);
    }
    assert.equal(stops,feedback?0:7);
    assert.deepEqual(offsets,arrivals.map(a=>a.commands[0]===8?Math.round(160*rate/3579545):0));
    await page.close();
  }
}finally{await browser?.close();server.close();}
