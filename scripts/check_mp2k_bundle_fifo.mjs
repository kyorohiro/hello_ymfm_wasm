// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,readFile,writeFile,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,resolve,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright';
import {checkPsgBundle,psgProbe} from './mp2k_bundle_psg_probe.mjs';
import {compileSong} from '../docs/synth-gba-mp2k/pcm-song.mjs';
import {outputModes} from '../docs/synth-gba-mp2k/instrument.mjs';
import {unzipSync} from '../docs/playground/vendor/fflate.js';

if (!process.argv[2]) throw Error('Pass the Native SDK mp2k-player executable path');
const player=resolve(process.argv[2]),root=fileURLToPath(new URL('../docs/',import.meta.url));
const folder=await mkdtemp(join(tmpdir(),'mp2k-browser-fifo-'));
const triggers=[5,9],updates=800;
// Run the actual shipped processor on its AudioWorklet thread. Tap FIFO A/B before
// host resampling, advancing exactly one driver update between scheduled triggers.
const probe=`
class FifoProbe extends Mp2kProcessor {
  constructor(options) {super();this.input=options.processorOptions;}
  process() {
    const {messages,triggers,depth,master,voices,updates,length}=this.input;
    const send=data=>this.port.onmessage({data});
    send({type:'rate',length});
    send({type:'reverb',depth});
    send({type:'pcmMaster',value:master});
    send({type:'voices',count:voices});
    send(messages[0]);
    const fifo=new Uint8Array(updates*2*length);
    for(let frame=0;frame<updates;frame++) {
      const i=triggers.indexOf(frame);
      if(i!==-1) send(messages[1+i]);
      const at=frame*2*length;
      this.chip.render(new Int8Array(fifo.buffer,at,length),new Int8Array(fifo.buffer,at+length,length));
    }
    this.port.postMessage({fifo},[fifo.buffer]);
    return false;
  }
}
registerProcessor('fifo-probe',FifoProbe);`;
const server=createServer(async(req,res)=>{
  try {
    const sub=new URL(req.url,'http://localhost').pathname.slice(1);
    const path=resolve(root,sub);
    if (!path.startsWith(resolve(root)+sep)) throw Error();
    let data=await readFile(path);
    if(sub==='synth-gba-mp2k/worklet.mjs') data=Buffer.concat([data,Buffer.from(probe+psgProbe)]);
    res.setHeader('Content-Type',path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':path.endsWith('.wasm')?'application/wasm':'application/javascript');
    res.end(data);
  } catch {res.writeHead(404).end();}
});
function captureFifo(page,params) {
  return page.evaluate(async params=>{
    const ctx=new OfflineAudioContext(1,128,48000);
    await ctx.audioWorklet.addModule('./worklet.mjs');
    const node=new AudioWorkletNode(ctx,'fifo-probe',{processorOptions:{...params,messages:window.scheduled}});
    node.connect(ctx.destination);
    const result=new Promise((resolve,reject)=>{
      node.onprocessorerror=()=>reject(Error('FIFO probe failed'));
      node.port.onmessage=({data})=>{if(data.fifo)resolve(data.fifo);};
    });
    await ctx.startRendering();
    const bytes=await result;
    let binary='';
    for(let i=0;i<bytes.length;i+=16384) binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return btoa(binary);
  },params);
}
let browser;
try {
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  browser=await chromium.launch({args:['--mute-audio']});
  const page=await browser.newPage();
  await page.route('https://**/*',route=>route.abort());
  await page.addInitScript(()=>{
    window.scheduled=[];
    const post=MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage=function(data,...args) {
      if(data?.type==='schedule') window.scheduled.push(structuredClone(data));
      return post.call(this,data,...args);
    };
  });
  await page.goto('http://127.0.0.1:'+server.address().port+'/synth-gba-mp2k/index.html');
  await page.click('#top-tabs [data-panel="mp2k"]');
  await page.click('button[data-panel="sequencer"]:visible');
  await checkFactoryGroove(page);
  await page.selectOption('#score-select','kick-hit.json');
  await page.getByText('Edit song JSON',{exact:true}).click();
  const effect=JSON.parse(await page.inputValue('#score-json'));
  effect.tracks[0].notes[0].priority=12;
  await page.fill('#score-json',JSON.stringify(effect));
  await page.click('#score-apply');
  await page.selectOption('#score-select','bass-and-hit.json');
  const lengths=await page.locator('#output-rate option').evaluateAll(options=>options.map(option=>Number(option.value)));
  assert.equal(new Set(lengths).size,12);
  // Keep the original gain/allocation matrix and add one paired arrangement at each rate.
  const cases=[true,false].flatMap(paired=>[1,2,12].map(voices=>({length:224,voices,paired,masters:[0,8,15]})));
  cases.push(...lengths.map(length=>({length,voices:8,paired:true,masters:[15],fixedKick:true})));
  let oneVoice;
  for(const {length,voices,paired,masters,fixedKick} of (process.argv.includes("--psg-only") ? [] : cases)) {
    if(fixedKick && length===lengths[0]) {
      await page.locator('#group-bank').evaluate(input=>{input.value='7';input.dispatchEvent(new Event('input'));});
      await page.locator('#use-program').evaluate(button=>button.click());
      await page.locator('#playback-rate').evaluate(select=>{select.value='fixed';select.dispatchEvent(new Event('change'));});
      await page.locator('#store-program').evaluate(button=>button.click());
    }
    await page.locator('#output-rate').evaluate((select,length)=>{
      select.value=String(length);select.dispatchEvent(new Event('change'));
    },length);
    await page.selectOption('#score-effect',paired?'kick-hit.json':'');
    await page.evaluate(()=>{window.scheduled=[];});
    await page.click('#score-play');
    if(paired) {
      await page.click('#score-trigger');
      await page.click('#score-trigger');
    }
    await page.waitForFunction(count=>window.scheduled.length===count,paired?3:1);
    await page.click('#score-stop');
    await page.locator('#voice-limit').evaluate((select,count)=>{
      select.value=String(count);select.dispatchEvent(new Event('change'));
    },voices);
    const starts=paired?triggers:[];
    const renderNative=()=>execFileSync(player,[folder,'--fifo',String(updates),...starts.map(String)],{maxBuffer:updates*2*length+65536});
    let previousPeak=0;
    for(const master of masters) {
      await page.locator('#pcm-master').evaluate((bar,value)=>{
        bar.value=value;bar.dispatchEvent(new Event('input'));
      },master);
      let dry;
      for(const depth of [0,64]) {
        await page.locator('#reverb-depth').evaluate((bar,value)=>{
          bar.value=value;bar.dispatchEvent(new Event('input'));
        },depth);
        const download=page.waitForEvent('download');
        await page.click('#project-menu summary');await page.click('#export-native');
        const files=unzipSync(await readFile(await (await download).path()));
        const manifestPath=paired?'players.json':'voice-group.json';
        const manifest=JSON.parse(new TextDecoder().decode(files[manifestPath]));
        for(const role of paired?['bgm/','effect/']:['']) {
          const group=JSON.parse(new TextDecoder().decode(files[role+'voice-group.json']));
          assert.equal(group.updateFrames,length);
          if(fixedKick) assert.equal(group.programs[0].playbackRate,role==='effect/'?'fixed':'pitched');
        }
        assert.equal(manifest.reverbDepth,depth);
        assert.equal(manifest.pcmMaster,master);
        assert.equal(manifest.pcmVoices,voices);
        if (!paired) await rm(join(folder,'players.json'),{force:true});
        for(const [path,data] of Object.entries(files)) {
          const dest=join(folder,path);
          await mkdir(dirname(dest),{recursive:true});await writeFile(dest,data);
        }
        const captured=await captureFifo(page,{depth,master,voices,triggers:starts,updates,length});
        const actual=Buffer.from(captured,'base64');
        const native=renderNative();
        assert.equal(native.length,actual.length);
        const first=native.findIndex((v,i)=>v!==actual[i]);
        assert.equal(first,-1,'Length '+length+', master '+master+', depth '+depth+', first differing update '+Math.floor(first/(2*length))+
          ', byte '+first+': Native '+native[first]+', browser '+actual[first]);
        assert.ok(actual.some(Boolean));
        if(depth===0) {
          dry=actual;
          const peak=new Int8Array(actual.buffer,actual.byteOffset,actual.length).reduce((max,x)=>Math.max(max,Math.abs(x)),0);
          assert.ok(peak>previousPeak,'dry FIFO peak should increase with PCM master');
          previousPeak=peak;
          delete manifest.reverbDepth;
          await writeFile(join(folder,manifestPath),JSON.stringify(manifest));
          assert.deepEqual(renderNative(),dry);
        }
        else {
          assert.notDeepEqual(actual,dry);
          const lastDry=dry.findLastIndex(v=>v!==0);
          const firstWet=actual.findIndex((v,i)=>v!==dry[i]);
          const firstEchoUpdate=Math.floor(firstWet/(2*length));
          assert.ok(firstEchoUpdate>=outputModes.get(length).shortDelay/length,'early echo at length '+length);
          if(fixedKick) console.log('First differing wet update at length '+length+': '+firstEchoUpdate);
          if(length===224) assert.ok(actual.subarray(lastDry+1).some(Boolean),'echo should outlast the dry release');
          assert.ok(!actual.subarray(-32*length*2).some(Boolean),'tail should settle to silence');
        }
        if(paired && depth===0 && master===15) {
          if(voices===1) oneVoice=actual;
          if(voices===2) {
            const start=triggers[0]*2*length,end=triggers[1]*2*length;
            assert.deepEqual(actual.subarray(0,start),oneVoice.subarray(0,start));
            assert.notDeepEqual(actual.subarray(start,end),oneVoice.subarray(start,end));
          }
        }
        if(voices===12) {
          delete manifest.pcmVoices;
          await writeFile(join(folder,manifestPath),JSON.stringify(manifest));
          assert.deepEqual(renderNative(),actual);
        }
        if(master===15) {
          delete manifest.pcmMaster;
          await writeFile(join(folder,manifestPath),JSON.stringify(manifest));
          assert.deepEqual(renderNative(),actual);
        }
        console.log((paired?'BGM + effect':'BGM only')+', length '+length+', voices '+voices+', master '+master+', depth '+depth+': '+native.length+' FIFO A/B bytes matched');
      }
    }
  }
  await checkLoopBundle(page);
  await checkLoopBundle(page,true);
  await checkOverlappingKeys(page);
  await checkBankSwitch(page);
  await checkStandalonePan(page);
  await checkInitialControls(page);
  await checkPsgBundle(page,join(folder,'psg-test'),player);
} finally {
  await browser?.close();server.close();await rm(folder,{recursive:true,force:true});
}

async function checkLoopBundle(page,multiBank=false) {
  const length=224;
  await page.locator('#output-rate').evaluate(select=>{select.value='224';select.dispatchEvent(new Event('change'));});
  await page.selectOption('#score-select','bass-and-hit.json');
  const phrase=(endTick,keys)=>({endTick,tracks:[{channel:0,bank:1,program:0,
    notes:keys.map(([tick,duration,note])=>({tick,duration,note}))}]});
  const song={version:1,bpm:117,ppq:24,patterns:{
    intro:phrase(7,[[0,6,36]]),chorus:phrase(13,[[0,5,48],[8,5,43]])
  },order:[{call:'intro'},{label:'again'},{call:'chorus'},{jump:'again'}]};
  if(multiBank) {
    // Leave program 0 in bank 7 at the end of each pass. The next pass
    // starts with bank 1's program 0. The first bass sustains under the hit.
    // Isolate the held voice from the effect's shared reverb tail.
    await page.locator('#reverb-depth').evaluate(bar=>{
      bar.value='0';bar.dispatchEvent(new Event('input'));
    });
    song.patterns.chorus=phrase(37,[[0,35,36],[26,4,60]]);
    song.patterns.chorus.tracks[0].changes=[{tick:26,control:'bank',value:7}];
  }
  const flat={...song,order:[{call:'intro'},{call:'chorus',repeat:3}]};
  const end=compileSong(flat,length).endFrame;
  const starts=multiBank?[12,62]:[12,31];
  let reference;
  // End just before the fourth pass; its first note shares the last release tick.
  for(const [name,score] of [['finite',flat],['loop',song]]) {
    await page.fill('#score-json',JSON.stringify(score));
    await page.click('#score-apply');
    await page.selectOption('#score-effect','kick-hit.json');
    await page.evaluate(()=>{window.scheduled=[];});
    await page.click('#score-play');await page.click('#score-trigger');await page.click('#score-trigger');
    await page.waitForFunction(()=>window.scheduled.length===3);
    await page.click('#score-stop');
    const download=page.waitForEvent('download');
    await page.click('#project-menu summary');await page.click('#export-native');
    const files=unzipSync(await readFile(await (await download).path()));
    const dir=join(folder,(multiBank?'banks-':'compare-')+name);
    for(const [path,data] of Object.entries(files)) {
      const dest=join(dir,path);await mkdir(dirname(dest),{recursive:true});await writeFile(dest,data);
    }
    const settings=JSON.parse(new TextDecoder().decode(files['players.json']));
    const manifest=JSON.parse(new TextDecoder().decode(files['bgm/voice-group.json']));
    if(name==='loop') assert.ok(manifest.loop.remainder>0 && manifest.loop.firstRow>0);
    const count=name==='loop'?4*end:end;
    const params={length,updates:count,depth:settings.reverbDepth,master:settings.pcmMaster,voices:settings.pcmVoices,triggers:starts};
    const web=Buffer.from(await captureFifo(page,params),'base64');
    const native=execFileSync(player,[dir,'--fifo',String(count),...starts.map(String)]);
    const difference=native.findIndex((byte,i)=>byte!==web[i]);
    assert.equal(native.length,web.length);
    assert.equal(difference,-1,name+' first different update '+Math.floor(difference/(2*length)));
    const solo=execFileSync(player,[dir,'--fifo',String(count)]);
    for(const start of starts) assert.notDeepEqual(native.subarray(start*2*length,(start+1)*2*length),
      solo.subarray(start*2*length,(start+1)*2*length),'audible effect at '+start);
    if(multiBank && name==='loop') {
      assert.deepEqual(manifest.sourcePrograms.map(p=>[p.bank,p.program,p.nativeProgram]),[[1,0,0],[7,0,1]]);
      assert.deepEqual(await renderPcmBundleWasm(files,count,starts),native);
      assert.deepEqual(await renderPcmBundleWasm(files,count,[]),solo);
      assert.deepEqual(Buffer.from(await captureFifo(page,{...params,triggers:[]}),'base64'),solo);
      // The second effect has ended; the original bass is still held, before
      // the BGM's next percussion note. It must retain its amplitude and phase.
      const offset=frame=>frame*2*length;
      for(const [first,last] of [[80,84],[101,104]]) { // held, then after bass key-up
        const tail=solo.subarray(offset(first),offset(last));
        assert.ok(tail.some(Boolean));
        assert.deepEqual(native.subarray(offset(first),offset(last)),tail);
      }
      console.log('Mixed-bank loop with and without effects: '+native.length+' FIFO bytes per case matched Browser/Native/WASM');
    }
    if(name==='finite') reference=native;
    else {
      assert.deepEqual(native.subarray(0,reference.length),reference);
      assert.ok(native.subarray(-4*2*length).some(Boolean));
      console.log('Fractional loop and two effect triggers: '+count+' updates matched; first '+end+' match three explicit passes');
    }
  }
}

async function checkOverlappingKeys(page) {
  const length=224,updates=48;
  await page.selectOption('#score-effect','');
  for(const [name,voices,firstDuration,secondDuration,priority] of [
    ['older first',2,12,20,10],['newer first',2,28,8,10],
    ['stolen',1,12,20,10],['rejected',1,28,8,1]
  ]) {
    const notes=[{tick:0,duration:firstDuration,note:60,velocity:72,priority:8},
      {tick:6,duration:secondDuration,note:60,velocity:120,priority}];
    await page.locator('#voice-limit').evaluate((select,value)=>{
      select.value=String(value);select.dispatchEvent(new Event('change'));
    },voices);
    await page.fill('#score-json',JSON.stringify({version:1,bpm:150,ppq:24,tracks:[{channel:0,program:0,notes}]}));
    await page.click('#score-apply');
    await page.evaluate(()=>{window.scheduled=[];});
    await page.click('#score-play');await page.waitForFunction(()=>window.scheduled.length===1);
    await page.click('#score-stop');
    const download=page.waitForEvent('download');
    await page.click('#project-menu summary');await page.click('#export-native');
    const files=unzipSync(await readFile(await (await download).path()));
    const dir=join(folder,'overlap');
    await mkdir(dir,{recursive:true});
    for(const [path,data] of Object.entries(files)) await writeFile(join(dir,path),data);
    const settings=JSON.parse(new TextDecoder().decode(files['voice-group.json']));
    assert.equal(settings.pcmVoices,voices);
    const params={length,updates,voices,depth:settings.reverbDepth,master:settings.pcmMaster,triggers:[]};
    const web=Buffer.from(await captureFifo(page,params),'base64');
    const render=()=>execFileSync(player,[dir,'--fifo',String(updates)]);
    const native=render();
    assert.deepEqual(native,web);
    // Drop the earlier key-up. After theft or a rejected attack, it must already
    // be a no-op; with two voices it must have an audible effect.
    const rows=[];
    let skipped=false;
    for(let pos=0;pos<files['score.bin'].length;pos+=12) {
      const row=files['score.bin'].subarray(pos,pos+12);
      if(!skipped && row[4]===19) {skipped=true;continue;}
      rows.push(row);
    }
    assert.ok(skipped);
    await writeFile(join(dir,'score.bin'),Buffer.concat(rows));
    const control=render();
    if(voices===1) assert.deepEqual(native,control);
    else assert.notDeepEqual(native,control);
    console.log('Overlapping C4 ('+name+'): '+native.length+' FIFO bytes matched');
  }
}

async function checkBankSwitch(page) {
  const length=224,updates=64,voices=4;
  await page.locator('#voice-limit').evaluate(select=>{
    select.value='4';select.dispatchEvent(new Event('change'));
  });
  const notes=[{tick:0,duration:32,note:36},{tick:8,duration:16,note:60},
    {tick:26,duration:12,note:43}];
  const changes=[{tick:8,control:'bank',value:7},{tick:26,control:'bank',value:1}];
  const track={channel:0,bank:1,program:0,notes,changes};
  await page.fill('#score-json',JSON.stringify({version:1,bpm:150,ppq:24,tracks:[track]}));
  await page.click('#score-apply');
  await page.evaluate(()=>{window.scheduled=[];});
  await page.click('#score-play');await page.waitForFunction(()=>window.scheduled.length===1);
  await page.click('#score-stop');
  const download=page.waitForEvent('download');
  await page.click('#project-menu summary');await page.click('#export-native');
  const files=unzipSync(await readFile(await (await download).path()));
  const dir=join(folder,'bank-switch');
  await mkdir(dir);
  for(const [name,data] of Object.entries(files)) await writeFile(join(dir,name),data);
  const settings=JSON.parse(new TextDecoder().decode(files['voice-group.json']));
  assert.deepEqual(settings.sourcePrograms.map(p=>[p.bank,p.program,p.nativeProgram]),[[1,0,0],[7,0,1]]);
  const web=Buffer.from(await captureFifo(page,{length,updates,voices,triggers:[],
    depth:settings.reverbDepth,master:settings.pcmMaster}),'base64');
  const render=()=>execFileSync(player,[dir,'--fifo',String(updates)]);
  assert.ok(web.some(Boolean));
  assert.deepEqual(render(),web);
  const score=files['score.bin'];
  for(let i=0;i<score.length;i+=12) if(score[i+4]===4) score[i+6]=0;
  await writeFile(join(dir,'score.bin'),score);
  assert.notDeepEqual(render(),web,'second bank must have an audible effect');
  console.log('Held bass and same-track bank switch: '+web.length+' FIFO bytes matched');
}

// PCM-only reference host. Each run gets a fresh WASM instance and consumes
// only the bytes and settings exported in the browser ZIP.
async function renderPcmBundleWasm(files,count,triggers) {
  const wasmDir=process.env.MP2K_WASM_DIR??resolve(dirname(player),'../mp2k-wasm');
  const {default:load}=await import(pathToFileURL(join(wasmDir,'mp2k_pcm_wasm.js')));
  const w=await load({wasmBinary:await readFile(join(wasmDir,'mp2k_pcm_wasm.wasm'))});
  const json=path=>JSON.parse(new TextDecoder().decode(files[path]));
  const paired=!!files['players.json'];
  const root=json(paired?'players.json':'voice-group.json');
  const players=paired?root.players:[{slot:0,group:0,manifest:'voice-group.json'}];
  const length=json(players[0].manifest).updateFrames;
  const chip=w._mp2k_tracks_create(0,length,48000,root.pcmVoices);
  assert.ok(chip);
  assert.equal(w._mp2k_tracks_set_pcm_master(chip,root.pcmMaster),1);
  assert.equal(w._mp2k_tracks_set_reverb(chip,root.reverbDepth),1);
  function copy(bytes) {
    const ptr=w._malloc(bytes.length);
    assert.ok(ptr);
    w.HEAPU8.set(bytes,ptr);
    return ptr;
  }
  const sequences=[];
  for(const {slot,group,manifest} of players) {
    const m=json(manifest),file=name=>files[join(dirname(manifest),name).split(sep).join('/')];
    assert.equal(m.updateFrames,length);
    assert.equal(w._mp2k_tracks_player_set_group(chip,slot,group),1);
    for(const v of m.programs) {
      if(v.type==='drum-kit') {
        assert.equal(w._mp2k_tracks_group_drum_kit_pcm_pan(chip,group,v.program,
          copy(v.map),copy(v.pitches),copy(v.pan)),1);
        continue;
      }
      assert.equal(v.type,'pcm');
      const args=[chip,group,v.program,copy(file(v.file)),v.length,v.loopStart??0xffffffff];
      const {attack,decay,sustain,release}=v.adsr;
      const adsr=[attack,decay,sustain,release];
      assert.equal(v.playbackRate==='fixed'?w._mp2k_tracks_group_pcm_program(...args,...adsr):
        w._mp2k_tracks_group_pitched_pcm_program(...args,v.rate1024,v.rootKey,...adsr),1);
    }
    const bytes=file(m.score);
    const seq=w._mp2k_sequence_create(chip,slot,m.initialTempo,copy(bytes),bytes.length/12);
    assert.ok(seq);
    sequences[slot]=seq;
    if(m.loop) {
      const {firstRow,whole,remainder,denominator,fractions}=m.loop;
      const raw=new DataView(new ArrayBuffer(8*fractions.length));
      fractions.forEach((n,i)=>raw.setBigUint64(8*i,BigInt(n),true));
      assert.equal(w._mp2k_sequence_set_loop(seq,firstRow,whole,BigInt(remainder),BigInt(denominator),
        copy(new Uint8Array(raw.buffer)),fractions.length),1);
    }
  }
  const out=w._malloc(2*length),writes=w._malloc(128),fifo=Buffer.alloc(count*2*length);
  let playingEffect=false;
  for(let frame=0;frame<count;frame++) {
    if(triggers.includes(frame)) {w._mp2k_sequence_restart(sequences[1]);playingEffect=true;}
    w._mp2k_sequence_step(sequences[0]);
    if(playingEffect) w._mp2k_sequence_step(sequences[1]);
    w._mp2k_tracks_tick_all(chip,writes);
    assert.equal(w._mp2k_tracks_pcm_render(chip,length,out,out+length),1);
    fifo.set(w.HEAPU8.subarray(out,out+2*length),frame*2*length);
  }
  return fifo;
}

async function checkStandalonePan(page) {
  const length=224,updates=16;
  // Keep direct sound audible across the pan edit and exclude shared reverb.
  await page.locator('#reverb-depth').evaluate(input=>{
    input.value='0';input.dispatchEvent(new Event('input'));
  });
  await page.locator('#synth-preset').evaluate(select=>{
    select.value='demo-loop-bass.wav';select.dispatchEvent(new Event('change'));
  });
  await page.locator('#drum-pan').evaluate(input=>{
    input.value='84';input.dispatchEvent(new Event('input'));input.dispatchEvent(new Event('change'));
  });
  await page.locator('#group-bank').evaluate(input=>{input.value='3';});
  await page.locator('#group-program').evaluate(input=>{input.value='0';});
  await page.locator('#store-program').evaluate(button=>button.click());
  await page.click('button[data-panel="sequencer"]:visible');
  const song={version:1,bpm:150,ppq:24,tracks:[{channel:0,bank:3,program:0,
    notes:[{tick:0,note:36,duration:2,velocity:127}],changes:[{tick:0,control:'pan',value:64},
      {tick:0,control:'volume',value:127},{tick:3,control:'pan',value:16}]}]};
  await page.fill('#score-json',JSON.stringify(song));await page.click('#score-apply');
  await page.selectOption('#score-effect','kick-hit.json');
  await page.evaluate(()=>{window.scheduled=[];});
  await page.click('#score-play');await page.waitForFunction(()=>window.scheduled.length===1);
  await page.click('#score-stop');
  const download=page.waitForEvent('download');
  await page.click('#project-menu summary');await page.click('#export-native');
  const files=unzipSync(await readFile(await (await download).path()));
  const dir=join(folder,'standalone-pan');
  for(const [name,data] of Object.entries(files)) {
    const dest=join(dir,name);await mkdir(dirname(dest),{recursive:true});await writeFile(dest,data);
  }
  const root=JSON.parse(new TextDecoder().decode(files['players.json']));
  const manifest=JSON.parse(new TextDecoder().decode(files['bgm/voice-group.json']));
  const kit=manifest.programs.find(v=>v.program===0);
  assert.equal(kit.type,'drum-kit');
  assert.ok(kit.pan.every(v=>v===(128|84)));
  assert.deepEqual(kit.pitches,Array.from({length:128},(_,key)=>key));
  const web=Buffer.from(await captureFifo(page,{length,updates,voices:root.pcmVoices,triggers:[],
    depth:root.reverbDepth,master:root.pcmMaster}),'base64');
  const render=()=>execFileSync(player,[dir,'--fifo',String(updates)]);
  assert.deepEqual(render(),web);
  assert.deepEqual(await renderPcmBundleWasm(files,updates,[]),web);
  const score=files['bgm/score.bin'];
  const panOffset=score.findIndex((byte,i)=>i%12===4 && byte===6 && score[i+2]===16);
  assert.ok(panOffset>=4);
  const frame=new DataView(score.buffer,score.byteOffset).getUint32(panOffset-4,true);
  score[panOffset+2]=64;
  await writeFile(join(dir,'bgm/score.bin'),score);
  const control=render(),at=frame*2*length;
  assert.ok(frame>0 && frame<updates,'pan write must fall inside the observed interval');
  assert.ok(web.subarray(0,at).some(Boolean),'attack must produce direct PCM');
  assert.ok(web.subarray(at).some(Boolean),'release must still produce direct PCM at the pan write');
  assert.deepEqual(control.subarray(0,at),web.subarray(0,at));
  assert.notDeepEqual(control.subarray(at),web.subarray(at),'pan edit must affect the audible release');
  kit.pan.fill(128|64);
  await writeFile(join(dir,'bgm/voice-group.json'),JSON.stringify(manifest));
  assert.notDeepEqual(render().subarray(0,at),web.subarray(0,at),'preset pan must affect the attack');
  console.log('Standalone PCM pan and track pan during release: '+web.length+' FIFO bytes matched Browser/Native/WASM');
}

async function checkInitialControls(page) {
  const length=224,updates=40;
  const song={version:1,bpm:150,ppq:24,tracks:[{channel:0,bank:1,program:0,
    notes:[{tick:0,duration:10,note:48}],changes:[{tick:12,control:'pan',value:82},
      {tick:0,control:'volume',value:99}]}]};
  await page.fill('#score-json',JSON.stringify(song));await page.click('#score-apply');
  await page.selectOption('#score-effect','kick-hit.json');
  await page.locator('#tracks').getByRole('button',{name:'CH1',exact:true,includeHidden:true}).evaluate(b=>b.click());
  const settings={'track-volume':82,'track-pan':31,'track-bend':11,'track-bendRange':7,
    'track-keyShift':2,'track-tune':12,'echo-level':15,'echo-frames':4,'lfo-speed':12,'lfo-depth':5};
  const set=values=>page.evaluate(values=>{
    for(const [id,value] of Object.entries(values)) {
      const input=document.getElementById(id);
      input.value=value;input.dispatchEvent(new Event('input'));
    }
  },values);
  await set(settings);
  const download=page.waitForEvent('download');
  await page.click('#project-menu summary');await page.click('#export-native');
  const files=unzipSync(await readFile(await (await download).path()));
  const dir=join(folder,'initial-controls');
  for(const [name,data] of Object.entries(files)) {
    const dest=join(dir,name);await mkdir(dirname(dest),{recursive:true});await writeFile(dest,data);
  }
  const root=JSON.parse(new TextDecoder().decode(files['players.json']));
  await page.evaluate(()=>{window.scheduled=[];});
  await page.click('#score-play');await page.click('#score-trigger');
  await page.waitForFunction(()=>window.scheduled.length===2);await page.click('#score-stop');
  let solo;
  for(const triggers of [[],[4]]) {
    const web=Buffer.from(await captureFifo(page,{length,updates,voices:root.pcmVoices,triggers,
      depth:root.reverbDepth,master:root.pcmMaster}),'base64');
    const native=execFileSync(player,[dir,'--fifo',String(updates),...triggers.map(String)]);
    if(!triggers.length) solo=web;
    else assert.notDeepEqual(web,solo,'effect must be audible');
    assert.ok(web.some(Boolean));
    assert.equal(native.compare(web),0,'native BGM initial controls, effects '+triggers);
    assert.equal((await renderPcmBundleWasm(files,updates,triggers)).compare(web),0,'WASM BGM initial controls');
  }
  const bgm=files['bgm/score.bin'];
  const pan=bgm.findIndex((byte,i)=>i%12===4 && byte===6 && bgm[i+2]===31);
  assert.ok(pan>=4);
  bgm[pan+2]=64;
  await writeFile(join(dir,'bgm/score.bin'),bgm);
  const centred=execFileSync(player,[dir,'--fifo',String(updates)]);
  assert.notDeepEqual(centred.subarray(0,2*length),solo.subarray(0,2*length),'initial pan must affect the first update');
  await set({'track-volume':127,'track-pan':64,'track-bend':0,'track-bendRange':2,
    'track-keyShift':0,'track-tune':0,'echo-level':0,'echo-frames':0,'lfo-speed':0,'lfo-depth':0});
  console.log('Initial BGM controls: 17920 FIFO bytes per case matched Browser/Native/WASM, with and without effect');
}

async function checkFactoryGroove(page) {
  const name='bank-switch-groove.json';
  await page.selectOption('#score-select',name);
  await page.selectOption('#score-effect','');
  const download=page.waitForEvent('download');
  await page.click('#project-menu summary');await page.click('#export-native');
  const files=unzipSync(await readFile(await (await download).path()));
  const manifest=JSON.parse(new TextDecoder().decode(files['voice-group.json']));
  assert.ok(manifest.loop);
  assert.deepEqual(manifest.sourcePrograms.map(p=>[p.bank,p.program]),[[1,0],[7,0]]);
  await page.click('#score-play');
  await page.click('#mp2k-tabs [data-panel="pcm"]');
  await page.waitForFunction(()=>{
    const labels=[...document.querySelectorAll('#voices .voice.active b')].map(b=>b.textContent);
    return ['demo-bass.wav','demo-kick.wav'].every(wav=>labels.some(label=>label.includes('CH1') && label.includes(wav)));
  });
  await page.click('button[data-panel="sequencer"]:visible');
  await page.click('#score-stop');
  const updates=2*manifest.endFrame+1,length=manifest.updateFrames;
  const web=Buffer.from(await captureFifo(page,{length,updates,voices:manifest.pcmVoices,triggers:[],
    depth:manifest.reverbDepth,master:manifest.pcmMaster}),'base64');
  const dir=join(folder,'factory-groove');
  await mkdir(dir);
  for(const [path,data] of Object.entries(files)) await writeFile(join(dir,path),data);
  assert.ok(web.some(Boolean) && web.subarray(manifest.endFrame*2*length).some(Boolean));
  assert.equal(execFileSync(player,[dir,'--fifo',String(updates)]).compare(web),0);
  assert.equal((await renderPcmBundleWasm(files,updates,[])).compare(web),0);
  console.log('Factory groove: CH1 bass and kick overlap; '+web.length+' FIFO bytes matched Browser/Native/WASM');
}
