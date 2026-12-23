// SPDX-License-Identifier: BSD-3-Clause
// Observe the UI's actual MessagePort and chip without shipping diagnostics.
import assert from 'node:assert/strict';
import {okiRhythm} from './cps1_oki_rhythm.mjs';
import {chromium} from 'playwright';
import {cps1Server} from './cps1_browser_server.mjs';

// Timestamp the first frozen and first running process() calls on each
// node. Message arrival alone cannot show whether a block was rendered.
function boundaries(Processor,chip){
  return class extends Processor {
    process(inputs,outputs){
      const paused=!!this.auditionPaused;
      if(paused===!!this.frozen)return super.process(inputs,outputs);
      const before=chip==='fm'?this.fmFrame:this.age;
      const result=super.process(inputs,outputs);
      this.frozen=paused;
      const after=chip==='fm'?this.fmFrame:this.age;
      this.port.postMessage({boundary:{chip,paused,frame:currentFrame,before,after,size:outputs[0][0].length}});
      return result;
    }
  };
}

function instrument(source){
  if(source.includes("registerProcessor('cps1-fm',Cps1FmProcessor);"))
    return source.replace("registerProcessor('cps1-fm',Cps1FmProcessor);",
      `class FmProbe extends Cps1FmProcessor {
        process(...args){
          this.blockStart=this.fmFrame;
          return super.process(...args);
        }
        receive(data,port){
          super.receive(data,port);
          // Record the deadlines as seen by the FM queue, including Resume.
          if(data.sequenceShift || data.sequenceFrame!==undefined){
            for(const event of this.sequence.pending){
              if(!Array.isArray(event.batch))continue;
              for(const command of event.batch)command.probeTarget=event.sequenceFrame;
            }
          }
        }
        apply(data,...args){
          this.probeTarget=data.fallback ? null : data.probeTarget;
          super.apply(data,...args);
        }
        writeRegister(r,v){
          super.writeRegister(r,v);
          if(r===0x28 || r===0x30)this.port.postMessage({pitchEdge:{
            r,v,frame:currentFrame+this.fmFrame-this.blockStart}});
          if(r!==8)return;
          // The driver repeats Key Off. Only the first release ends a gate.
          const on=!!(v&120);
          if(!on && !this.held)return;
          this.held=on;
          this.port.postMessage({keyEdge:{on,channel:v&7,age:this.fmFrame,target:this.probeTarget,
            frame:currentFrame+this.fmFrame-this.blockStart}});
        }
      }
      registerProcessor('cps1-fm',(${boundaries})(FmProbe,'fm'));`);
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
          receive(e);
          if(d.auditionPaused!==undefined)
            this.port.postMessage({probe:{kind:d.auditionPaused?'pause':'resume',frame:currentFrame,shift:d.sequenceShift,
              age:this.age,pending:this.sequence.pending.map(item=>item.sequenceFrame)}});
          if(d.epoch!==undefined && !d.rom)
            this.port.postMessage({probe:{kind:'stop',frame:currentFrame,pending:this.sequence.pending.length}});
        };
        const chip=this.chip, render=chip.processFrames.bind(chip), start=chip.startVoice.bind(chip);
        chip.processFrames=n=>{
          const out=render(n);
          this.offset+=n;
          this.age+=n;
          return out;
        };
        const command=chip.command.bind(chip);
        chip.command=byte=>{
          if(chip.pending<0 && (byte===8 || byte===16))this.port.postMessage({probe:{kind:'stopByte',mask:byte>>3,busy:chip.readStatus()&(byte>>3),frame:currentFrame+this.offset}});
          return command(byte);
        };
        const reset=chip.reset.bind(chip);
        chip.reset=()=>{this.age=0;reset();};
        chip.startVoice=(v,...args)=>{
          if(this.epoch!==undefined)this.port.postMessage({probe:{kind:'start',voice:v,active:chip.readStatus()&15,frame:currentFrame+this.offset,
            age:this.age,phase:chip.phase,phrase:chip.voices[v].sample}});
          start(v,...args);
        };
      }
      process(...args){this.offset=0;return super.process(...args);}
    }
    registerProcessor('cps1-oki',(${boundaries})(Probe,'oki'));`);
}
async function compareBoundaries(page,count,cancel=false){
  await page.waitForFunction(n=>['fm','oki'].every(chip=>
    renderEdges.filter(e=>e.chip===chip).length>=n),count*2,{timeout:3000});
  const edges=await page.evaluate(()=>renderEdges);
  const trace=chip=>edges.filter(e=>e.chip===chip);
  const fm=trace('fm'),oki=trace('oki');
  for(const stream of [fm,oki]){
    assert.equal(stream.length,count*2);
    stream.forEach((edge,i)=>{
      assert.equal(edge.paused,i%2===0);
      assert.equal(edge.after-edge.before,edge.paused?0:edge.size);
      // Explicit Stop resets the OKI epoch before the first running block.
      if(!edge.paused)assert.equal(edge.before,cancel && edge.chip==='oki'?0:stream[i-1].after);
    });
  }
  const delta=fm.map((edge,i)=>edge.frame-oki[i].frame);
  assert.deepEqual(delta,Array(count*2).fill(0),'FM minus OKI in render frames');
  return delta;
}

const server=cps1Server(new URL('../docs/',import.meta.url),instrument);
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await chromium.launch();
  const staggered=process.argv.includes('--alternating-staggered');
  const shifted=process.argv.includes('--alternating-offset');
  const independent=process.argv.includes('--alternating-independent');
  const sparse=process.argv.includes('--alternating-sparse');
  const load=staggered || shifted || independent || sparse || process.argv.includes('--alternating-load');
  const edge=load || process.argv.includes('--alternating-edge');
  const alternating=edge || process.argv.includes('--alternating');
  const busy=alternating || process.argv.includes('--busy');
  const drums=process.argv.includes('--drums');
  const code=edge || process.argv.includes('--code');
  const attacks=process.argv.includes('--attacks');
  const glide=attacks || process.argv.includes('--glide');
  const ties=(glide && !attacks) || process.argv.includes('--ties');
  const mixed=glide || ties || code || process.argv.includes('--mixed');
  const gaps=mixed || process.argv.includes('--gaps');
  const cases=load ? (staggered ? [
    {size:966,fm:[1,2],offset:[2,4],masks:'31203120213120312',stopHits:[2]},
    {size:966,fm:[1,2],offset:[4,2],masks:'31203120213120312',stopHits:[2,5]},
    {size:966,fm:[1,2],offset:[2,4],stopHits:[2,5]},
    {size:967,fm:[1,2],offset:[4,2],masks:'12121212121212121',stopHits:[2,3,5,7,11]},
    {size:966,fm:[1,8],offset:[2,4],stopHits:[2]},
    {size:968,fm:[1,8],offset:[4,2],stopHits:[2,3,5,7,11]}
  ] : shifted ? [
    {size:966,fm:[1,2],offset:2,stopHits:[2]},
    {size:966,fm:[1,2],offset:4,stopHits:[2,5,7]},
    {size:966,fm:[1,2],offset:4,masks:'01230123012301230',stopHits:[2,7]},
    {size:967,fm:[1,2],offset:4,masks:'12121212121212121',stopHits:[2,3,5,7,11]},
    {size:967,fm:[1,8],offset:2,stopHits:[2,3,5,7,11]},
    {size:966,fm:[1,8],offset:2,masks:'12121212121212121',stopHits:[2]}
  ] : independent ? [
    {size:951,fm:[1,2],masks:'01230123012301230',stopHits:[2,5]},
    {size:960,fm:[1,2],masks:'30320312102103123',stopHits:[2,5,7,11]},
    {size:960,fm:[1,2],masks:'12121212121212121',stopHits:[2,3,5,7,11]},
    {size:960,fm:[1,8],masks:'12121212121212121',stopHits:[2,11]},
    {size:960,fm:[1,8],masks:'31203120213120312',stopHits:[2,3,7,11]},
    {size:960,fm:[1,8],masks:'20202020000002020',stopHits:[2]}
  ] : sparse ? [
    {size:965,fm:[8],stopHits:[2]},
    {size:965,fm:[2,7],stopHits:[2,3,5,7,11]},
    {size:965,fm:[3,8],stopHits:[2]},
    {size:951,fm:[1,2],gates:255,stopHits:[2,3,5,7,11]},
    {size:951,fm:[1,2],gates:[128,192],stopHits:[2,5,7,11]},
    {size:959,fm:[1,8],gates:[64,128],stopHits:[2]}
  ] : [
    {size:955,tempo:96,fm:0,stopHits:[2]},
    {size:960,tempo:96,fm:1,stopHits:[2,3,5,7,11]},
    {size:955,tempo:96,fm:8,stopHits:[2,3,5,7,11]},
    {size:1440,tempo:64,fm:2,stopHits:[2,3,5,7,11]},
    {size:715,tempo:128,fm:2,stopHits:[2,3,5,7,11]},
    {size:835,tempo:96,fm:2,nextTempo:128,stopHits:[5,6,7,10,11]}
  ]).map(test=>({...test,mode:'busy',stall:0})) : edge ? [939,940,967,968,969,970].map(size=>({mode:'busy',stall:0,size})) :
    busy ? ['early','busy'].flatMap(mode=>[0,160,320].map(stall=>({mode,stall}))) :
    gaps ? ['early','fm'].flatMap(mode=>(glide?[0,320,620]:(code || ties)?[0,620]:[620]).map(stall=>({mode,stall}))) : drums ? [true,false].map(rest=>({mode:'queued',stall:720,rest})) : process.argv.includes('--stalls') ?
    [90,320].map(stall=>({mode:'queued',stall})) :
    ['queued','cancel','live','control'].map(mode=>({mode,stall:0}));
  for(const rate of [44100,48000])for(const {mode,stall,rest,size,tempo=96,fm=0,nextTempo,gates,masks,offset,stopHits} of cases){
    const queuedHits=drums?[0]:[0,2,7];
    const feedback=mode!=='control';
    const page=await browser.newPage();
    await page.route('https://cdnjs.cloudflare.com/**',route=>route.abort());
    await page.addInitScript(({rate,feedback,mode,stall,queuedHits,glide})=>{
      window.eventsOki=[];
      window.renderEdges=[];
      window.keysFm=[];
      window.pitchFm=[];
      window.blocks=[];
      window.AudioContext=class extends AudioContext {
        constructor(options){super({...options,sampleRate:rate});}
      };
      window.AudioWorkletNode=class extends AudioWorkletNode {
        constructor(ctx,name,options){
          super(ctx,name,options);
          this.port.addEventListener('message',({data})=>{
            if(data?.boundary)renderEdges.push(data.boundary);
            if(data?.keyEdge)keysFm.push(data.keyEdge);
            if(data?.pitchEdge)pitchFm.push(data.pitchEdge);
            if(stall && !blocks.length && (glide ? data?.pitchEdge?.r===0x30 && data.pitchEdge.v===48 : (['early','busy'].includes(mode) && data?.probe?.kind==='start') ||
                (mode==='fm' && data?.keyEdge?.on))){
              const start=ctx.currentTime;
              const end=performance.now()+stall;
              while(performance.now()<end){}
              blocks.push([start,ctx.currentTime]);
            }
          });
          if(name!=='cps1-oki')return;
          const post=this.port.postMessage.bind(this.port);
          this.port.postMessage=(d,...args)=>{
            if(d.batch?.commands?.length)d={...d,sent:Math.round(ctx.currentTime*ctx.sampleRate)};
            post(d,...args);
          };
          this.port.addEventListener('message',event=>{
            const {data}=event;
            if(data.probe)eventsOki.push(data.probe);
            // Act on the worklet acknowledgement, not a host-side timeout.
            if(data.probe?.kind==='arrival'){
              const hit=eventsOki.filter(e=>e.kind==='arrival').length;
              if((mode==='queued' && queuedHits.includes(hit-1)) || (mode==='cancel' && hit===1)){
                const button=document.querySelector('#seqPause');
                button.click();
                setTimeout(()=>{
                  if(mode==='cancel')return document.querySelector('#seqReset').click();
                  button.click();
                  if(stall){
                    // Block only the UI thread after Resume has posted to both ports.
                    const first=Math.round(ctx.currentTime*ctx.sampleRate);
                    const end=performance.now()+stall;
                    while(performance.now()<end){}
                    blocks.push([first,Math.round(ctx.currentTime*ctx.sampleRate)]);
                  }
                },180);
              }
            }
            // Negative control: reproduce the prequeued test's missing busy feedback.
            if(!feedback && data.voices)event.stopImmediatePropagation();
          });
        }
      };
    },{rate,feedback,mode,stall,queuedHits,glide});
    await page.goto('http://127.0.0.1:'+server.address().port+'/synth-cps1/index.html');
    await page.waitForFunction(()=>document.querySelector("#seqFile")?.options.length>0);
    const early=mode==='early';
    const pattern=busy?okiRhythm(early,alternating,tempo,fm,nextTempo,gates,masks && Array.from(masks,Number),offset):['TRACK FM1','TEMPO 24','INSTR 1','GATE 128',
      ...(glide?['OCTAVE 3','TOGGLE_TIE','NOTE 13, 1','PORTAMENTO 24','NOTE 19, 1','NOTE 13, 1',
        'PORTAMENTO 0','TOGGLE_TIE',...Array(4).fill('NOTE 13, 1')]:ties?['OCTAVE 3','TOGGLE_TIE','NOTE 13, 1','NOTE 13, 1','BEND 64','NOTE 17, 1',
        'TOGGLE_TIE','BEND 0','NOTE 20, 1',...Array(3).fill('NOTE 13, 1')]:Array(7).fill('NOTE 1, 1')),
      'END','TRACK OKI1','INSTR 1',
      ...Array(7).fill(early?'NOTE 13, 1':'NOTE 12, 1'),'END'].filter(row=>!attacks || row!=='TOGGLE_TIE').join('\n');
    if(code){
      await page.click('#codeMode');
      const options={version:early?'2.00':'4.25',okiMode:'driver'};
      const setup=edge?`const bank=new Uint8Array(4096);
const end=1024+${size}-1;
bank.set([0,4,0,0,end>>8,end&255],11*8);
bank.fill(0x19,1024);
options.sampleBank=bank;`:'';
      await page.fill('#editor',`const options=${JSON.stringify(options)};
${setup}
await cps1.sequence.create(${JSON.stringify(pattern)},options).play();`);
      await page.click('#run');
    }else{
      await page.click('#seqMode');
      await page.selectOption('#seqFile','/sequences/bass-and-drums.seq');
      if(drums){
        const source=await page.inputValue('#seqText');
        const part=source.slice(source.indexOf('drums:'));
        await page.fill('#seqText','TRACK OKI1\n    TEMPO '+(rest?48:24)+'\n'+
          (rest?part:part.replaceAll('    REST 1\n','')));
      }
      if(gaps || busy){
        if(early)await page.click('[data-driver="2.00"]');
        const track=early?'TRACK OKI1':'TRACK FM1';
        await page.fill('#seqText',(mixed || busy)?pattern:[track,'TEMPO 24','INSTR 1',...(early?[]:['GATE 128']),
          ...Array(6).fill(early?'NOTE 13, 1':'NOTE 1, 1'),'END'].join('\n'));
      }
      await page.click('[aria-controls=seqSamples]');
      await page.check('#seqDriverOki');
      await page.click('[aria-controls=seqCode]');
      await page.click('#seqPlay');
    }
    const wait=n=>page.waitForFunction(n=>eventsOki.filter(e=>e.kind==='start').length>=n,n,{timeout:8000});
    if(busy){
      await wait(12);
      const events=await page.evaluate(()=>eventsOki);
      const hits=events.filter(e=>e.kind==='start');
      const stops=events.filter(e=>e.kind==='stopByte');
      // The 4.25 busy path waits 160 Z80 clocks after Stop.
      const delay=Math.round(rate*(early?0.016:160/3579545));
      // The 900-byte kick lasts 237.6 ms. The long block lets it finish.
      const active=i=>i!==0 && i!==8 && !(stall===320 && i===1);
      assert.equal(hits.length,12);
      let stopIndex=0;
      const drift=hits.map((e,i)=>{
        const voice=alternating?i%2:0;
        assert.equal(e.voice,voice);
        // The other voice must still be sounding at every overlap.
        assert.equal(e.active,alternating && active(i)?1<<(1-voice):0);
        const stop=stops[stopIndex];
        const stopped=stop && stop.frame<=e.frame;
        // Saved busy can predate natural sample end. Do not equate
        // the 4.25 Stop decision with status at the write itself.
        const threshold=[Infinity,Infinity,940,968,970,968,970,968,Infinity,Infinity,969,968][i];
        assert.equal(!!stopped,load?stopHits.includes(i):edge?size>=threshold:early || (!alternating && active(i)));
        if(stopped){
          stopIndex++;
          assert.equal(stop.mask,1<<voice);
          if(!edge)assert.equal(stop.busy,Number(!alternating && active(i)));
          assert.ok(Math.abs(e.frame-stop.frame-delay)<=(early?1:0));
        }
        const beat=i<8?i:i+5;
        const updates=Math.min(beat,4)*768/tempo+Math.max(0,beat-4)*768/(nextTempo??tempo);
        const target=Math.round(rate*0.016*updates);
        return e.frame-hits[0].frame-target-(!early && stopped?delay:0);
      });
      assert.equal(stopIndex,stops.length);
      console.log({rate,early,code,alternating,size,tempo,fm,nextTempo,gates,masks,offset,stall,drift,stops:stops.length});
      assert.ok(drift.slice(1,8).every(d=>Math.abs(d-drift[1])<=1),'retrigger spacing changed');
      assert.ok(drift.slice(8).every(d=>Math.abs(d)<=1));
      if(!stall)assert.ok(drift.every(d=>Math.abs(d)<=1));
      else assert.ok(drift[1]>0);
      await page.close();
      continue;
    }
    if(gaps){
      if(mixed){
        await wait(7);
        await page.waitForFunction(n=>keysFm.length>=n,ties?8:14,{timeout:5000});
        const {events,edges,pitches}=await page.evaluate(()=>({events:eventsOki,edges:keysFm,pitches:pitchFm}));
        const hits=events.filter(e=>e.kind==='start'),stops=events.filter(e=>e.kind==='stopByte');
        const keys=edges.filter(e=>e.on);
        assert.equal(hits.length,7);
        const notes=ties?[0,4,5,6]:[0,1,2,3,4,5,6];
        assert.equal(keys.length,notes.length);
        assert.equal(edges.length,notes.length*2);
        assert.equal(stops.length,early?7:0);
        // A legato NOTE writes pitch but does not generate a key edge.
        const pitch=pitches.filter(e=>e.frame>=keys[0].frame);
        const frames=glide?[0,1,33,65,66,67,68].map(i=>pitch[2*i]?.frame):ties?pitch.filter(e=>e.r===0x28).map(e=>e.frame):keys.map(e=>e.frame);
        if(glide){
          const blocks=await page.evaluate(()=>window.blocks);
          assert.equal(blocks.length,stall?1:0);
          if(stall){
            const [start,end]=blocks[0];
            assert.ok(pitch.filter(e=>e.r===40 && e.frame>=start*rate && e.frame<end*rate).length>=16,
              'expected pitch updates during the blocked UI interval');
          }
          // Six semitones at 48 fractional units per 16 ms update. The
          // next NOTE takes over at step 32 in both directions.
          const kc=[62,64,65,66,68,69,70];
          const steps=Array.from({length:32},(_,i)=>i*48);
          const units=[0,...steps,...steps.map(n=>1536-n),0,0,0,0];
          assert.deepEqual(pitch.map(e=>[e.r,e.v]),units.flatMap(n=>[[40,kc[n>>8]],[48,n&255]]));
          const errors=units.map((_,i)=>{
            const at=pitch[2*i].frame;
            assert.equal(at,pitch[2*i+1].frame);
            if(stall!==620){
              const ms=i===0?0:i<=65?512+(i-1)*16:(i-62)*512;
              return at-frames[0]-Math.round(ms*rate/1000);
            }
            // A missed fetch delays the next ramp, not its internal steps.
            const start=i>=1 && i<=32?1:i>=33 && i<=64?33:i;
            return at-pitch[2*start].frame-Math.round((i-start)*rate*0.016);
          });
          console.log({rate,early,code,stall,maxError:Math.max(...errors.map(Math.abs))});
          assert.ok(errors.every(n=>Math.abs(n)<=1),'Portamento missed a 16 ms update');
        }else if(ties){
          assert.deepEqual(pitch.map(e=>[e.r,e.v]),[[62,0],[62,0],[68,64],[72,0],[62,0],[62,0],[62,0]]
            .flatMap(([kc,kf])=>[[0x28,kc],[0x30,kf]]));
          pitch.forEach((e,i)=>assert.equal(e.frame,frames[i>>1]));
        }
        const drift=frames.map((at,i)=>at-frames[0]-Math.round(rate*0.512*i));
        const offsets=hits.map((e,i)=>e.frame-frames[i]);
        const gates=notes.map((note,i)=>{
          assert.equal(keys[i].frame,frames[note]);
          assert.equal(edges[2*i+1].on,false);
          // Only the last pitch in a tied group starts a release countdown.
          return edges[2*i+1].frame-frames[ties && !i?3:note];
        });
        console.log({rate,code,early,ties,stall,drift,offsets,gates});
        assert.ok(gates.every(n=>Math.abs(n-rate*0.176)<=1));
        if(glide && stall===620){
          assert.ok(drift[2]>0 && Math.abs(drift[1])<=1);
          if(ties)assert.ok(Math.abs(drift[2]-drift[3])<=1);
        }else if(ties)assert.ok(drift.slice(1,4).every(n=>Math.abs(n-drift[1])<=1),'tie shortened');
        assert.ok(offsets.every(n=>Math.abs(n-(early?rate*0.016:0))<=1));
        stops.forEach((e,i)=>assert.equal(e.frame,frames[i]));
        if(glide && stall===620)assert.ok(drift.every(n=>n>=-1));
        else if(stall && !glide)assert.ok(drift[1]>0 && drift.every(n=>n>=-1));
        else assert.ok(drift.every(n=>Math.abs(n)<=1),'unblocked Code timing drift');
        assert.ok(drift.slice(-2).every(n=>Math.abs(n)<=1),'mixed score stayed late');
        await page.close();
        continue;
      }
      if(early)await wait(6);
      else await page.waitForFunction(()=>keysFm.length>=12,null,{timeout:7000});
      const {events,edges}=await page.evaluate(()=>({events:eventsOki,edges:keysFm}));
      const hits=early?events.filter(e=>e.kind==='start'):edges.filter(e=>e.on);
      assert.equal(hits.length,6);
      const drift=hits.map((e,i)=>e.frame-hits[0].frame-Math.round(rate*0.512*i));
      console.log({rate,mode,drift});
      if(early){
        const batches=events.filter(e=>e.kind==='arrival');
        const stops=events.filter(e=>e.kind==='stopByte');
        assert.equal(stops.length,6);
        assert.equal(batches.length,12);
        for(const [i,hit] of hits.entries()){
          const stop=batches[2*i],start=batches[2*i+1];
          assert.deepEqual(stop.commands,[8]);
          assert.deepEqual(start.commands,[129,16]);
          assert.equal(stops[i].frame,stop.target);
          assert.equal(hit.frame,start.target);
          assert.ok(Math.abs(hit.frame-stop.target-rate*0.016)<=1);
        }
      }else{
        assert.equal(edges.length,12);
        const gates=hits.map((e,i)=>edges[i*2+1].frame-e.frame);
        console.log({gates});
        assert.ok(gates.every(n=>Math.abs(n-rate*0.176)<=1));
      }
      assert.ok(drift[1]>0);
      assert.ok(drift.every(n=>n>=-1));
      assert.ok(drift.slice(early?2:4).every(n=>Math.abs(n)<=1));
      await page.close();
      continue;
    }
    if(mode==='cancel'){
      await page.waitForFunction(()=>eventsOki.some(e=>e.kind==='stop' && e.frame>eventsOki.find(p=>p.kind==='pause')?.frame),null,{timeout:4000});
      await page.waitForTimeout(160);
      const events=await page.evaluate(()=>eventsOki);
      const arrival=events.find(e=>e.kind==='arrival');
      const paused=events.find(e=>e.kind==='pause');
      assert.deepEqual(paused.pending,[arrival.target]);
      assert.ok(paused.frame<arrival.target);
      assert.equal(events.findLast(e=>e.kind==='stop').pending,0);
      assert.equal(events.filter(e=>e.kind==='start').length,0);
      const fmMinusOki=await compareBoundaries(page,1,true);
      console.log({rate,mode,fmMinusOki,remaining:arrival.target-paused.frame});
      await page.close();
      continue;
    }
    if(mode!=='queued'){
      await wait(2);
      await page.click('#seqPause');
      await page.waitForTimeout(180);
      await page.click('#seqPause');
    }
    await wait(8);
    if(stall && !drums)await page.waitForFunction(n=>keysFm.length>=24 && blocks.length===n,queuedHits.length,{timeout:3000});
    const events=await page.evaluate(()=>eventsOki);
    const select=kind=>events.filter(e=>e.kind===kind);
    const arrivals=select('arrival'),starts=select('start');
    const pauses=select('pause');
    assert.equal(pauses.length,mode==='queued'?queuedHits.length:1);
    assert.equal(arrivals.length,8);
    assert.deepEqual(starts.map(s=>s.phrase),[11,1,11,1,11,1,11,1]);
    const offsets=starts.map((s,i)=>s.frame-arrivals[i].target);
    const holds=pauses.map((pause,i)=>{
      const resume=events.slice(events.indexOf(pause)+1).find(e=>e.kind==='resume');
      assert.ok(resume);
      assert.equal(resume.age,pause.age);
      assert.ok(resume.shift>0);
      if(mode==='queued'){
        const hit=queuedHits[i],target=arrivals[hit].target;
        assert.ok(pause.frame<target && target<resume.frame);
        assert.deepEqual(pause.pending,[target]);
        assert.deepEqual(resume.pending,[target+resume.shift]);
        offsets[hit]-=resume.shift;
      }
      assert.ok(starts.every(s=>s.frame<pause.frame || s.frame>=resume.frame));
      // The common score clock shifts both chips. Port delivery can make
      // the processor's frozen interval differ from that common shift.
      const frozen=resume.frame-pause.frame;
      return {lead:pause.pending.length ? pause.pending[0]-pause.frame : null,
        frozen,shift:resume.shift,phaseOffsetFrames:resume.shift-frozen};
    });
    const stops=arrivals.filter(a=>a.commands[0]===8).length;
    const fmMinusOki=await compareBoundaries(page,pauses.length);
    if(drums){
      const drift=starts.map((start,i)=>start.frame-holds[0].shift-arrivals[0].target-Math.round(i*0.512*rate));
      console.log({rate,rest,drift});
      assert.equal(drift[0],0);
      assert.ok(drift[1]>rate*0.05,'second drum must actually miss its target');
      assert.ok(drift.slice(2).every(n=>Math.abs(n)<=1),'drums stayed late after idle feedback');
    }else if(stall){
      const {edges,blocks,fm}=await page.evaluate(()=>({edges:keysFm,blocks:window.blocks,
        fm:renderEdges.filter(e=>e.chip==='fm')}));
      assert.equal(edges.length,24);
      assert.ok(edges.every(e=>e.channel===0));
      const keys=edges.filter(e=>e.on);
      assert.equal(keys.length,12);
      const gates=keys.map((key,i)=>{
        const off=edges[2*i+1];
        assert.equal(edges[2*i].on,true);
        assert.equal(off.on,false);
        const frames=off.age-key.age;
        let frozen=0;
        for(let j=0;j<fm.length;j+=2){
          if(key.frame<fm[j].frame && fm[j+1].frame<=off.frame)
            frozen+=fm[j+1].frame-fm[j].frame;
        }
        assert.equal(frames,off.frame-key.frame-frozen);
        assert.ok(frames>0);
        return frames;
      });
      const lateness=edges.filter(e=>e.target!==null).map(e=>e.frame-e.target);
      assert.deepEqual(lateness,Array(lateness.length).fill(0),'FM gate missed its queue deadline');
      console.log({rate,stall,gates,fallbacks:24-lateness.length});
      assert.ok(gates.every(n=>Math.abs(n-rate*0.176)<=1),'gate changed during UI stall');
      // Four bars of bass (three notes per bar), drums on beats one and three.
      const paired=keys.filter((_,i)=>i%3!==1);
      const keyOffsets=paired.map((key,i)=>key.frame-starts[i].frame);
      // Compare to the original score as well as to the shifted deadlines.
      // Remove the intentional pauses, not the clock's late-host correction.
      const drift=starts.map((start,i)=>{
        const paused=holds.reduce((sum,h,j)=>sum+(queuedHits[j]<=i?h.shift:0),0);
        return start.frame-paused-arrivals[0].target-Math.round(i*0.512*rate);
      });
      console.log({rate,stall,keyOffsets,drift,blocks,starts:starts.map(s=>s.frame)});
      assert.equal(drift[0],0);
      assert.ok(drift.every(frames=>frames>=-1),'score advanced ahead of original clock');
      for(const i of [2,4,6])assert.ok(Math.abs(drift[i])<=1,'late after common rest');
      assert.deepEqual(keyOffsets,Array(8).fill(0));
      for(const [i,hit] of queuedHits.entries()){
        const [first,last]=blocks[i];
        assert.ok(first<=starts[hit].frame && starts[hit].frame<last,'attack outside UI stall');
      }
    }
    console.log({rate,mode,fmMinusOki,delivery:arrivals.map(e=>e.frame-e.sent),lead:arrivals.map(e=>e.target-e.frame),
      offsets,stops,holds});
    for(const s of starts){
      const expected=(s.age*1000000%(132*rate))/(132*rate);
      assert.ok(Math.abs(expected-s.phase)<1e-9);
    }
    assert.equal(stops,feedback?0:7);
    assert.deepEqual(offsets,Array(8).fill(0));
    await page.close();
  }
}finally{await browser?.close();server.close();}
