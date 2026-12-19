// SPDX-License-Identifier: BSD-3-Clause
// Loaded only by the local Chromium probe. Both inputs share currentFrame.
import assert from 'node:assert/strict';

export const onsetMeter=`
class OnsetMeter extends AudioWorkletProcessor {
  quiet=[Infinity,Infinity];
  process(inputs){
    for(let chip=0;chip<2;chip++){
      const [left,right]=inputs[chip];
      if(!left)continue;
      for(let i=0;i<left.length;i++){
        if(Math.max(Math.abs(left[i]),Math.abs(right[i]))<0.001){
          this.quiet[chip]++;
        }else{
          if(this.quiet[chip]>=sampleRate*0.02)
            this.port.postMessage({chip,frame:currentFrame+i});
          this.quiet[chip]=0;
        }
      }
    }
    return true;
  }
}
registerProcessor('onsets',OnsetMeter);`;

export async function measureOnsets(page){
  const results=[];
  const sampleRate=process.argv.includes('--44100') ? 44100 : 48000;
  const stress=process.argv.includes('--stalls');
  const long=process.argv.includes('--long');
  const cases=long ? [[90,0]] : stress ? [[65,0],[90,0],[90,192]] : [[0,0],[35,0],[35,192]];
  for(const workerMode of (long?[true]:[false,true]))for(const [stall,gate] of cases){
    const count=long ? 1563 : 12;
    const {frames,targets,attacks,keys,cutoff,rate}=await page.evaluate(async ({workerMode,stall,gate,count,sampleRate})=>{
      const {createSequenceApi}=await import('/synth-cps1/sequencer/code-api.js');
      const ctx=new AudioContext({sampleRate});
      const wasmBinary=await (await fetch('/generated/ym2151_wasm.wasm')).arrayBuffer();
      for(const url of ['/synth-cps1/fm-worklet.js','/synth-cps1/oki-worklet.js','/onsets.js'])
        await ctx.audioWorklet.addModule(url);
      const options={numberOfInputs:0,outputChannelCount:[2]};
      const fm=new AudioWorkletNode(ctx,'cps1-fm',{...options,processorOptions:{wasmBinary}});
      const oki=new AudioWorkletNode(ctx,'cps1-oki',options);
      const meter=new AudioWorkletNode(ctx,'onsets',{numberOfInputs:2,outputChannelCount:[2]});
      const frames=[[],[]],targets=[],attacks=[],keys=[];
      meter.port.onmessage=({data})=>frames[data.chip].push(data.frame);
      fm.connect(meter,0,0);
      oki.connect(meter,0,1);
      meter.connect(ctx.destination); // Meter leaves its output silent.
      await ctx.resume();
      await new Promise((resolve,reject)=>{
        fm.port.onmessage=({data})=>{
          if(data.key!=null)keys.push(data);
          if(data.ready)resolve();
          if(data.error)reject(Error(data.error));
        };
        setTimeout(()=>reject(Error('FM startup timeout')),5000);
      });
      const {sequenceClock,postSequence}=await import('/synth-cps1/timed-audio.js');
      const clock=sequenceClock(ctx);
      const host={
        prepare:rom=>oki.port.postMessage({rom,epoch:1}),
        write(writes,commands,ticket,loops,retries,ms){
          const at=clock.frame(ms);
          const key=writes.some(w=>w.register===8 && (w.value&120));
          const sample=commands.includes(0x81);
          if(key||sample){targets.push(at);attacks.push([key,sample]);}
          if(writes.length)postSequence(fm.port,writes.map(w=>({method:'writeRegister',args:[w.register,w.value]})),at);
          if(commands.length||loops)postSequence(oki.port,{commands,ticket,loops,retries},at);
        },
        stop(){},error:e=>{throw e;}
      };
      async function start(sequence,count,gate){
        const rom=new Uint8Array(0x40000);
        rom.set([0,16,0,0,16,62],8);
        rom.fill(0x19,4096,4096+63);
        const track=vol=>[['TEMPO',256],['INSTR',0],['VOL',vol],...(vol===127?[['GATE',gate]]:[]),['REST',2],
          ...Array.from({length:count},()=>[['NOTE',13,2],['REST',2]]).flat(),['END']];
        const song=sequence.create({FM1:track(127),OKI1:track(8)},
          {version:'4.25',okiMode:'driver',okiInstrumentTable:Uint8Array.of(128,1,0,0),sampleBank:rom});
        await song.play();
      }
      const api=createSequenceApi(host);
      const worker=workerMode && new Worker('/synth-cps1/code-worker.js',{type:'module'});
      oki.port.onmessage=({data})=>{
        if(!data.voices||!data.ticket)return;
        const busy=Number(data.voices[0].playing);
        if(worker)worker.postMessage({okiReport:{ticket:data.ticket,busy,local:data.local}});
        else api.reportOki(data.ticket,busy,data.local);
      };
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
          worker.postMessage({path:'/index.js',source:'await ('+start.toString()+')(cps1.sequence,'+count+','+gate+');'});
        });
      }else await start(api.sequence,count,gate);
      const startTime=performance.now();
      const block=stall && setInterval(()=>{
        // Leave the middle four minutes free of intentional stalls.
        const elapsed=performance.now()-startTime;
        if(count>12 && elapsed>30000 && elapsed<270000)return;
        const end=performance.now()+stall;while(performance.now()<end){}},stall>50 ? 240 : 120);
      await new Promise(r=>setTimeout(r,(count*12+16)*16));
      clearInterval(block);
      const cutoff={counts:frames.map(x=>x.length),scheduled:targets.length,
        remainingMs:targets.at(-1)*1000/ctx.sampleRate-ctx.currentTime*1000};
      // Audio time need not follow wall time. Drain the last queued gates.
      const limit=performance.now()+10000;
      while(performance.now()<limit && (targets.length<count || ctx.currentTime<targets.at(-1)/ctx.sampleRate+0.1))
        await new Promise(r=>setTimeout(r,50));
      if(worker)worker.terminate();
      await ctx.close();
      return {frames,targets,attacks,keys,cutoff,rate:ctx.sampleRate};
    },{workerMode,stall,gate,count,sampleRate});
    if(long)console.log({cutoff,counts:frames.map(x=>x.length),scheduled:targets.length,
      driftMs:(targets.at(-1)-targets[0])*1000/rate-192*(count-1)});
    assert.deepEqual(attacks,Array.from({length:count},()=>[true,true]));
    const [fm,oki]=frames;
    assert.equal(oki.length,count);
    const ons=keys.filter(k=>k.key&120);
    assert.equal(ons.length,count);
    // Pair inside disjoint windows around each OKI onset, even if FM is silent.
    const delta=[],silent=[];
    assert.ok(oki.slice(1).every((f,i)=>f-oki[i]>rate*0.12));
    for(const [i,f] of oki.entries()){
      const matches=fm.filter(t=>Math.abs(t-f)<rate*0.06);
      assert.ok(matches.length<=1);
      if(matches.length)delta.push(f-matches[0]);
      else silent.push(i);
    }
    assert.equal(delta.length,fm.length);
    const collapsed=ons.flatMap((on,i)=>{
      const off=keys[keys.indexOf(on)+1];
      return off?.key===0 && off.frame===on.frame ? [i] : [];
    });
    const late=Math.max(...oki.map((f,i)=>Math.abs(f-targets[i])));
    assert.ok(late<rate/1000,'OKI missed scheduled frame by 1 ms or more: '+late);
    const jitter=Math.max(...oki.slice(1).map((f,i)=>Math.abs((f-oki[i])*1000/rate-192)));
    results.push({path:workerMode?'worker':'page',stall,gate,fm:fm.length,oki:oki.length,
      late,collapsed:collapsed.length,min:Math.min(...delta),max:Math.max(...delta),intervalErrorMs:jitter.toFixed(2)});
    assert.deepEqual(silent,collapsed,JSON.stringify({frames,keys,stall,gate,workerMode}));
    assert.equal(silent.length,0);
    assert.equal(rate,sampleRate);
    // Allow chip clock/threshold variation, but catch a whole late render block.
    assert.ok(delta.every(d=>Math.abs(d)<rate/1000),'Chip onset separation reached 1 ms');
    if(long){
      const drift=i=>(targets[i]-targets[0])*1000/rate-i*192;
      const checkpoints=[0,160,780,1400,count-1];
      console.table(checkpoints.map(i=>({attack:i,elapsedMs:i*192,driftMs:drift(i).toFixed(3)})));
      console.log('Peak interval error in quiet section (ms)',Math.max(...oki.slice(161,1401).map((f,i)=>Math.abs((f-oki[i+160])*1000/rate-192))));
    }
    if(!stress && !long)assert.ok(jitter<1,'OKI interval error reached 1 ms');
  }
  console.table(results);
}
