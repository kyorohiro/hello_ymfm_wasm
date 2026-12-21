// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {OkiSlots200,OkiSlots425} from './sequencer/oki-audition.js';
import {SequenceQueue,sequenceClock,postSequence,endOkiSequence,sf2ceElapsed,sf2ceLoopClocks,sf2ceLoopTiming,sf2cePoll,sf2ceScanClocks} from './timed-audio.js';
import {createSequenceApi} from './sequencer/code-api.js';

test('eight FM attacks span four services and recover without charging them twice',()=>{
  const group={voice:4,retryClocks:757,music:{ordinary:6*38,update:6*7235,retry:7235-38,
    scan:{ordinary:8*38,update:8*7235}}};
  const attack=sf2cePoll(group,0,8,0,true,0);
  assert.equal(attack.interval,66322);
  assert.deepEqual(sf2ceLoopTiming(group,0,0,8,true,0),{clocks:50211,retry:8524});
  assert.deepEqual(sf2ceLoopTiming(group,0,1,8,false,attack.late),{clocks:5731,retry:757});
  const restart=sf2cePoll(group,1,8,1,false,attack.late);
  assert.equal(restart.interval,7346);
  const recovery=sf2cePoll(group,2,8,0,false,restart.late);
  assert.equal(recovery.interval,6308);
  assert.equal(sf2cePoll(group,3,8,0,false,recovery.late).interval,6878);
});

test('SF2CE active fade costs occur once per fourth scan, before slot work',()=>{
  for(const [command,offset] of [[null,1092],[0xf8,1252],[0xf9,1253]]){
    assert.equal(sf2ceLoopClocks(1,0,0,command),offset);
    assert.equal(sf2ceLoopClocks(2,1,0,command),offset+1912);
    for(const phase of [1,2,3])assert.equal(sf2ceLoopClocks(1,0,phase,command),934);
  }
});

test('late OKI scans recover against the original timer cadence',()=>{
  const group={music:{scan:{update:7235+732+3*1112,waiting:376+4*182,ordinary:5*38}}};
  const attack=sf2ceScanClocks(group,0,1,0,true,0);
  assert.equal(attack,18035);
  assert.equal(sf2ceScanClocks(group,1,1,1,false,attack-14336),10637);
  assert.equal(sf2ceScanClocks(group,0,1,0,false,0),14336);
  // A large backlog cannot shorten the next scan below its own work.
  assert.equal(sf2ceScanClocks(group,1,1,1,false,20000),6463+111+468+5*38);
});

test('OKI audio-clock loops, interruptions, and stops',async t=>{
  let Processor;
  const messages=[];
  Object.assign(globalThis,{
    currentFrame:0,sampleRate:48000,
    AudioWorkletProcessor:class {constructor(){this.port={postMessage:data=>messages.push(structuredClone(data))};}},
    registerProcessor(name,ctor){if(name==='cps1-oki')Processor=ctor;}
  });
  t.after(()=>{for(const key of ['sampleRate','currentFrame','AudioWorkletProcessor','registerProcessor'])delete globalThis[key];});
  await import('./oki-worklet.js');
  await t.test('late worker poll reports current OKI state before acknowledging without consuming a queued start',()=>{
    const audio=new Processor();
    const send=data=>audio.port.onmessage({data});
    const rom=new Uint8Array(0x40000);
    rom.set([0,16,0,0,16,32],8);
    send({epoch:1,rom});
    send({ticket:5,commands:[129,16]});
    send({sequenceFrame:512,batch:{ticket:6,commands:[129,32]}});
    for(const playing of [true,false]){
      if(!playing)audio.chip.command(8);
      messages.length=0;
      send({sequencePoll:42});
      assert.equal(messages[0].ticket,5);
      assert.equal(messages[0].voices[0].playing,playing);
      assert.equal(messages[0].voices[1].playing,false);
      assert.deepEqual(messages.at(-1),{sequencePolled:42});
      assert.equal(audio.sequence.pending.length,1);
    }
    messages.length=0;
  });
  await t.test('scheduled music keeps a recent saved Stop but drops an expired one',()=>{
    const audio=new Processor();
    const rom=new Uint8Array(0x40000);
    rom.set([0,16,0,0,16,1],8);
    audio.receiveBatch({epoch:1,rom});
    const restart={commands:[8,129,16,129,16],retries:[{offset:1,clocks:160},{offset:3,clocks:582}]};
    const render=n=>audio.process([],[[new Float32Array(n),new Float32Array(n)]]);
    audio.receiveBatch({commands:[129,16]});
    assert.equal(audio.checkMusicStop(restart),restart);
    render(26); // four nibbles at 1 MHz / 132
    assert.equal(audio.chip.readStatus()&1,0);
    render(767);
    assert.equal(audio.checkMusicStop(restart),restart);
    render(1);
    assert.deepEqual(audio.checkMusicStop(restart),{
      commands:[129,16,129,16],retries:[{offset:2,clocks:582}]
    });
    for(const extra of [{oneShot:true},{groupStop:true},{loops:[{}]}]){
      const effect={...restart,...extra};
      assert.equal(audio.checkMusicStop(effect),effect);
    }
    audio.receiveBatch({epoch:2,rom});
    assert.equal(audio.checkMusicStop(restart),restart);
    messages.length=0;
  });
  await t.test('bass-and-drums preserves the OKI divider through pause and END, but not Stop',async t=>{
    const {readFileSync}=await import('node:fs');
    const source=readFileSync(new URL('./sequencer/bass-and-drums.seq',import.meta.url),'utf8');
    // Queue the real Play batches without sleeping for the score duration.
    // The audio clock below still renders every frame in 128-frame blocks.
    const callbacks=[];
    t.mock.method(globalThis,'setTimeout',fn=>callbacks.push(fn));
    for(const rate of [44100,48000]){
      globalThis.sampleRate=rate;
      globalThis.currentFrame=0;
      const audio=new Processor();
      const port={postMessage:data=>audio.port.onmessage({data})};
      const clock=sequenceClock({sampleRate:rate,get currentTime(){return currentFrame/rate;}});
      const pause=paused=>port.postMessage({auditionPaused:paused,sequenceShift:clock.pause(paused)});
      let epoch=0,bank,rendered=0;
      const api=createSequenceApi({
        prepare(rom){
          if(rom!==bank)port.postMessage({rom,epoch:++epoch});
          bank=rom;
        },
        write(_,commands,ticket,loops,retries,ms){
          const at=clock.frame(ms);
          if(commands.length || loops)postSequence(port,{commands,ticket,loops,retries},at);
        },
        stop(ms){
          endOkiSequence(port,clock.frame(ms),Number.isFinite(ms)?epoch:++epoch);
          clock.reset();
        },error:assert.fail
      });
      const song=api.sequence.create(source,{okiMode:'driver'});
      const starts=[];
      const start=audio.chip.startVoice.bind(audio.chip);
      audio.chip.startVoice=(...args)=>{
        starts.push(audio.chip.phase);
        start(...args);
      };
      const phase=f=>(f*1000000%(132*rate))/(132*rate);
      const check=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-9,
        rate+' Hz: '+actual+' vs '+expected);
      function block(){
        const left=new Float32Array(128);
        audio.process([],[[left,new Float32Array(128)]]);
        globalThis.currentFrame+=128;
        return left;
      }
      async function play(interrupt){
        const origin=rendered;
        starts.length=0;
        await song.play();
        for(let n=0;callbacks.length && n<1000;n++)callbacks.shift()();
        assert.equal(song.getState().status,'ended');
        const pcm=new Float32Array(Math.ceil(4.2*rate/128)*128);
        for(let i=0;i<pcm.length;i+=128){
          if(interrupt && i===4096){
            pause(true);
            for(let j=0;j<37;j++)assert.ok(!block().some(Boolean));
            check(audio.chip.phase,phase(rendered));
            pause(false);
          }
          pcm.set(block(),i);
          rendered+=128;
        }
        assert.equal(starts.length,8);
        // Even without host feedback the previous kick has long since expired.
        const lead=Math.round(rate*0.05);
        starts.forEach((p,i)=>{
          const at=origin+lead+Math.round(i*0.512*rate);
          check(p,phase(at));
        });
        check(audio.chip.phase,phase(rendered));
        assert.ok(pcm.some(Boolean));
        return pcm;
      }
      const baseline=await play(false);
      // A scheduled END leaves the dedicated node running in silence.
      block();
      rendered+=128;
      check(audio.chip.phase,phase(rendered));
      song.stop();
      assert.equal(audio.chip.phase,0);
      rendered=0;
      assert.deepEqual(await play(true),baseline);
      // Stop resets at receipt, not at the next Play. Reuse the same bank
      // after one silent quantum and check the resulting nonzero offset.
      song.stop();
      block();
      rendered=128;
      await play(false);
      port.postMessage({rom:bank.slice(),epoch:++epoch});
      assert.equal(audio.chip.phase,0);
      messages.length=0;
    }
    globalThis.currentFrame=0;
    globalThis.sampleRate=48000;
  });
  await t.test('a pending drum follows the shared shift even when the render pause differs',()=>{
    const rom=new Uint8Array(0x40000);
    rom.set([0,16,0,0,16,62],8);
    for(const skew of [-256,0,128]){
      const audio=new Processor();
      const send=data=>audio.port.onmessage({data});
      const render=n=>{
        audio.process([],[[new Float32Array(n),new Float32Array(n)]]);
        globalThis.currentFrame+=n;
      };
      globalThis.currentFrame=0;
      send({rom,epoch:1});
      send({sequenceFrame:640,batch:{commands:[129,16]}});
      render(128);
      send({auditionPaused:true});
      const phase=audio.chip.phase;
      render(8704);
      assert.equal(audio.chip.phase,phase);
      assert.equal(audio.chip.readStatus()&15,0);
      send({auditionPaused:false,sequenceShift:8704+skew});
      render(512+skew);
      assert.equal(audio.chip.readStatus()&15,0);
      render(1);
      assert.equal(audio.chip.readStatus()&15,1);
      assert.equal(audio.sequence.pending.length,0);
      messages.length=0;
    }
    globalThis.currentFrame=0;
  });
  await t.test('a queued END keeps effect restarts alive and a following stop cannot be overtaken',async()=>{
    for(const version of ['2.00','4.25'])for(const voices of [[1],[4,3,2,1]])for(const interrupt of ['none','resume','stop']){
      globalThis.currentFrame=0;
      const audio=new Processor(),rom=new Uint8Array(0x40000),bytes=[];
      for(const v of voices)rom.set([0,16,0,0,16,10],8*v);
      // 400 bytes lasts beyond the scheduled 48 ms END at 48 kHz.
      if(interrupt!=='none')rom.set([0,32,0,0,33,143],8*5);
      const original=audio.chip.command.bind(audio.chip);
      audio.chip.command=byte=>{bytes.push(byte);original(byte);};
      const port={postMessage:data=>audio.port.onmessage({data})};
      const frame=ms=>Number.isFinite(ms)?ms*48:undefined;
      const render=(blocks=64)=>{
        for(let i=0;i<blocks;i++){
          audio.process([],[[new Float32Array(128),new Float32Array(128)]]);
          globalThis.currentFrame+=128;
        }
      };
      const api=createSequenceApi({
        prepare:()=>port.postMessage({rom,epoch:1}),
        write:(_,commands,ticket,loops,retries,ms)=>postSequence(port,{commands,ticket,loops,retries},frame(ms)),
        stop:ms=>endOkiSequence(port,frame(ms),2),error:assert.fail
      });
      const song=api.sequence.create('TRACK FM1\nTEMPO 256\nREST 1\nEND',{version,okiMode:'driver',sampleBank:rom});
      await song.play();
      for(const v of voices)song.effect(v,v,{loop:true,attenuation:0});
      if(interrupt!=='none')song.effect(1,5,{priority:10});
      for(let i=0;i<100 && !song.getState().ended;i++)await new Promise(resolve=>setTimeout(resolve,5));
      assert.equal(song.getState().status,'ended');
      if(interrupt!=='none'){
        assert.ok(bytes.includes(133));
        bytes.length=0;
        render(24);
        assert.ok(audio.chip.readStatus()&1);
        assert.ok(!bytes.includes(129));
        bytes.length=0; // The 4.25 driver already retried the one-shot.
        if(interrupt==='stop'){
          song.stopEffects();
          render(128);
          assert.deepEqual(bytes,voices.length===1?[8]:version==='2.00'?[8,16,32,64]:[120]);
          assert.equal(audio.chip.readStatus()&15,0);
          assert.equal(api.active,false);
          messages.length=0;
          continue;
        }
        render(32);
        assert.ok(bytes.includes(129));
        assert.ok(!bytes.includes(133));
      }
      render();
      bytes.length=0;
      render();
      for(const v of voices)assert.ok(bytes.includes(128+v));
      if(voices.length===4){
        song.stopEffects(2);
        bytes.length=0;
        render();
        assert.equal(bytes[0],16);
        assert.ok(!bytes.includes(130));
        for(const v of [1,3,4])assert.ok(bytes.includes(128+v));
      }
      song.stopEffects();
      bytes.length=0;
      render();
      assert.deepEqual(bytes,voices.length===1?[8]:version==='2.00'?[8,32,64]:[104]);
      assert.equal(audio.chip.readStatus()&15,0);
      messages.length=0;
    }
    globalThis.currentFrame=0;
  });
  await t.test('a stop in the restart quantum cancels only the writes still pending',()=>{
    for(const Slots of [OkiSlots200,OkiSlots425])for(const phase of Slots===OkiSlots200?['before','after']:['before','during','after']){
      const audio=new Processor(),slots=new Slots(),bytes=[];
      const port={postMessage:data=>audio.port.onmessage({data})};
      const rom=new Uint8Array(0x40000);
      rom.set([0,16,0,0,16,127],8);
      port.postMessage({rom,epoch:1});
      slots.effect(1,1,{priority:1,loop:true});
      slots.effect(1,2,{priority:10});
      // Model the first idle scan after the one-shot has finished.
      const loops=slots.loopPairs(null);
      audio.setLoops(loops);
      audio.cooldown=0;
      audio.untilPoll=256;
      audio.scheduleScan();
      const first=audio.scan[0].delay, last=audio.scan.at(-1).delay;
      const at=phase==='before'?first-1:phase==='during'?first+1:last+1;
      if(phase==='during')assert.ok(at<last);
      assert.ok(at>0 && at<128);
      const original=audio.chip.command.bind(audio.chip);
      audio.chip.command=byte=>{bytes.push(byte);original(byte);};
      postSequence(port,{commands:slots.stop(),loops:[],groupStop:true},currentFrame+at);
      for(let block=0;block<8;block++){
        audio.process([],[[new Float32Array(128),new Float32Array(128)]]);
        globalThis.currentFrame+=128;
      }
      assert.deepEqual(bytes,phase==='before'?[8]:[...loops[0].commands,8]);
      assert.equal(audio.chip.readStatus()&15,0);
    }
    globalThis.currentFrame=0;
    messages.length=0;
  });
  await t.test('SF2CE group stop waits for timer reads and overloaded FM scans',()=>{
    // FM count, returning voice, FM tracks preceding it, measured stop clock.
    for(const rate of [44100,48000])for(const [tracks,voice,before,stop] of [
      [3,4,3,44852],[4,4,4,45293],[8,3,4,68647]
    ]){
      globalThis.sampleRate=rate;
      globalThis.currentFrame=0;
      const audio=new Processor(),slots=new OkiSlots425(),writes=[];
      const send=data=>audio.port.onmessage({data});
      const rom=new Uint8Array(0x40000);
      rom.set([0,16,0,0,16,62],8);
      send({rom,epoch:1});
      slots.effect(voice,1,{loop:true});
      const groups=slots.loopPairs(null);
      groups[0].music={tick:1,update:before*7235,retry:tracks>before?7235-38:0,
        scan:{ordinary:tracks*38,update:tracks*7235}};
      audio.setLoops(groups);
      audio.loopPhase=3;
      audio.cooldown=0;
      audio.scheduleScan();
      audio.untilPoll=audio.pollFrames;
      const [,retry]=audio.scan;
      const original=audio.chip.command.bind(audio.chip);
      audio.chip.command=byte=>{writes.push([currentFrame+1,byte]);original(byte);};
      send({sequenceFrame:retry.delay-1,batch:{commands:slots.stop(),loops:[],groupStop:true}});
      const end=Math.round(stop*rate/3579545);
      const output=[[new Float32Array(1),new Float32Array(1)]];
      for(;currentFrame<end+32;globalThis.currentFrame++)audio.process([],output);
      assert.deepEqual(writes.map(w=>w[1]),[129,8<<voice,129,8<<voice,4<<voice]);
      assert.ok(Math.abs(writes.at(-1)[0]-end)<=1);
      messages.length=0;
    }
    globalThis.currentFrame=0;
    globalThis.sampleRate=48000;
  });
  await t.test('a latched SF2CE stop delays subsequent pairs once during a dense scan',()=>{
    // MAME polls 100–103. Each prior interval ends with all effects still owned.
    for(const rate of [44100,48000])for(const [tracks,idle,request,times,stop,attackInterval,...recovery] of [
      [3,15,9020,[1092,9046,18159,26113,27306,28595,29788,30507],33069],
      [3,15,30366,[1092,9046,18044,25998,27191,28480,29673,30392],46541],
      [8,9,9020,[1092,9046,51127,59651],69448],
      [3,15,1665,[934,1691,2922,3679,4872,5591,6784,7503],17201,29340],
      [4,10,3185,[2454,3211,6571,7290],9852,36575],
      [6,5,5743,[934,1691,4442,5769],23628,51615],
      [8,15,1665,[934,1691,2922,3679,5595,6352,7583,8340],10940,66655],
      [8,15,8199,[934,1691,2922,3679,5480,6237,7468,8225],24792,66655],
      [5,15,8123,[934,1691,2922,3679,4910,6237,7430,8149],27233,44380,6527],
      [8,15,1665,[934,1691,2922,3679,4910,5667,6898,7655],17581,66655,7211],
      [4,15,1665,[934,1691,2922,3679,4910,5629,7507,8226],10788,36575,7059,6489],
      [7,5,5173,[934,1691,4442,5199],20402,59420,6603,7173],
      [8,15,8199,[934,1691,2922,3679,5480,6237,7468,8225],22509,66655,7211,6641]
    ]){
      globalThis.sampleRate=rate;
      globalThis.currentFrame=0;
      const audio=new Processor(),slots=new OkiSlots425(),writes=[];
      const send=data=>audio.port.onmessage({data});
      const rom=new Uint8Array(0x40000);
      rom.set([0,16,0,0,23,255],8);
      send({rom,epoch:1});
      for(let i=0;i<4;i++){
        slots.effect(i+1,1,{loop:true});
        if(!(idle&(1<<i)))send({commands:[129,16<<i]});
      }
      slots.loopTick=24;
      for(let i=0;i<tracks;i++)slots.loopFm.set(i,7235);
      const score={loopTracks425:()=>({fm:(1<<tracks)-1,oki:0}),
        effectTrackCount:v=>Number(2*(v-1)<tracks)};
      audio.setLoops(slots.loopPairs(score));
      audio.loopPhase=3;
      for(const interval of [attackInterval,...recovery]){
        if(!interval)break;
        audio.cooldown=15;
        audio.scheduleScan();
        assert.equal(Math.round(audio.pollFrames*3579545/rate),interval);
      }
      if(recovery.length){
        // Tick 25 releases the FM notes. Its cost can delay group dispatch.
        slots.loopTick=25;
        for(let i=0;i<tracks;i++)slots.loopFm.set(i,563);
        audio.setLoops(slots.loopPairs(score,null,true));
      }
      audio.cooldown=0;
      audio.scheduleScan();
      audio.untilPoll=audio.pollFrames;
      const original=audio.chip.command.bind(audio.chip);
      audio.chip.command=byte=>{writes.push([currentFrame+1,byte]);original(byte);};
      const frame=t=>Math.round(t*rate/3579545);
      send({sequenceFrame:frame(request),batch:{commands:slots.stop(),loops:[],groupStop:true}});
      const output=[[new Float32Array(1),new Float32Array(1)]];
      for(;currentFrame<frame(stop)+32;globalThis.currentFrame++)audio.process([],output);
      const triggers=[16,32,64,128].filter(v=>idle&(v>>4)).flatMap(v=>[v,v]);
      const expected=times.flatMap((t,i)=>[[frame(t),129],[frame(t),triggers[i]]]);
      assert.deepEqual(writes.slice(0,-1),expected);
      assert.equal(writes.at(-1)[1],120);
      assert.ok(Math.abs(writes.at(-1)[0]-frame(stop))<=1);
      messages.length=0;
    }
    globalThis.currentFrame=0;
    globalThis.sampleRate=48000;
  });
  await t.test('a one-shot during a dense scan preserves pending starts and respects loop priority',()=>{
    for(const rate of [44100,48000])for(const priority of [2,3,10])
    for(const [tracks,times,stopAt,retryAt,...prior] of [
      [3,[1092,9046,18159,26113,27306,28595,29788,30507],37620,38499],
      [8,[934,1691,2922,3679,5595,6352,7583,8340],15605,16522,66655],
      [8,[934,1691,2922,3679,4910,5667,6898,7655],26124,27566,66655,7211],
      [4,[934,1691,2922,3679,4910,5629,7507,8226],17635,18514,36575,7059,6489],
      [8,[1092,9648,18108,26779,35809,43795,52825,60811],75875,77362,
        70407,7211,6641,7211,11569,6641,7211,6641]
    ]){
      globalThis.sampleRate=rate;
      globalThis.currentFrame=0;
      const audio=new Processor(),slots=new OkiSlots425(),writes=[];
      const send=data=>audio.port.onmessage({data});
      const rom=new Uint8Array(0x40000);
      rom.set([0,16,0,0,23,255],8);
      rom.set([0,24,0,0,24,62],16);
      send({rom,epoch:1});
      for(let voice=1;voice<=4;voice++)slots.effect(voice,1,{loop:true,priority:3});
      slots.loopTick=24;
      for(let i=0;i<tracks;i++)slots.loopFm.set(i,prior.length===8 ? 7267+437 : 7235);
      const score={loopTracks425:()=>({fm:(1<<tracks)-1,oki:0}),effectTrackCount:v=>Number(2*(v-1)<tracks)};
      audio.setLoops(slots.loopPairs(score));
      audio.loopPhase=3;
      for(const [step,interval] of prior.entries()){
        audio.cooldown=15;
        audio.scheduleScan();
        assert.equal(Math.round(audio.pollFrames*3579545/rate),interval);
        if(step===0 || step===4){
          slots.loopTick++;
          for(let i=0;i<tracks;i++)slots.loopFm.set(i,step===0 ? 563 : 7267);
          audio.setLoops(slots.loopPairs(score,null,true));
        }
      }
      audio.cooldown=0;
      audio.scheduleScan();
      audio.untilPoll=audio.pollFrames;
      const original=audio.chip.command.bind(audio.chip);
      audio.chip.command=byte=>{writes.push([currentFrame+1,byte]);original(byte);};
      const frame=t=>Math.round(t*rate/3579545);
      const oneShot=slots.oneShotRequest(4,2,{priority});
      const commands=slots.effect(4,2,{priority});
      send({sequenceFrame:frame(times[1]-26),batch:{commands,oneShot,loops:slots.loopPairs(score)}});
      const output=[[new Float32Array(1),new Float32Array(1)]];
      for(;currentFrame<frame(175000);globalThis.currentFrame++)audio.process([],output);
      const expected=times
        .flatMap((t,i)=>[[frame(t),129],[frame(t),16<<(i>>1)]]);
      if(priority>=3){
        const offset=priority===3?56:0;
        const stop=stopAt+offset;
        expected.push([frame(stop),64]);
        for(const t of [stop+160,retryAt+offset])expected.push([frame(t),130],[frame(t),128]);
      }
      assert.deepEqual(writes.slice(0,expected.length),expected);
      assert.deepEqual(writes.slice(expected.length).map(w=>w[1]),priority===10?[129,128,129,128]:[]);
      messages.length=0;
    }
    globalThis.currentFrame=0;
    globalThis.sampleRate=48000;
  });
  await t.test('two latched effects share or cross a dispatch poll during a four-slot return',()=>{
    for(const rate of [44100,48000])for(const [at,voice,priority,starts] of [
      [9020,1,2,[]],
      [9020,1,9,[[3,1,33018]]],
      [9020,4,2,[]],
      [9020,4,3,[[3,4,37676]]],
      [9020,4,9,[[3,4,37620]]],
      [26087,1,11,[[3,1,34350],[2,4,39120]]],
      [26087,4,9,[[2,4,38804]]],
      [26087,4,10,[[3,4,38952]]],
      [28569,4,10,[[2,4,37620],[3,4,52748]]],
      [28569,1,10,[[2,4,37620],[3,1,48146]]]
    ]){
      globalThis.sampleRate=rate;
      globalThis.currentFrame=0;
      const audio=new Processor(),slots=new OkiSlots425(),writes=[];
      const send=data=>audio.port.onmessage({data});
      const rom=new Uint8Array(0x40000);
      for(let i=1;i<=3;i++)rom.set([0,16,0,0,23,255],8*i);
      send({rom,epoch:1});
      for(let v=1;v<=4;v++)slots.effect(v,1,{loop:true,priority:3});
      slots.loopTick=24;
      for(let i=0;i<3;i++)slots.loopFm.set(i,7235);
      const score={loopTracks425:()=>({fm:7,oki:0}),effectTrackCount:v=>Number(v<=2)};
      audio.setLoops(slots.loopPairs(score));
      audio.loopPhase=3;
      audio.cooldown=0;
      audio.scheduleScan();
      audio.untilPoll=audio.pollFrames;
      const original=audio.chip.command.bind(audio.chip);
      audio.chip.command=byte=>{writes.push([currentFrame+1,byte]);original(byte);};
      const frame=t=>Math.round(t*rate/3579545);
      for(const [time,v,id,level] of [[at===9020?1092:9020,4,2,10],[at,voice,3,priority]]){
        const oneShot=slots.oneShotRequest(v,id,{priority:level});
        const commands=slots.effect(v,id,{priority:level});
        send({sequenceFrame:frame(time),batch:{commands,oneShot,ticket:slots.sent(),loops:slots.loopPairs(score)}});
      }
      const output=[[new Float32Array(1),new Float32Array(1)]];
      for(;currentFrame<frame(60000);globalThis.currentFrame++)audio.process([],output);
      const times=[1092,9046,18159,26113,27306,...(at===26087?[28710,29903,30622]:[28595,29788,30507])];
      const expected=times.flatMap((t,i)=>[[frame(t),129],[frame(t),16<<(i>>1)]]);
      for(const [id,v,stop] of starts){
        expected.push([frame(stop),4<<v]);
        for(const t of [stop+160,stop+(v===1?917:879)])expected.push([frame(t),128+id],[frame(t),8<<v]);
      }
      assert.deepEqual(writes,expected);
      if(at===9020){
        const {ticket,local}=messages.find(m=>m.local?.overwrite);
        slots.poll(ticket,15,local.mask,local.resumed,local.overwrite);
        const v4=slots.slots[3];
        assert.equal(v4.active.phrase,voice===4 && priority>=3 ? 3 : 1);
        assert.equal(v4.priority,voice===4 ? Math.max(priority,3) : 3);
        assert.equal(v4.saved===null,voice===4 && priority===3);
        assert.equal(slots.loopPairs(score).length,audio.loops.length);
      }
      messages.length=0;
    }
    globalThis.currentFrame=0;
    globalThis.sampleRate=48000;
  });
  await t.test('eight FM tracks: paired and triple requests across all four returning slots',async()=>{
    const {execFileSync}=await import('node:child_process');
    const {fileURLToPath}=await import('node:url');
    const script=fileURLToPath(new URL('../../scripts/cps1_fade_probe.mjs',import.meta.url));
    const trials=JSON.parse(execFileSync(process.execPath,[script,'--loop-effect-burst']));
    const lengths=[61,62,63,64,65,66,67];
    const sweep=lengths.map(bytes=>JSON.parse(execFileSync(process.execPath,[script,'--loop-mixed-burst',String(bytes)])));
    const mixed=sweep[lengths.indexOf(63)];
    const cases=[...trials,...sweep.flat()];
    for(const group of sweep){
      assert.equal(group.length,180);
      for(const trial of group){
        if(trial.window==='111' && new Set(trial.targets).size===3 && trial.levels.join()==='10,9,11')
          for(const phase of [0.25,0.5,0.75])cases.push({...trial,phase});
      }
    }
    assert.equal(mixed.length,180);
    const winner=window=>mixed.find(t=>t.window===window && t.targets.join('')==='111' &&
      t.levels.join(',')==='10,11,9').writes.map(w=>[w.commands[1],w.times[0]]);
    assert.deepEqual(winner('111'),[[138,73107]]);
    assert.deepEqual(winner('21'),[[138,71931]]);
    assert.deepEqual(winner('12'),[[137,71931]]);
    assert.equal(trials.length,128);
    // Independent MAME anchors for reordered and superseded requests.
    const starts=order=>trials.find(t=>!t.early && t.targets.join('')===order)
      .writes.map(w=>[w.commands[1],...w.times]);
    assert.deepEqual(starts('312'),[[138,73411,73571,74328],[139,75255,75415,76172],[137,77099,77259,78016]]);
    assert.deepEqual(starts('414'),[[138,73567,73727,74484],[139,78451,78611,79368]]);
    assert.deepEqual(starts('111'),[[139,73255,73415,74172]]);
    const score={loopTracks425:()=>({fm:255,oki:0}),effectTrackCount:()=>1};
    for(const rate of [44100,48000])for(const {targets,early,priority,writes,pairs,window,levels,polls,returns,effectBytes,phase=0} of cases){
      globalThis.sampleRate=rate;
      globalThis.currentFrame=0;
      const audio=new Processor(),slots=new OkiSlots425(),actual=[];
      const send=data=>audio.port.onmessage({data});
      const rom=new Uint8Array(0x40000);
      for(let id=5;id<=11;id++)rom.set(window && id>=9 ? [0,16,0,0,16,effectBytes-1] : [0,16,0,0,23,255],8*id);
      send({rom,epoch:1});
      audio.chip.phase=phase;
      for(let v=1;v<=4;v++)slots.effect(v,4+v,{loop:true,priority:3});
      slots.loopTick=24;
      for(let i=0;i<8;i++)slots.loopFm.set(i,7235);
      audio.setLoops(slots.loopPairs(score));
      audio.loopPhase=3;
      audio.cooldown=0;
      audio.scheduleScan();
      audio.untilPoll=audio.pollFrames;
      const original=audio.chip.command.bind(audio.chip);
      audio.chip.command=byte=>{actual.push([currentFrame+1,byte]);original(byte);};
      const frame=t=>Math.round(t*rate/3579545);
      const scans=[];
      const scan=audio.scheduleScan.bind(audio);
      audio.scheduleScan=()=>{
        scans.push([currentFrame+1,audio.chip.readStatus()&15,audio.pollLate]);
        scan();
      };
      const times=early ? [1092,9020,9046] : window==='21' ? [1092,9020,26087] :
        window==='12' ? [9020,26087,26113] : [9020,26087,43724];
      targets.forEach((v,i)=>{
        const options={priority:levels?.[i] ?? (i===targets.length-1?priority:10)};
        const oneShot=slots.oneShotRequest(v,9+i,options);
        const commands=slots.effect(v,9+i,options);
        send({sequenceFrame:frame(times[i]),batch:{commands,oneShot,ticket:slots.sent(),loops:slots.loopPairs(score)}});
      });
      const output=[[new Float32Array(1),new Float32Array(1)]];
      for(;currentFrame<frame(83000);globalThis.currentFrame++)audio.process([],output);
      const expected=pairs.flatMap(([v,a,b])=>[a,b].flatMap(t=>[[frame(t),132+v],[frame(t),8<<v]]));
      for(const {commands,times:[stop,start,retry]} of writes){
        expected.push([frame(stop),commands[0]]);
        for(const t of [start,retry])expected.push([frame(t),commands[1]],[frame(t),commands[2]]);
      }
      assert.deepEqual(actual,expected,JSON.stringify({rate,targets,early,priority,window,levels}));
      if(window){
        if(window!=='111'){
          const {ticket,local}=messages.find(m=>m.ticket===slots.ticket && m.local?.overwrite);
          slots.poll(ticket,15,local.mask,local.resumed,local.overwrite);
        }
        const owners=[0,1,2,3].map(i=>[5+i,3]);
        const reads=window==='21' ? [1,2] : window==='12' ? [0,2] : [0,1,2];
        for(const i of reads){
          const slot=targets[i]-1;
          if(levels[i]>=owners[slot][1])owners[slot]=[9+i,levels[i]];
        }
        assert.deepEqual(slots.slots.map(s=>[s.active.phrase,s.priority]),owners);
        slots.loopTick=25;
        for(let i=0;i<8;i++)slots.loopFm.set(i,563);
        audio.setLoops(slots.loopPairs(score,null,true));
        actual.length=0;
        for(;currentFrame<frame(155000);globalThis.currentFrame++)audio.process([],output);
        assert.equal(scans.length,10);
        for(const [i,[at,status]] of scans.entries()){
          // A different idle mask at poll 109 changes the work before 110.
          if(i<9 || scans[8][1]===polls[9][1])assert.ok(Math.abs(at-frame(polls[i+1][0]))<=1);
          if(i<8)assert.equal(status,15);
        }
        // The native ADPCM clock is independent of the output frames.
        // Only allow a different idle decision within one chip tick
        // plus one output frame of the end of the effect.
        for(const {commands,times:[,start]} of writes){
          const bit=commands[0]>>3;
          const ticks=f=>Math.floor(phase+f*1e6/(132*rate));
          const elapsed=ticks(scans[8][0])-ticks(frame(start));
          assert.equal(Boolean(scans[8][1]&bit),elapsed<2*effectBytes);
          if((scans[8][1]^polls[9][1])&bit){
            const age=polls[9][0]-start;
            const tick=3579545*132/1e6;
            assert.ok(Math.abs(age-2*effectBytes*tick)<=tick+3579545/rate);
          }
        }
        const restored=[];
        for(const [at,status,late] of scans.slice(8)){
          // A late V4 return can cross another timer A service.
          const services=t=>Math.floor((late+t+395)/(14336-570));
          let earlier=0;
          for(let i=0;i<4;i++){
            if(status&(1<<i))continue;
            const start=934+1520*i+468*earlier++;
            for(const t of [start,start+757]){
              const when=at+frame(t+570*(services(t)-services(0)));
              restored.push([when,133+i],[when,16<<i]);
            }
          }
        }
        assert.equal(restored.length,returns.length*4);
        assert.deepEqual(actual,restored);
        assert.equal(audio.resumed,writes.reduce((mask,w)=>mask|(w.commands[0]>>3),0));
      }
      if(early){
        const {ticket,local}=messages.find(m=>m.ticket===slots.ticket && m.local?.overwrite);
        slots.poll(ticket,15,local.mask,local.resumed,local.overwrite);
        slots.slots.forEach(({active,saved},i)=>{
          const hit=i+1===targets[2] && priority>=3;
          assert.equal(active.phrase,hit?11:5+i);
          assert.equal(saved===null,hit && priority===3);
        });
      }
      messages.length=0;
    }
    globalThis.currentFrame=0;
    globalThis.sampleRate=48000;
  });
  await t.test('post-END group stop follows the latch boundary across SF2CE masks and scan phases',()=>{
    for(const rate of [44100,48000])for(const phase of [0,1])
      for(let mask=1;mask<16;mask++)for(let idle=1;idle<=mask;idle++)for(const request of [1,2,3,4,'complete','preLatch','postLatch']){
        const voice=typeof request==='number'?request:null;
        if((mask&idle)!==idle || (voice && !(idle&(1<<(voice-1)))))continue;
        globalThis.sampleRate=rate;
        globalThis.currentFrame=0;
        const audio=new Processor(),slots=new OkiSlots425(),writes=[];
        const send=data=>audio.port.onmessage({data});
        const rom=new Uint8Array(0x40000);
        rom.set([0,16,0,0,16,255],8);
        send({rom,epoch:1});
        for(let i=0;i<4;i++)if(mask&(1<<i)){
          slots.effect(i+1,1,{loop:true});
          if(!(idle&(1<<i)))send({commands:[129,16<<i]});
        }
        audio.setLoops(slots.loopPairs(null));
        audio.loopPhase=(phase+3)%4;
        audio.cooldown=0;
        audio.scheduleScan();
        audio.untilPoll=audio.pollFrames;
        const [first,retry]=audio.scan.filter(e=>e.group.voice===voice);
        const latchFrame=13870*rate/3579545;
        const at=voice?first.delay+1:request==='complete'?audio.scan.at(-1).delay+1:
          request==='preLatch'?Math.floor(latchFrame):Math.ceil(latchFrame);
        if(voice)assert.ok(at<retry.delay);
        const original=audio.chip.command.bind(audio.chip);
        audio.chip.command=byte=>{writes.push([currentFrame+1,byte]);original(byte);};
        send({sequenceFrame:at,batch:{commands:slots.stop(),loops:[],groupStop:true}});
        const end=Math.round((request==='postLatch'?30528:16192)*rate/3579545);
        const output=[[new Float32Array(1),new Float32Array(1)]];
        for(;currentFrame<end+16;globalThis.currentFrame++)audio.process([],output);
        const expected=[];
        let preceding=0;
        for(let v=1;v<=4;v++)if(idle&(1<<(v-1))){
          const {clocks,retry}=sf2ceLoopTiming({voice:v},preceding++,phase,mask,false);
          for(const time of [clocks,clocks+retry]){
            const frame=Math.round(time*rate/3579545);
            expected.push([frame,129],[frame,8<<v]);
          }
        }
        assert.deepEqual(writes,[...expected,[end,mask<<3]]);
        assert.equal(audio.chip.readStatus()&15,0);
        messages.length=0;
      }
    globalThis.currentFrame=0;
    globalThis.sampleRate=48000;
  });
  await t.test('scheduled END lets a one-shot finish, explicit Stop cuts it and cancels queued commands',()=>{
    const audio=new Processor(),rom=new Uint8Array(0x40000);
    rom.set([0,16,0,0,16,127],8);
    rom.fill(0x19,4096,4224);
    const port={postMessage:data=>audio.port.onmessage({data})};
    const render=()=>{
      const left=new Float32Array(128);
      audio.process([],[[left,new Float32Array(128)]]);
      globalThis.currentFrame+=128;
      return left;
    };
    port.postMessage({rom,epoch:1});
    port.postMessage({commands:[129,16],loops:[{voice:1,commands:[129,16]}]});
    endOkiSequence(port,64,1);
    render();
    assert.equal(audio.loopMask,0);
    assert.equal(audio.chip.readStatus()&15,1);
    assert.ok(render().some(v=>v!==0));
    for(let i=0;i<16;i++)render();
    assert.equal(audio.chip.readStatus()&15,0);
    port.postMessage({commands:[129,16]});
    postSequence(port,{commands:[129,32]},currentFrame+64);
    endOkiSequence(port,undefined,2);
    render();
    assert.equal(audio.chip.readStatus()&15,0);
    globalThis.currentFrame=0;
    messages.length=0;
  });
  await t.test('fade carry affects one complete update even across empty scans',()=>{
    for(const command of [0xf8,0xf9]){
      const audio=new Processor(), slots=new OkiSlots425();
      slots.effect(1,5,{loop:true});
      const groups=slots.loopPairs(null,{active:false,command},true,true);
      const group=groups[0], extra=command===0xf8 ? 340 : 341;
      assert.equal(sf2ceLoopTiming(group,0,0,1,true).clocks,934+extra);
      assert.equal(sf2ceScanClocks(group,0,1,0,true,20000),6463+111+extra);
      audio.setLoops(groups);
      audio.scheduleScan();
      assert.equal(group.fadeCarry,true);
      audio.loopPhase=3;
      audio.scheduleScan();
      assert.equal(sf2ceLoopTiming(group,0,0,1,false).clocks,1092);
      assert.equal(sf2ceScanClocks(group,0,1,0,false,20000),6463+111+158);
    }
  });
  await t.test('live timing bursts are bounded and cannot replay replaced commands',()=>{
    const audio=new Processor();
    const update=(tick,revision=1)=>audio.setLoops([{voice:1,revision,liveTick:true,
      commands:[128+revision,16,128+revision,16],music:{tick,ordinary:0,update:0,waiting:0,
        retry:tick*100,retryWait:0,scan:{ordinary:38,update:376,waiting:376}}}]);
    function consume(tick){
      audio.scan=[];
      audio.cooldown=0;
      audio.loopPhase=3;
      audio.scheduleScan();
      assert.equal(audio.lastLoopTick,tick);
      assert.equal(audio.scan[1].delay,Math.round((1092+719+tick*100)*48000/3579545));
    }
    for(const tick of [1,2,3,4,4,5])update(tick);
    for(const tick of [2,3,4,5])consume(tick);
    update(6);
    update(7,2);
    consume(7);
    assert.equal(audio.scan[0].group.commands[0],130);
    update(8,2);
    audio.setLoops([]);
    assert.equal(audio.pendingTicks.length,0);
    assert.equal(audio.scan.length,0);
  });
  await t.test('FM1 delays V1 retry or V2 trigger once per music tick',async()=>{
    for(const [voice,start,gap] of [[1,1092,7954],[2,9660,719]]) {
      const audio=new Processor();
      const api=createSequenceApi({
        prepare(){},stop(){},
        write(_,commands,ticket,loops,retries){
          if(loops)audio.port.onmessage({data:{commands,ticket,loops,retries}});
        }
      });
      const song=api.sequence.create({FM1:[['TEMPO',256],['INSTR',0],['VOL',127],['REST',1],
        ['NOTE',13,1],['NOTE',13,1],['NOTE',13,1],['END']]},{okiMode:'driver'});
      await song.step();
      song.effect(voice,11,{loop:true,priority:3});
      for(let i=1;i<=6;i++)await song.step();
      assert.equal(audio.loops[0].music.tick,6);
      audio.chip.readStatus=()=>0;
      const check=(clocks,retry)=>{
        audio.scan=[];
        audio.cooldown=0;
        audio.loopPhase=3;
        audio.scheduleScan();
        assert.deepEqual(audio.scan.map(e=>e.delay),
          [clocks,clocks+retry].map(c=>Math.round(48000*c/3579545)));
      };
      check(start,gap);
      if(voice===1)check(1092,1095);
      else check(2801,719);
      song.stop();
    }
  });
  await t.test('mixed FM1 + OKI1 delays an effect according to ownership, Stop and volume',async()=>{
    // [effect slot, volume, previous sample busy, trigger, retry gap]
    for(const [voice,volume,busy,start,gap] of [
      [1,8,0,1092,8686],[2,8,0,10772,719],[2,8,1,10816,719],[2,9,0,10468,719]
    ]){
      const audio=new Processor();
      const api=createSequenceApi({
        prepare(){},stop(){},
        write(_,commands,ticket,loops,retries){
          if(loops)audio.port.onmessage({data:{commands,ticket,loops,retries}});
        }
      });
      const track=(instrument,vol)=>[['TEMPO',256],['INSTR',instrument],['VOL',vol],['REST',1],
        ['NOTE',13,1],['NOTE',13,1],['NOTE',13,1],['END']];
      const song=api.sequence.create({FM1:track(0,127),OKI1:track(1,volume)},{okiMode:'driver'});
      await song.step();
      song.effect(voice,11,{loop:true,priority:3});
      for(let i=1;i<6;i++)await song.step();
      api.reportOki(audio.ticket,busy);
      await song.step();
      const [group]=audio.loops;
      assert.deepEqual(sf2ceLoopTiming(group,0,0,audio.loopMask,true),{clocks:start,retry:gap});
      assert.deepEqual(sf2ceLoopTiming(group,0,0,audio.loopMask,false),voice===1
        ? {clocks:1092,retry:1277} : {clocks:2983,retry:719});
      song.stop();
    }
  });
  await t.test('REST, Tie and simultaneous music slots charge the correct side of a loop trigger',async()=>{
    for(const [voice,start,retry] of [[1,1092,1307],[2,3013,1387],[3,5014,1451]]){
      let group;
      const api=createSequenceApi({
        prepare(){},stop(){},
        write(_,commands,ticket,loops){ if(loops?.length)group=loops[0]; }
      });
      const note=['NOTE',13,1],rest=['REST',1];
      const track=(event,tie=false)=>[['TEMPO',256],['INSTR',1],['VOL',8],
        ...(tie ? [['TOGGLE_TIE']] : []),rest,event,event,event,['END']];
      const song=api.sequence.create({OKI1:track(rest),OKI2:track(note,true),OKI3:track(note)},
        {okiMode:'driver'});
      await song.step();
      song.effect(voice,11,{loop:true,priority:3});
      for(let i=1;i<=6;i++)await song.step();
      assert.equal(group.music.tick,6);
      assert.deepEqual(sf2ceLoopTiming(group,0,0,1<<(voice-1),true),{clocks:start,retry});
      song.stop();
    }
  });
  await t.test('four OKI music tracks delay the poll past the end of a 63-byte effect',async t=>{
    t.after(()=>{globalThis.sampleRate=48000; messages.length=0;});
    for(const rate of [44100,48000])for(const voice of [1,2,3]){
      globalThis.sampleRate=rate;
      const audio=new Processor(), rom=new Uint8Array(0x40000);
      rom.set([0,16,0,0,16,17],8);
      rom.set([0,32,0,0,32,62],40);
      const api=createSequenceApi({
        prepare(){audio.port.onmessage({data:{epoch:1,rom}});},stop(){},
        write(_,commands,ticket,loops,retries){
          if(loops)audio.port.onmessage({data:{commands,ticket,loops,retries}});
        }
      });
      const track=(instrument,vol)=>[['TEMPO',256],['INSTR',instrument],['VOL',vol],['REST',1],
        ...Array(105).fill(['NOTE',13,1]),['END']];
      const song=api.sequence.create({FM7:track(0,127),OKI1:track(1,8),OKI2:track(1,8),
        OKI3:track(1,8),OKI4:track(1,8)},{okiMode:'driver',sampleBank:rom,
          okiInstrumentTable:Uint8Array.of(128,0,0,0,128,1,0,0)});
      for(let i=0;i<=15;i++)await song.step();
      song.effect(voice,5,{loop:true,priority:3});
      const starts=[];
      for(let poll=65;poll<=623;poll++){
        if(poll%4===0){
          api.reportOki(audio.ticket,audio.chip.readStatus()&15);
          await song.step();
        }
        const n=Math.ceil(audio.untilPoll);
        audio.renderTimed(0,n,new Float32Array(n),new Float32Array(n));
        if(audio.scan.some(e=>!e.retry))starts.push(poll);
      }
      assert.equal(starts.length,voice===1?116:111,rate+' Hz V'+voice);
      assert.equal(starts.filter((p,i)=>p-starts[i-1]===4).length,voice===1?22:0);
      song.stop();
    }
  });
  await t.test('an eight-track attack also shifts the following worklet trigger',async t=>{
    t.after(()=>{globalThis.sampleRate=48000; messages.length=0;});
    for(const rate of [44100,48000]){
      globalThis.sampleRate=rate;
      const audio=new Processor();
      const api=createSequenceApi({
        prepare(){},stop(){},
        write(_,commands,ticket,loops,retries){
          if(loops)audio.port.onmessage({data:{commands,ticket,loops,retries}});
        }
      });
      const tracks=Object.fromEntries(Array.from({length:8},(_,i)=>['FM'+(i+1),
        [['TEMPO',256],['INSTR',0],['VOL',127],['REST',1],['NOTE',13,1],['NOTE',13,1],['END']]]));
      const song=api.sequence.create(tracks,{okiMode:'driver'});
      await song.step();
      song.effect(4,11,{loop:true,priority:3});
      for(let i=1;i<=6;i++)await song.step();
      audio.chip.readStatus=()=>8;
      for(let i=0;i<4;i++)audio.scheduleScan();
      assert.equal(audio.pollFrames,rate*66322/3579545);
      audio.chip.readStatus=()=>0;
      audio.scheduleScan();
      assert.deepEqual(audio.scan.map(e=>e.delay),[5731,6488].map(c=>Math.round(rate*c/3579545)));
      assert.equal(audio.pollFrames,rate*7346/3579545);
      song.stop();
    }
  });
  await t.test('SF2CE fourth scan shifts both triggers even across busy scans and ticket updates',()=>{
    const audio=new Processor(), slots=new OkiSlots425();
    slots.effect(1,5,{loop:true,priority:2});
    audio.setLoops(slots.loopPairs());
    audio.scheduleScan(); // phase 2, cooldown
    audio.setLoops(slots.loopPairs());
    audio.scheduleScan(); // phase 3
    const frames=clocks=>Math.round(48000*clocks/3579545);
    assert.deepEqual(audio.scan.map(e=>e.delay),[934,1653].map(frames));
    audio.scan.length=0;
    audio.scheduleScan(); // phase 0
    assert.deepEqual(audio.scan.map(e=>e.delay),[1092,1811].map(frames));
    audio.scan.length=0;
    audio.chip.readStatus=()=>1;
    for(let i=0;i<3;i++)audio.scheduleScan();
    assert.equal(audio.scan.length,0);
    audio.chip.readStatus=()=>0;
    audio.scheduleScan();
    assert.deepEqual(audio.scan.map(e=>e.delay),[1092,1811].map(frames));
  });
  await t.test('SF2CE simultaneous handoffs follow slot order and cumulative poll delays',async t=>{
    t.after(()=>{globalThis.sampleRate=48000; messages.length=0;});
    for(const rate of [44100,48000])for(const mask of [1,5,10,15]){
      globalThis.sampleRate=rate;
      const audio=new Processor(), slots=new OkiSlots425();
      const rom=new Uint8Array(0x40000);
      for(let id=5;id<=9;id++)rom.set([0,id*16,0,0,id*16+4,0],id*8);
      audio.port.onmessage({data:{epoch:1,rom}});
      for(const v of [1,2,3,4])slots.effect(v,5,{loop:true,priority:2});
      for(const v of [4,3,2,1]){
        slots.effect(v,5+v,{priority:5});
        if(!(mask & (1<<(v-1))))audio.writeBatch([0x85+v,16<<(v-1)]);
      }
      audio.setLoops(slots.loopPairs());
      // Skip the initial cooldown poll, then let all idle voices return.
      audio.scheduleScan();
      assert.equal(audio.scan.length,0);
      audio.scheduleScan();
      const observed=[];
      let frame=0;
      const send=audio.sendLoopPair.bind(audio);
      audio.sendLoopPair=event=>{
        observed.push([event.group.voice,frame,event.retry]);
        send(event);
      };
      for(;frame<120;frame++)audio.renderTimed(0,1,new Float32Array(1),new Float32Array(1));
      const times={1:[[1,934]],5:[[1,934],[3,4290]],10:[[2,2378],[4,5734]],
        15:[[1,934],[2,2846],[3,4758],[4,6670]]};
      assert.deepEqual(observed,times[mask].flatMap(([v,clocks])=>[false,true].map(retry=>
        [v,Math.round((clocks+(retry?719:0))*rate/3579545)-1,retry])));
      assert.equal(audio.resumed,mask);
      for(let i=0;i<4;i++)assert.equal(audio.chip.voices[i].sample,mask&(1<<i)?5:6+i);
    }
  });
  await t.test('SF2CE keeps, defers or immediately starts a competing loop',async()=>{
    for(const priority of [0,1,2,4,5,6]){
      const audio=new Processor();
      const send=data=>audio.port.onmessage({data});
      const rom=new Uint8Array(0x40000);
      for(const id of [5,6,7])rom.set([0,id*16,0,0,id*16,63],8*id);
      const api=createSequenceApi({
        prepare:rom=>send({rom,epoch:1}),
        write(_,commands,ticket,loops,retries){send({commands,ticket,loops,retries});},
        stop:()=>send({epoch:2,commands:[120]})
      });
      const song=api.sequence.create({OKI1:[['REST',3],['END']]},{okiMode:'driver',sampleBank:rom});
      await song.step();
      song.effect(1,5,{priority:2,loop:true});
      song.effect(1,6,{priority:5});
      assert.equal(song.effect(1,7,{priority,loop:true}),priority>=5);
      assert.equal(audio.chip.voices[0].sample,priority>=5?7:6);
      const winner=priority>=2?7:5;
      assert.equal(song.getState().oki.slots[0].saved.phrase,winner);
      for(let n=0;n<10;n++)audio.process([],[[new Float32Array(128),new Float32Array(128)]]);
      assert.equal(audio.chip.voices[0].sample,winner);
      for(const {voices,ticket,local} of messages.splice(0)){
        if(voices)api.reportOki(ticket,voices.reduce((m,v,i)=>m|(v.playing<<i),0),local);
      }
      assert.equal(song.getState().oki.slots[0].priority,Math.max(2,priority));
      song.stop();
      messages.length=0;
    }
  });
  await t.test('SF2CE handoff retry follows the active track count even on a silent END',async()=>{
    const audio=new Processor();
    const rom=new Uint8Array(0x40000);
    rom.set([0,16,0,0,16,1],8);
    rom.set([0,32,0,0,32,1],16);
    const api=createSequenceApi({
      prepare(){},stop(){},
      write(_,commands,ticket,loops,retries){
        if(loops)audio.port.onmessage({data:{commands,ticket,loops,retries}});
      }
    });
    const song=api.sequence.create({
      OKI1:[['TEMPO',256],['REST',1],['END']],
      OKI2:[['REST',3],['END']]
    },{okiMode:'driver',sampleBank:rom});
    await song.step();
    song.effect(1,1,{priority:2,loop:true});
    song.effect(1,2,{priority:5});
    assert.equal(audio.loops[0].handoff,true);
    function check(clocks){
      assert.equal(audio.loops[0].retryClocks,clocks);
      audio.cooldown=0;
      audio.scan=[];
      audio.scheduleScan();
      assert.equal(audio.scan[1].delay,Math.round(48000*(934+clocks)/3579545));
    }
    check(757);
    for(let i=0;i<3;i++)await song.step();
    check(719);
    song.stop();
  });
  await t.test('SF2CE retries start a second short phrase only after the first ended',async()=>{
    for(const fm of [0,1,2]){
      const audio=new Processor(), starts=[], batches=[];
      const send=data=>audio.port.onmessage({data});
      const rom=new Uint8Array(0x40000);
      rom.set([0,16,0,0,16,1],8);
      const api=createSequenceApi({
        prepare:rom=>send({rom,epoch:1}),
        write(_,commands,ticket,loops,retries){
          if(!commands.length)return;
          batches.push(retries);
          send({commands,ticket,loops,retries});
        },
        stop:()=>send({epoch:2,commands:[120]})
      });
      const notes=[['REST',1],['NOTE',13,1],['NOTE',14,1],['REST',1],['END']];
      const music=[['TEMPO',256],['INSTR',0],...notes];
      const tracks={OKI1:music,OKI2:music};
      if(fm)tracks['FM'+fm]=[['TEMPO',256],['INSTR',0],['OCTAVE',3],['GATE',192],...notes];
      const song=api.sequence.create(tracks,{okiMode:'driver',sampleBank:rom});
      let frame=0;
      const start=audio.chip.startVoice.bind(audio.chip);
      audio.chip.startVoice=(i,...args)=>{starts.push([frame,i]);start(i,...args);};
      const render=n=>{
        for(let i=0;i<n;i++){
          frame++;
          audio.process([],[[new Float32Array(1),new Float32Array(1)]]);
        }
      };
      for(let i=0;i<=3;i++)await song.step();
      assert.deepEqual(batches.at(-1),[{offset:2,clocks:fm===1?7783:582},{offset:4,clocks:fm===2?9064:1863},{offset:6,clocks:582}]);
      render(160);
      assert.deepEqual(starts,fm===1?[[0,0],[104,0],[129,1]]:[[0,0],[fm===2?129:33,1]]);
      for(let i=4;i<=6;i++)await song.step();
      // No busy report between steps, so both voices receive Stop.
      assert.deepEqual(batches.at(-1),[
        {offset:1,clocks:160},{offset:3,clocks:fm===1?8029:582},
        {offset:5,clocks:fm===2?9194:1747},{offset:6,clocks:160},{offset:8,clocks:582}
      ]);
      const beforeStop=starts.length;
      render(1);
      assert.equal(starts.length,beforeStop);
      if(!fm)song.stopEffects(1); // cancel V1 between Stop and restart
      render(199);
      const expected=fm===1?[[162,0],[270,0],[295,1]]:fm===2?[[162,0],[295,1]]:[[196,1]];
      assert.deepEqual(starts.slice(beforeStop),expected);
      assert.equal(audio.chip.readStatus()&15,0);
      assert.equal(starts.at(-1)[1],1);
      song.effect(1,1);
      assert.deepEqual(batches.at(-1),[{offset:fm?3:2,clocks:fm===1?795:757}]);
      assert.equal(audio.queued[0].delay,fm===1?11:10);
      song.stopEffects(1);
      assert.equal(audio.queued.length,0);
      song.stop();
    }
    messages.length=0;
  });
  await t.test('SF2CE skips absent and waiting OKI tracks at different speeds',async()=>{
    for(const [from,to,waiting,frame] of [[1,3,false,51],[2,4,true,53],[1,4,false,69],[1,4,true,73]]){
      const audio=new Processor();
      const send=data=>audio.port.onmessage({data});
      const rom=new Uint8Array(0x40000);
      rom.set([0,16,0,0,16,1],8);
      const api=createSequenceApi({
        prepare:rom=>send({rom,epoch:1}),
        write:(_,commands,ticket,loops,retries)=>send({commands,ticket,loops,retries}),
        stop:()=>send({epoch:2,commands:[120]})
      });
      const note=[['TEMPO',256],['INSTR',0],['REST',1],['NOTE',13,1],['REST',1],['END']];
      const tracks={['OKI'+from]:note,['OKI'+to]:note};
      if(waiting)for(let v=from+1;v<to;v++)tracks['OKI'+v]=[['REST',6],['END']];
      const song=api.sequence.create(tracks,{okiMode:'driver',sampleBank:rom});
      const render=n=>audio.process([],[[new Float32Array(n),new Float32Array(n)]]);
      for(let i=0;i<=3;i++)await song.step();
      assert.equal(audio.chip.readStatus()&15,1<<(from-1));
      render(frame-1);
      assert.equal(audio.chip.readStatus()&15,0);
      render(1);
      assert.equal(audio.chip.readStatus()&15,1<<(to-1));
      song.stop();
    }
    messages.length=0;
  });
  await t.test('SF2CE times a new REST, a tied note and an effect-owned middle slot',async()=>{
    for(const [kind,gap] of [['rest',3784],['tie',3864],['effect',4039]]){
      const batches=[];
      const rom=new Uint8Array(0x40000);
      rom.set([0,16,0,0,16,1],8);
      const api=createSequenceApi({
        prepare(){},stop(){},
        write(_,commands,ticket,loops,delays){if(commands.length)batches.push(delays);}
      });
      const notes=[['REST',1],['NOTE',13,1],['NOTE',14,1],['REST',1],['END']];
      const track=[['TEMPO',256],['INSTR',0],...notes];
      const middle=kind==='rest'?[['REST',1],['REST',1],['END']]:
        kind==='tie'?[['INSTR',0],['TOGGLE_TIE'],...notes]:track;
      const song=api.sequence.create({OKI1:track,OKI2:middle,OKI3:track},{okiMode:'driver',sampleBank:rom});
      await song.step();
      if(kind==='effect'){
        song.effect(4,1);
        assert.equal(batches.at(-1)[0].clocks,719);
        song.effect(2,1);
        assert.equal(batches.at(-1)[0].clocks,757);
      }
      for(let i=1;i<=(kind==='tie'?6:3);i++)await song.step();
      const transitions=batches.at(-1);
      // The second attack in the tie case also stops the busy destination.
      assert.deepEqual(transitions.map(d=>d.clocks),kind==='tie'?
        [160,582,gap-116,160,582]:[582,gap,582]);
      song.stop();
    }
  });
  await t.test('SF2CE combines setup, REST and Tie under effect ownership',async()=>{
    const rom=new Uint8Array(0x40000);
    rom.set([0,16,0,0,16,1],8);
    const batches=[];
    const api=createSequenceApi({
      prepare(){},stop(){},
      write(_,commands,ticket,loops,delays){if(commands.length)batches.push(delays);}
    });
    const notes=[['REST',1],['NOTE',13,1],['NOTE',14,1],['REST',1],['END']];
    const track=[['TEMPO',256],['INSTR',0],...notes];
    const song=api.sequence.create({
      OKI1:track,OKI2:[['INSTR',0],['TOGGLE_TIE'],...notes],
      OKI3:[['REST',1],['INSTR',0],['VOL',64],['REST',1],['REST',1],['END']],OKI4:track
    },{okiMode:'driver',sampleBank:rom});
    await song.step();
    song.effect(2,1);
    for(let i=1;i<=3;i++)await song.step();
    assert.equal(batches.at(-1)[1].clocks,5960+727+640);
    for(let i=4;i<=6;i++)await song.step();
    assert.equal(batches.at(-1)[2].clocks,5780);
    song.stop();
  });
  // Third OKI event offset after the first write in each MAME batch, measured in Z80 clocks.
  for(const [tempo,fmCount,expected,writer,gate=192] of [
    [256,8,[25770,26508,26508,25938,25938,25938,25938,25938,25938,25938,26508,26508]],
    [256,8,[25770,27402,26508,25938,27402,25938,27402,25938,25938,27402,25938,25938],'FM1'],
    [256,8,[25770,26508,25938,26508,26508,26508,26508,26508,25938,26508,25938,25938],'OKI1'],
    [256,8,[25734,25911,...Array(10).fill(25341)],null,0],
    [256,8,[25752,25929,...Array(10).fill(25359)],null,128],
    [256,8,[25824,...Array(11).fill(26562)],null,171],
    [255,8,[25236,...Array(11).fill(25413)],null,[1,63,87,127,169,172,201,254]],
    [224,7,[25200,25938,25938,26508,26508,25938,25938,25938,26508,25938,25938,25938]],
    [128,8,[25200,25938,26508,26508,25938,25938,25938,26508,25938,25938,25938,26508]]
  ]) await t.test('dense SF2CE attacks retain the polling remainder at TEMPO '+tempo+' GATE '+gate+(writer?' with changes on '+writer:''),async()=>{
    const rom=new Uint8Array(0x40000);
    rom.set([0,16,0,0,16,1],8);
    const audio=new Processor(), batches=[];
    let lastTicket;
    const send=data=>audio.port.onmessage({data});
    const api=createSequenceApi({
      prepare:rom=>send({rom,epoch:1}),
      write(_,commands,ticket,loops,retries){
        if(!commands.length)return;
        lastTicket=ticket;
        send({commands,ticket,loops,retries});
        const phase=retries[0].phase;
        const work=retries.slice(0,3).reduce((sum,r)=>sum+r.clocks,0);
        batches.push({phase,delay:audio.queued[0].delay,elapsed:sf2ceElapsed(work,commands,phase)});
      },
      stop:()=>send({epoch:2,commands:[120]})
    });
    const notes=[['REST',1],...Array.from({length:12},(_,i)=>['NOTE',13+i%3,1]),['REST',1],['NOTE',13,1],['END']];
    const tracks={};
    for(let i=1;i<=fmCount;i++)tracks['FM'+i]=[['TEMPO',tempo],['INSTR',0],['OCTAVE',3],['GATE',Array.isArray(gate)?gate[i-1]:gate],...notes];
    for(let i=1;i<=4;i++)tracks['OKI'+i]=[['TEMPO',tempo],['INSTR',0],...notes];
    if(writer){
      const changes=new Map([[2,128],[5,224],[7,224],[10,256]]);
      let attack=0;
      tracks[writer]=tracks[writer].flatMap(row=>{
        if(row[0]==='NOTE' && changes.has(++attack))return [['TEMPO',changes.get(attack)],row];
        return [row];
      });
    }
    const song=api.sequence.create(tracks,{okiMode:'driver',sampleBank:rom});
    for(let i=0;i<=42;i++){
      await song.step();
      if(lastTicket!==undefined){
        api.reportOki(lastTicket,0);
        lastTicket=undefined;
      }
    }
    if(tempo===256 && gate===192){
      assert.equal(batches[0].delay,Math.round(48000*(7783+570)/3579545));
      assert.ok(batches[1].phase<batches[0].phase);
    }
    // Twelve measured trigger offsets, then a REST breaks the cadence.
    assert.deepEqual(batches.slice(0,12).map(b=>b.elapsed),expected);
    assert.equal(batches[12].phase,undefined);
    song.stop();
    messages.length=0;
  });
  await t.test('timer service accumulates across the whole OKI batch',()=>{
    const audio=new Processor();
    audio.writeBatch([129,16,129,16,129,128,129,128],[
      {offset:2,clocks:7783},{offset:4,clocks:40534},{offset:6,clocks:7783}
    ]);
    const frames=clocks=>Math.round(48000*clocks/3579545);
    assert.deepEqual(audio.queued.map(e=>e.delay),
      [frames(7783),frames(48317+3*570),frames(56100+4*570)]);
  });
  await t.test('a sounding BGM voice stops immediately and restarts two frames later',async()=>{
    const audio=new Processor();
    const send=data=>audio.port.onmessage({data});
    const rom=new Uint8Array(0x40000);
    rom.set([0,16,0,0,23,255],8);
    const api=createSequenceApi({
      prepare:rom=>send({rom,epoch:1}),
      write:(_,commands,ticket,loops,retries)=>send({commands,ticket,loops,retries}),
      stop:()=>send({epoch:2,commands:[120]})
    });
    const track=[['TEMPO',256],['INSTR',0],['REST',1],['NOTE',13,1],['NOTE',14,1],['REST',1],['END']];
    const song=api.sequence.create({OKI1:track},{okiMode:'driver',sampleBank:rom});
    const render=n=>audio.process([],[[new Float32Array(n),new Float32Array(n)]]);
    const busy=()=>audio.chip.readStatus()&1;
    for(let i=0;i<=3;i++)await song.step();
    render(128);
    assert.equal(busy(),1);
    for(let i=4;i<=6;i++)await song.step();
    assert.equal(busy(),0);
    render(1);
    assert.equal(busy(),0);
    render(1);
    assert.equal(busy(),1);
    song.stop();
    messages.length=0;
  });
  await t.test('SF2CE skips the first idle scan and cancels an outstanding retry on stop',()=>{
    const audio=new Processor();
    const send=data=>audio.port.onmessage({data});
    const rom=new Uint8Array(0x40000);
    rom.set([0,16,0,0,16,1],8);
    const commands=[129,16,129,16];
    const loops=[{voice:1,revision:1,commands}];
    const writes=[];
    let frame=0;
    const original=audio.chip.command.bind(audio.chip);
    audio.chip.command=byte=>{writes.push([frame,byte]);original(byte);};
    const render=n=>{
      for(let i=0;i<n;i++){
        frame++;
        audio.process([],[[new Float32Array(1),new Float32Array(1)]]);
      }
    };
    send({epoch:1,rom});
    send({ticket:1,loops,commands});
    render(397);
    assert.equal(writes.length,4);
    render(11);
    assert.deepEqual(writes.slice(4),[[398,129],[398,16],[407,129],[407,16]]);
    render(374);
    assert.equal(writes.length,10);
    send({ticket:2,commands:[8],loops:[]});
    render(512);
    assert.equal(writes.length,11);
    assert.equal(audio.chip.readStatus()&15,0);
    messages.length=0;
  });
  const audio=new Processor();
  const send=data=>audio.port.onmessage({data});
  const writes=[];
  const api=createSequenceApi({
    prepare:rom=>send({rom,epoch:1}),
    write(_,commands,ticket,loops,retries){writes.push(commands);send({commands,ticket,loops,retries});},
    stop:()=>send({epoch:2,commands:[120]})
  });
  const rom=new Uint8Array(0x40000);
  rom.set([0,16,0,0,16,10],8);
  rom.set([0,16,0,0,16,40],16);
  const song=api.sequence.create({OKI1:[['REST',2],['END']]},
    {version:'2.00',okiMode:'driver',sampleBank:rom});
  const render=n=>{
    audio.process([],[[new Float32Array(n),new Float32Array(n)]]);
    globalThis.currentFrame+=n;
  };
  const flush=()=>{
    for(const {voices,ticket,local} of messages.splice(0)){
      if(voices)api.reportOki(ticket,voices.reduce((m,v,i)=>m|(v.playing<<i),0),local);
    }
  };
  await song.step();
  song.effect(1,1,{priority:2,loop:true});
  render(152); // idle poll just taken, trigger due three samples later
  assert.equal(audio.chip.voices[0].playing,false);
  flush();
  assert.equal(writes.length,1);
  send({auditionPaused:true});
  render(128);
  assert.equal(audio.chip.voices[0].playing,false);
  send({auditionPaused:false});
  render(3);
  assert.equal(audio.chip.voices[0].playing,true);
  for(let i=0;i<30;i++)render(128);
  flush();
  assert.equal(writes.length,1);
  assert.ok(song.getTrace().filter(r=>r.mnemonic==='Effect restart').length>10);
  song.effect(1,2,{priority:5});
  render(1024);
  // Audio resumes before any port messages reach the host.
  assert.equal(audio.chip.voices[0].sample,1);
  assert.equal(song.getState().oki.slots[0].priority,5);
  assert.equal(writes.length,2);
  // An unrelated ticket supersedes the first report.
  song.effect(4,1,{priority:3,loop:true});
  flush();
  assert.equal(writes.length,3);
  assert.equal(song.getState().oki.slots[0].priority,2);
  assert.equal(song.getState().oki.slots[0].active.phrase,1);
  // Replace the saved loop without interrupting a higher priority one-shot.
  song.effect(1,2,{priority:6});
  assert.equal(song.effect(1,1,{priority:4,loop:true,attenuation:5}),false);
  assert.deepEqual(writes.at(-1),[]);
  assert.equal(audio.chip.voices[0].sample,2);
  render(1024);
  assert.equal(audio.chip.voices[0].attenuation,5);
  flush();
  assert.equal(song.getState().oki.slots[0].priority,4);
  // Stop before a pending handoff and reject the old report.
  song.effect(1,2,{priority:7});
  render(1024);
  song.effect(1,2,{priority:8});
  song.stopEffects(1);
  render(2048);
  flush();
  assert.equal(audio.chip.voices[0].playing,false);
  assert.equal(song.getState().oki.effectMask,8);
  // A pending restart is cancelled even in the three-frame trigger gap.
  song.effect(4,2,{priority:8});
  for(let i=0;i<6 && !audio.scan.length;i++)render(Math.ceil(audio.untilPoll));
  assert.equal(audio.scan[0].group.voice,4);
  song.stopEffects(4);
  render(256);
  flush();
  assert.equal(audio.chip.readStatus()&15,0);
  assert.equal(song.getState().oki.effectMask,0);
  song.effect(1,2,{priority:6});
  assert.equal(song.effect(1,1,{priority:3,loop:true}),false);
  render(1024);
  assert.equal(audio.chip.voices[0].sample,1);
  flush();
  assert.equal(song.getState().oki.slots[0].priority,3);
  song.stop();
  render(2048);
  flush();
  assert.equal(audio.chip.readStatus()&15,0);
});

test('sequence clock retains spacing after late callbacks and shifts both ports on resume',()=>{
  const context={sampleRate:44100,currentTime:1};
  const clock=sequenceClock(context);
  const start=clock.frame(96);
  assert.equal(start,44100+2205);
  context.currentTime+=0.035;
  assert.equal(clock.frame(112)-start,706);
  assert.equal(clock.frame(128)-start,1411);
  clock.pause(true);
  context.currentTime+=1;
  assert.equal(clock.pause(false),44100);
  assert.equal(clock.frame(128)-start,44100+1411);
  clock.reset();
  assert.equal(clock.frame(undefined),undefined);
  assert.equal(clock.frame(0),Math.round(context.currentTime*44100)+2205);
});

test('same-frame batches stay ordered and a boundary belongs to the next render quantum',t=>{
  globalThis.currentFrame=128;
  t.after(()=>delete globalThis.currentFrame);
  const q=new SequenceQueue(),trace=[];
  const port={postMessage:data=>q.receive(data)};
  for(const [at,value] of [[120,'late'],[143,'a'],[143,'b'],[256,'end']])
    postSequence(port,value,at);
  const render=(start,n)=>trace.push([start,n]);
  q.render(0,128,value=>trace.push(value),render);
  assert.deepEqual(trace,['late',[0,15],'a','b',[15,113]]);
  globalThis.currentFrame=256;
  q.receive({auditionPaused:false,sequenceShift:10});
  q.render(0,128,value=>trace.push(value),render);
  assert.deepEqual(trace.slice(-3),[[0,10],'end',[10,118]]);
});

test('stop cancels future batches and a frozen step cannot overtake a live command',()=>{
  for(const stop of [{epoch:2,commands:[120]},{method:'allNotesOff'}]){
    const q=new SequenceQueue(),seen=[];
    q.receive({sequenceFrame:100,batch:'attack'});
    assert.equal(q.receive({commands:[8]}),true);
    assert.equal(q.receive(stop),false);
    assert.equal(q.pending.length,0);
    q.receive({sequenceFrame:200,batch:'next'});
    assert.equal(q.receive([],true,batch=>seen.push(batch)),false);
    assert.deepEqual(seen,['next']);
    assert.equal(q.pending.length,0);
  }
});

test('a stalled host shifts only unsent frames and preserves short gates',()=>{
  const context={sampleRate:48000,currentTime:0};
  const clock=sequenceClock(context);
  assert.equal(clock.planned(0),undefined);
  assert.equal(clock.frame(0),2400);
  context.currentTime=0.09;
  assert.equal(clock.planned(16),3168);
  const attack=clock.frame(16);
  assert.equal(attack,4320+256);
  context.currentTime+=0.002;
  assert.equal(clock.frame(16),attack);
  assert.equal(clock.frame(20),attack+192);
  assert.equal(clock.planned(32),attack+768);
  clock.pause(true);
  context.currentTime+=1;
  assert.equal(clock.pause(false),48000);
  assert.equal(clock.planned(32),attack+768+48000);
  clock.reset();
  assert.equal(clock.planned(0),undefined);
});

test('a stall after Resume extends only the gate whose attack was already queued',()=>{
  for(const sampleRate of [44100,48000])for(const stall of [90,320]){
    const context={sampleRate,currentTime:0};
    const clock=sequenceClock(context);
    const frames=ms=>Math.round(sampleRate*ms/1000);
    const first=clock.frame(0);
    clock.pause(true);
    context.currentTime=0.18;
    const attack=first+clock.pause(false);
    const original=clock.planned(176);
    context.currentTime+=stall/1000;
    const off=clock.frame(176);
    const shift=stall===90?0:frames(320)+256-frames(50)-frames(176);
    assert.equal(off-original,shift);
    assert.equal(off-attack,frames(176)+shift);
    const next=clock.frame(256);
    assert.equal(next-attack,frames(256)+shift);
    assert.ok(Math.abs(clock.frame(432)-next-frames(176))<=1);
  }
});

test('rest recovery keeps held channels, short gaps and deliberate pauses intact',()=>{
  const context={sampleRate:48000,currentTime:0};
  const clock=sequenceClock(context);
  const attack={register:8,value:120,fmRecoveryAllowed:true};
  const release={register:8,value:0};
  const origin=clock.frame(0,[{register:8,value:121}]);
  context.currentTime=0.32;
  const late=clock.frame(176,[release]);
  const debt=late-origin-176*48;
  assert.ok(debt>0);
  // CH2 is still held, even if the score has already ended that track.
  assert.equal(clock.frame(512,[attack]),origin+512*48+debt);
  const off=clock.frame(688,[release,{register:8,value:1}]);
  const partial=clock.frame(720,[attack]);
  assert.equal(partial-off,16*48);
  assert.equal(clock.frame(720,[attack]),partial);
  assert.equal(clock.frame(896,[release]),partial+176*48);
  clock.pause(true);
  context.currentTime+=1;
  assert.equal(clock.pause(false),48000);
  assert.equal(clock.frame(1152,[attack]),origin+48000+1152*48);
  clock.reset();
  assert.equal(clock.frame(0),Math.round(1.37*48000));
});

test('mixed drum attacks cannot recover through a held FM note',()=>{
  const context={sampleRate:48000,currentTime:0};
  const clock=sequenceClock(context);
  const start=clock.frame(0,[{register:8,value:121}]);
  context.currentTime=0.3;
  const late=clock.frame(176);
  assert.ok(late>start+176*48);
  assert.equal(clock.frame(512,[],true),late+(512-176)*48);
  // A release in this batch is not a gap before the batch.
  assert.equal(clock.frame(768,[{register:8,value:1}],true),late+(768-176)*48);
  assert.equal(clock.frame(1024,[],true),start+1024*48);
});

test('catch-up preserves queued glide frames across pause and releases the remaining gap',()=>{
  const context={sampleRate:48000,currentTime:0};
  const clock=sequenceClock(context);
  clock.frame(0);
  context.currentTime=0.3;
  const start=clock.frame(100,[{register:40,glide:[[62,48,true],[62,96]]},{register:8,value:120}]);
  clock.pause(true);
  context.currentTime=0.4;
  clock.pause(false);
  const next=clock.frame(180,[{register:8,value:120,fmRecoveryAllowed:true}]);
  assert.equal(next,start+4800+3*768);
});
