// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {unzipSync} from '../docs/playground/vendor/fflate.js';

// Compare the two renderers at the same driver update and host-sample clock.
export const psgProbe=`
class PsgProbe extends Mp2kProcessor {
  constructor(options) {super();this.input=options.processorOptions;}
  process() {
    const {schedule,updates}=this.input;
    this.port.onmessage({data:schedule});
    const at=i=>Math.floor(i*48000*280896/16777216);
    const stems=new Float32Array(4*at(updates)),routes=new Uint8Array(updates);
    const a=new Int8Array(224),b=new Int8Array(224);
    const states=this.psg.map(()=>Array(224));
    let pos=0;
    for(let i=0;i<updates;i++) {
      this.chip.render(a,b,...states);
      for(const [ch,channel] of this.psg.entries()) {
        const state=states[ch][0];
        routes[i]|=(state?.route??0)<<ch;
        for(let j=at(i);j<at(i+1);j++) stems[pos++]=channel.output.next(state,48000);
      }
    }
    this.port.postMessage({stems,routes},[stems.buffer,routes.buffer]);
    return false;
  }
}
registerProcessor('psg-probe',PsgProbe);
class StereoProbe extends Mp2kProcessor {
  constructor(options) {
    super();
    for(const data of options.processorOptions.messages) this.port.onmessage({data});
  }
}
registerProcessor('stereo-probe',StereoProbe);`;

export async function checkPsgBundle(page,folder,player) {
  await page.reload();
  await page.locator('button[data-panel=code]:visible').click();
  await page.fill('#code',`const p=await useSoundChip("mp2k");
p.setProgram(CH1,1,0);p.storeProgram(CH1,0,6);
const env={attack:0,decay:0,sustain:8,release:1};
p.setSquare1(CH1,1,env,0x19);p.storeProgram(CH1,0,1);
p.setSquare2(CH2,2,env);p.storeProgram(CH2,0,2);
p.setWave(CH3,Array.from({length:32},(_,i)=>i%16),env);p.storeProgram(CH3,0,3);
p.setNoise(CH4,7,env);p.storeProgram(CH4,0,4);
p.setNoise(CH4,15,env);p.storeProgram(CH4,0,5);`);
  await page.click('#run');
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Done');
  await page.click('#top-tabs [data-panel="mp2k"]');
  await page.click('button[data-panel="sequencer"]:visible');
  await page.selectOption('#score-select','first-duet.json');
  const tracks=[{channel:0,bank:0,program:6,notes:[{tick:0,duration:48,note:36}]}];
  for(const [i,pan] of [0,127,64,0,127].entries()) {
    tracks.push({channel:i+1,program:i+1,changes:[{tick:0,control:'pan',value:pan}],
      notes:[{tick:i===4?52:4+i*8,duration:6,note:i<3?60+i:67,velocity:127}]});
  }
  if (!await page.locator('#score-json').isVisible()) await page.getByText('Edit song JSON',{exact:true}).click();
  const files=await exportScore(page,folder,tracks);
  const programs=JSON.parse(new TextDecoder().decode(files['voice-group.json'])).programs;
  assert.deepEqual(programs.filter(p=>p.type==='noise').map(p=>p.width).sort((a,b)=>a-b),[7,15]);
  assert.equal(programs.find(p=>p.type==='square1').sweep,0x19);
  assert.deepEqual(programs.find(p=>p.type==='wave').points,Array.from({length:32},(_,i)=>i%16));
  const updates=96;
  const result=await page.evaluate(async updates=>{
    const ctx=new OfflineAudioContext(1,128,48000);
    await ctx.audioWorklet.addModule('./worklet.mjs');
    const node=new AudioWorkletNode(ctx,'psg-probe',{processorOptions:{updates,schedule:window.scheduled[0]}});
    const done=new Promise((resolve,reject)=>{
      node.onprocessorerror=()=>reject(Error('PSG probe failed'));
      node.port.onmessage=({data})=>{if(data.stems)resolve(data);};
    });
    node.connect(ctx.destination);await ctx.startRendering();
    const {stems,routes}=await done;
    let binary='';
    const bytes=new Uint8Array(stems.buffer);
    for(let i=0;i<bytes.length;i+=16384) binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return {stems:btoa(binary),routes:[...routes]};
  },updates);
  const native=execFileSync(player,[folder,'--psg',String(updates)],{maxBuffer:updates*(1+804*16)});
  const browser=Buffer.from(result.stems,'base64');
  let pos=0,bpos=0;
  const starts=[[],[],[],[]],active=[false,false,false,false];
  for(let i=0;i<updates;i++) {
    const count=Math.floor((i+1)*48000*280896/16777216)-Math.floor(i*48000*280896/16777216);
    const route=native[pos++];
    for(let ch=0;ch<4;ch++) {
      let sounding=false;
      for(let j=0;j<count;j++) {
        const a=native.readFloatLE(pos),b=browser.readFloatLE(bpos);
        if(Math.abs(a-b)>1e-6 || !Number.isFinite(a-b)) assert.fail('PSG '+(ch+1)+' update '+i+' sample '+j+': Native '+a+', browser '+b);
        sounding ||= Math.abs(b)>1e-6;
        pos+=4;bpos+=4;
      }
      if(sounding) {
        assert.equal(route&(17<<ch),result.routes[i]&(17<<ch),'routing CH'+(ch+1)+' update '+i);
        if(!active[ch]) starts[ch].push([i,(route>>ch)&17]);
      }
      active[ch]=sounding;
    }
  }
  assert.equal(pos,native.length);assert.equal(bpos,browser.length);
  assert.deepEqual(starts,[[[4,16]],[[12,1]],[[20,17]],[[28,16],[52,1]]]);
  console.log('PSG starts and routes:',JSON.stringify(starts),'; matched',browser.length/4,'stem samples');
  const lengths=await page.locator('#output-rate option').evaluateAll(options=>options.map(o=>Number(o.value)));
  const cases=[['PCM',tracks.slice(0,1),224],['PSG',tracks.slice(1),224],
    ...lengths.map(length=>['mix',tracks,length])];
  for(const [name,parts,length] of cases) {
    await page.locator('#output-rate').evaluate((select,value)=>{
      select.value=String(value);select.dispatchEvent(new Event('change'));
    },length);
    const dir=join(folder,name);
    const bundle=await exportScore(page,dir,parts);
    const settings=JSON.parse(new TextDecoder().decode(bundle['voice-group.json']));
    const stereo=execFileSync(player,[dir,'--stereo',String(updates)]);
    assert.equal(settings.updateFrames,length);
    const frames=Math.floor(updates*48000*280896/16777216);
    assert.equal(stereo.length,frames*8);
    const captured=await page.evaluate(async ({frames,settings})=>{
      const ctx=new OfflineAudioContext(2,frames,48000);
      await ctx.audioWorklet.addModule('./worklet.mjs');
      const messages=[{type:'rate',length:settings.updateFrames},{type:'reverb',depth:settings.reverbDepth},
        {type:'pcmMaster',value:settings.pcmMaster},{type:'voices',count:settings.pcmVoices},window.scheduled[0]];
      const node=new AudioWorkletNode(ctx,'stereo-probe',{outputChannelCount:[2],processorOptions:{messages}});
      node.connect(ctx.destination);
      const rendered=await ctx.startRendering();
      const left=rendered.getChannelData(0),right=rendered.getChannelData(1);
      const samples=new Float32Array(2*frames);
      for(let i=0;i<frames;i++) {samples[i*2]=left[i];samples[i*2+1]=right[i];}
      const bytes=new Uint8Array(samples.buffer);
      let binary='';
      for(let i=0;i<bytes.length;i+=16384) binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
      return btoa(binary);
    },{frames,settings});
    const web=Buffer.from(captured,'base64');
    assert.equal(stereo.length,web.length);
    assert.ok(web.some(Boolean));
    let peak=0;
    for(let offset=0;offset<stereo.length;offset+=4) {
      const a=stereo.readFloatLE(offset),b=web.readFloatLE(offset);
      peak=Math.max(peak,Math.abs(b));
      if(!(Math.abs(a-b)<=1e-6)) assert.fail(name+' stereo sample '+Math.floor(offset/8)+' '+(offset%8?'R':'L')+': Native '+a+', browser '+b);
    }
    console.log(name+' at '+length+': '+frames+' stereo frames matched, peak '+peak.toFixed(4));
  }
  await checkClipBoundary(page,folder,player);
}

async function exportScore(page,folder,tracks) {
  await page.fill('#score-json',JSON.stringify({version:1,ppq:24,bpm:150,tracks}));
  await page.click('#score-apply');
  await page.selectOption('#score-effect','');
  await page.evaluate(()=>{window.scheduled=[];});
  await page.click('#score-play');
  await page.waitForFunction(()=>window.scheduled.length===1);
  await page.click('#score-stop');
  const download=page.waitForEvent('download');
  await page.click('#project-menu summary');await page.click('#export-native');
  const files=unzipSync(await readFile(await (await download).path()));
  for(const [path,data] of Object.entries(files)) {
    const dest=join(folder,path);
    await mkdir(dirname(dest),{recursive:true});await writeFile(dest,data);
  }
  return files;
}

// Sum three identical PCM voices so the driver's signed-byte wrap is independently
// predictable from a one-voice control. Add both pulse channels only on the left.
async function checkClipBoundary(page,folder,player) {
  const length=224,updates=48;
  await page.locator('#output-rate').evaluate(select=>{
    select.value='224';select.dispatchEvent(new Event('change'));
  });
  await page.locator('#reverb-depth').evaluate(bar=>{
    bar.value='0';bar.dispatchEvent(new Event('input'));
  });
  const track=(channel,program,pan,note)=>({channel,program,
    changes:[{tick:0,control:'pan',value:pan}],notes:[{tick:0,duration:32,note,velocity:127}]});
  const bass=track(0,6,42,36);
  const dir=join(folder,'clip');
  await exportScore(page,dir,[bass]);
  const fifo=()=>execFileSync(player,[dir,'--fifo',String(updates)]);
  const solo=fifo();
  const tracks=[bass,{...bass,channel:1},{...bass,channel:2},track(3,1,0,64),track(4,2,0,67)];
  const bundle=await exportScore(page,dir,tracks);
  const settings=JSON.parse(new TextDecoder().decode(bundle['voice-group.json']));
  assert.equal(settings.reverbDepth,0);
  const mixed=fifo();
  assert.equal(mixed.length,2*length*updates);
  assert.equal(solo.length,mixed.length);
  let wraps=0;
  for(let i=0;i<mixed.length;i++) {
    const sum=3*solo.readInt8(i);
    if(sum>127 || sum< -128) wraps++;
    assert.equal(mixed[i],sum&255,'PCM voice sum at FIFO byte '+i);
  }
  assert.ok(wraps>0,'exercise signed 8-bit overflow');
  const native=execFileSync(player,[dir,'--stereo',String(updates)]);
  const frames=Math.floor(updates*48000*280896/16777216);
  assert.equal(native.length,frames*8);
  // Capture the two worklet outputs separately and the unity-gain sum. Route them
  // into discrete offline channels to preserve out-of-range float values.
  const captured=await page.evaluate(async ({frames,settings})=>{
    const ctx=new OfflineAudioContext(6,frames,48000);
    await ctx.audioWorklet.addModule('./worklet.mjs');
    const messages=[{type:'rate',length:settings.updateFrames},{type:'reverb',depth:settings.reverbDepth},
      {type:'pcmMaster',value:settings.pcmMaster},{type:'voices',count:settings.pcmVoices},window.scheduled[0]];
    const node=new AudioWorkletNode(ctx,'stereo-probe',{numberOfOutputs:2,outputChannelCount:[2,2],processorOptions:{messages}});
    const merger=ctx.createChannelMerger(6),master=ctx.createGain();
    const tap=(source,offset)=>{
      const split=ctx.createChannelSplitter(2);
      source.connect(split);
      for(let ch=0;ch<2;ch++) split.connect(merger,ch,offset+ch);
    };
    for(let output=0;output<2;output++) {
      const gain=ctx.createGain();
      node.connect(gain,output);gain.connect(master);tap(gain,2*output);
    }
    tap(master,4);merger.connect(ctx.destination);
    const audio=await ctx.startRendering();
    const data=new Float32Array(frames*6);
    for(let ch=0;ch<6;ch++) data.set(audio.getChannelData(ch),ch*frames);
    const bytes=new Uint8Array(data.buffer);
    let binary='';
    for(let i=0;i<bytes.length;i+=16384) binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return btoa(binary);
  },{frames,settings});
  const bytes=Buffer.from(captured,'base64');
  const sample=(ch,i)=>bytes.readFloatLE(4*(ch*frames+i));
  const min=[0,0],max=[0,0],over=[0,0],under=[0,0];
  for(let i=0;i<frames;i++) {
    const read=Math.floor((i+1)*16777216/(48000*1254))-1;
    for(let ch=0;ch<2;ch++) {
      const index=Math.floor(read/length)*2*length+(1-ch)*length+read%length;
      const pcm=sample(ch,i),psg=sample(ch+2,i),raw=sample(ch+4,i);
      assert.equal(pcm,read<0?0:mixed.readInt8(index)/128,'FIFO held on channel '+ch+' at '+i);
      if(ch===1) assert.equal(psg,0,'right PSG must be silent');
      assert.ok(Math.abs(raw-(pcm+psg))<1e-6);
      min[ch]=Math.min(min[ch],raw);max[ch]=Math.max(max[ch],raw);
      if(raw>1) over[ch]++;
      if(raw< -1) under[ch]++;
      const expected=Math.max(-1,Math.min(1,raw));
      assert.ok(Math.abs(native.readFloatLE(8*i+4*ch)-expected)<1e-6,'final channel '+ch+' at '+i);
    }
  }
  assert.ok(over[0]>0 && under[0]>0,'exercise both left clip boundaries');
  assert.ok(!over[1] && !under[1] && max[1]>0 && min[1]<0,'preserve the audible right channel');
  console.log('Clip boundary:',{frames,wraps,min,max,over,under});
}
