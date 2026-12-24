// SPDX-License-Identifier: BSD-3-Clause
// Offline calibration only. No speaker, song data or AudioContext.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import factory from '../docs/generated/huc6280_wasm.js';
import {Huc6280AudioEngine} from '../docs/js/huc6280audioengine.js';
import {HUC6280_CLOCK} from '../docs/js/huc6280synth.js';
import {createMSM5205PCM} from '../docs/js/msm5205_pcm.js';
import {createCDDAPCM} from '../docs/js/cdda_pcm.js';
import {Huc6280Instrument} from '../docs/synth-huc6280/instrument.js';
import {prepareMsm5205Asset} from '../docs/synth-huc6280/msm5205_asset.js';
import {createTestCycle,generateTestPcmWav} from '../docs/synth-huc6280/test_pcm.js';
import {PC_ENGINE_SOURCE_DEFAULTS,HUC6280_APPLICATION_OUTPUT_GAIN} from '../docs/synth-huc6280/source_mix.js';

const sampleRate=48000, frames=20640;
const binary=id=>readFile(new URL('../docs/generated/'+id+'_wasm.wasm',import.meta.url));
const nominal={huc6280:.44,msm5205:.30,cdda:.30};

async function keyboard(notes,stress=false){
  const wasmBinary=await binary('huc6280');
  const core=await Huc6280AudioEngine.create({moduleFactory:()=>factory({wasmBinary}),clock:HUC6280_CLOCK,outputSampleRate:sampleRate,masterVolume:1});
  const instrument=new Huc6280Instrument(core);
  try{
    if(stress)instrument.loadPreset({...instrument.read().preset,volume:31});
    notes.forEach((note,n)=>instrument.noteOn('probe'+n,note));
    return instrument.generateStereo(frames);
  }finally{instrument.dispose();}
}

async function media(){
  const wav=generateTestPcmWav({cycle:createTestCycle(),frequency:440,level:.5,duration:1,smoothEdges:false});
  const wasmBinary=await binary('msm5205');
  const asset=await prepareMsm5205Asset(wav,{format:'wav',name:'probe.wav',rate:12,wasmBinary});
  const msm=await createMSM5205PCM({sampleRate,wasmBinary});
  const cd=await createCDDAPCM({sampleRate,wasmBinary:await binary('cdda')});
  const render=core=>{
    const left=new Float32Array(frames),right=new Float32Array(frames);
    core.render(left,right);return {left,right};
  };
  try{
    msm.prepare(asset.data);msm.play({length:asset.info.frames,rate:12});
    cd.prepare(wav.subarray(44));cd.play();
    return {msm5205:render(msm),cdda:render(cd)};
  }finally{msm.dispose();cd.dispose();}
}

function measure(sources,levels,master){
  let peak=0,power=0,over=0;
  const entries=Object.entries(sources).map(([id,pcm])=>[pcm,levels[id]*(id==='huc6280'?HUC6280_APPLICATION_OUTPUT_GAIN:1)]);
  for(const side of ['left','right'])for(let i=0;i<frames;i++){
    let value=0;
    for(const [pcm,gain] of entries)value+=pcm[side][i]*gain;
    value*=master;
    if(!Number.isFinite(value))throw Error('Invalid calibration output');
    peak=Math.max(peak,Math.abs(value));power+=value*value;
    if(Math.abs(value)>1)over++;
  }
  return {rms:Math.sqrt(power/(2*frames)),peak,over};
}

export async function measureLevels(){
  const html=await readFile(new URL('../docs/synth-huc6280/index.html',import.meta.url),'utf8');
  const master=Number(html.match(/id="masterVolume"[^>]* value="([^"]+)"/)[1]);
  const current=Object.fromEntries(Object.entries(PC_ENGINE_SOURCE_DEFAULTS).map(([id,s])=>[id,s.volume]));
  const {msm5205,cdda}=await media();
  const chord=await keyboard([48,52,55,60]),six=Array(6).fill(60);
  const inputs={single:{huc6280:await keyboard([60])},chord:{huc6280:chord},unison:{huc6280:await keyboard(six)},
    msm5205:{msm5205},cdda:{cdda},mixed:{huc6280:chord,msm5205,cdda},stress:{huc6280:await keyboard(six,true),msm5205,cdda}};
  const rows={};
  for(const [id,sources] of Object.entries(inputs)){
    rows[id]={before:measure(sources,nominal,master),after:measure(sources,current,master)};
  }
  return {sampleRate,frames,master,nominal,current,rows};
}
if(import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await measureLevels(),null,2));
