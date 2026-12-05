// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument,clockHz} from '../instrument.mjs';
import {waveShapes,WaveOutput,waveVolumeCode} from '../pcm-wave.mjs';

const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const [klonoa,guilty]=process.argv.slice(2);
if (!klonoa) throw Error('Pass Klonoa ZIP and optionally Guilty Gear ZIP');
for (const [archive,name] of [[klonoa,'01b Title.minigsf'],[guilty,'01 Soul Dealer.minigsf']]) {
  if (!archive) continue;
  for (const mode of ['switch','repeat','duet']) {
    const rows=execFileSync(process.execPath,[capture,archive,name,'28','1','wave-'+mode],
      {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim().split('\n').map(line=>line.split(','));
    const writes=rows.filter(r=>r[1]==='W');
    const duet=mode==='duet';
    const base=Number(duet ? rows.find(r=>r[1]==='Q' && r[2]==='2')[0] : writes.find(r=>r[2]==='144')[0]);
    const frame=t=>Math.round((t-base)/280896);
    const loads=writes.filter(r=>+r[2]>=144);
    const chip=new Mp2kInstrument({trackPresetsOnly:true});
    const wave=points=>({type:'wave',points});
    chip.trackSamples[0]=duet ? {type:'square1',duty:2} : wave(waveShapes.stairs);
    chip.trackSamples[1]=wave(waveShapes.triangle);
    const gates=[],samples=[];
    let active=false,lastPoints,firstVoice;
    for (let f=0;f<=19;f++) {
      if (!f) chip.noteOn(1,0,60,8,127);
      if (f===4 && duet) chip.noteOn(2,1,48,8,127);
      if (f===4 && mode==='switch') chip.trackSamples[0]=wave(waveShapes.triangle);
      if (f===8) chip.noteOff(1);
      if (!duet && f===10) chip.noteOn(3,0,60,8,127);
      if (f===12 && duet) chip.noteOff(2);
      if (f===18 && !duet) chip.noteOff(3);
      chip.advance();
      const voice=chip.psgVoices[2];
      firstVoice ??= voice;
      if (duet) assert.equal(!!chip.square,f<8);
      if (active!==!!voice) gates.push([f,!!voice]);
      active=!!voice;
      if (voice && voice.points!==lastPoints) {
        for (let i=0;i<32;i+=2) samples.push([f,144+i/2,16*voice.points[i]+voice.points[i+1]]);
        lastPoints=voice.points;
      }
    }
    assert.deepEqual(samples,loads.map(r=>[frame(r[0]),+r[2],+r[3]]));
    const changes=rows.filter(r=>r[1]==='N' && +r[0]>0);
    let prior=false;
    const refGates=[];
    for (const [t,,,value] of changes) {
      const sounding=+value>=0;
      if (sounding!==prior) refGates.push([frame(t*clockHz/48000),sounding]);
      prior=sounding;
    }
    assert.deepEqual(gates,refGates);
    if (!duet) {
      const oscillator=new WaveOutput();
      const voice={...firstVoice,waveLevel:8};
      const generated=[];
      for (let s=0;s<500;s++) {
        const n=8*oscillator.next(voice,48000);
        if (generated.at(-1)?.[1]!==n) generated.push([s,n]);
      }
      const start=Number(changes[0][0]);
      // The reference fixture here has S=15 (silent NR32). For the
      // independent pitch comparison quantize its pre-volume samples at S=8.
      const levels=[];
      for (const [t,,,raw] of changes) {
        const n=(Number(raw)>>1)-4;
        if (levels.at(-1)?.[1]!==n) levels.push([Number(t),n]);
      }
      for (const [i,[s,n]] of generated.entries()) {
        assert.equal(n,levels[i][1]);
        assert.ok(Math.abs(s-(levels[i][0]-start))<=4);
      }
    }
  }
  console.log(name+' Wave RAM bytes, held/same/changed program, waveform steps and independent gates match.');
}

const settings=Array.from({length:16},(_,s)=>[0,0,s,0,'short']);
settings.push([1,2,5,3,'long'],[2,0,6,1,'short'],[0,2,5,4,'again']);
for (const [archive,name,table] of [[klonoa,'01b Title.minigsf',0x08117c48],[guilty,'01 Soul Dealer.minigsf',0x08743c20]]) {
  if (!archive) continue;
  for (const [attack,decay,sustain,release,gate] of settings) {
    const mode=['wave-env',attack,decay,sustain,release,gate].join('-');
    const rows=execFileSync(process.execPath,[capture,archive,name,'98','1',mode],
      {encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:8*1024*1024}).trim().split('\n').map(r=>r.split(',').map((v,i)=>i===1?v:Number(v)));
    const start=rows.find(r=>r[1]==='W' && r[2]===144)[0];
    const off=gate==='short'?8:96;
    const duration=gate==='again'?160:off+96;
    const chip=new Mp2kInstrument({trackPresetsOnly:true}),states=[];
    chip.trackSamples[0]={type:'wave',points:waveShapes.stairs,adsr:{attack,decay,sustain,release}};
    for (let f=0;f<duration;f++) {
      if (!f || (gate==='again' && f===99)) chip.noteOn(f+1,0,60,8,127);
      if (f===off) chip.noteOff(1);
      chip.advance();
      states.push(chip.psgVoices[2]?.env.level ?? 0);
    }
    for (const [clock,event,address,value,code] of rows) {
      if (event!=='L') continue;
      const f=Math.round((clock-start)/280896);
      if (f>=duration) continue;
      assert.equal(address-table,states[f],mode+' at frame '+f);
      assert.equal(value,code,mode+' lookup vs register');
      if (archive===klonoa) assert.equal(waveVolumeCode(states[f]),code,mode);
    }
    // At stable output gain, compare one entire cycle after register writes.
    if (archive===klonoa && [2,6,8,15].includes(sustain) && !attack && !release) {
      const osc=new WaveOutput(),orig=[],actual=[];
      const first=rows.find(r=>r[1]==='N' && r[3]>=0)?.[0];
      let out=0;
      for (const [t,e,,v] of rows) if (e==='O' && t<=first) out=v;
      orig.push([0,out]);
      for (const [t,e,,v] of rows) if (e==='O' && t>first && t<first+500) orig.push([t-first,v]);
      const voice={id:1,hz:131072/501/2,points:waveShapes.stairs,waveLevel:sustain};
      for (let t=0;t<500;t++) {
        const n=8*osc.next(voice,48000);
        if (actual.at(-1)?.[1]!==n) actual.push([t,n]);
      }
      assert.deepEqual(actual.map(p=>p[1]),orig.map(p=>p[1]),mode);
      actual.forEach(([t],i)=>assert.ok(Math.abs(t-orig[i][0])<=4,mode));
    }
  }
  const marker=execFileSync(process.execPath,[capture,archive,name,'24','1','wave-env-0-0-15-0-short-marker'],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']});
  assert.ok(marker.includes(',L,'+(table+15)+',32,32'));
  assert.match(marker,/,O,0,[1-7]$/m);
  console.log(name+' '+settings.length+' Wave ADSR settings match observed lookup levels.');
}

// Two drum keys share the physical Wave. Compare both play orders.
for (const order of ['forward','reverse']) {
  const mode='kit-wave-'+order;
  const csv=execFileSync(process.execPath,[capture,klonoa,'01b Title.minigsf','16','1',mode],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const writes=csv.trim().split('\n').map(row=>row.split(',')).filter(r=>r[1]==='W' && +r[0]>500000);
  const base=Number(writes.find(r=>+r[2]===144)[0]);
  const update=clock=>Math.round((clock-base)/280896);
  const loads=[],triggers=new Map(),enable=new Map();
  let low;
  for (const [clock,,address,value] of writes) {
    const f=update(+clock),reg=+address;
    if (reg>=144) loads.push([f,reg,+value]);
    if (reg===116) low=+value;
    if (reg===117 && (+value&128)) triggers.set(f,low+256*(+value&7));
    if (reg===112) enable.set(f,!!(+value&128));
  }
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  const keys={};
  for (const [key,playKey] of [[62,60],[64,67]]) {
    const points=Array.from(waveShapes.stairs,v=>key===62 ? v : 15-v);
    keys[key]={playKey,sample:{type:'wave',points,adsr:{attack:0,decay:0,sustain:8,release:0}}};
  }
  chip.trackSamples[0]={keys};
  const [first,second]=order==='forward' ? [62,64] : [64,62];
  const expectedLoads=[],expectedTriggers=new Map();
  let enabled=false;
  for (let f=0;f<=15;f++) {
    if (f===0 || f===4) chip.noteOn(f+1,0,f===0 ? first : second,8,127);
    if (f===8 || f===12) chip.releaseNotes(0,0,f===8 ? first : second);
    chip.advance();
    const voice=chip.psgVoices[2];
    enabled=enable.get(f) ?? enabled;
    assert.equal(!!voice,enabled,mode+' gate '+f);
    assert.equal(voice?.key,f<4 ? first : f<12 ? second : undefined);
    if (f===0 || f===4) {
      expectedTriggers.set(f,2048-Math.round(65536/voice.hz));
      for (let i=0;i<32;i+=2) expectedLoads.push([f,144+i/2,16*voice.points[i]+voice.points[i+1]]);
    }
  }
  assert.deepEqual(triggers,expectedTriggers);
  assert.deepEqual(loads,expectedLoads);
  console.log(mode+': both Wave RAM uploads, trigger periods and input-key releases matched.');
}
