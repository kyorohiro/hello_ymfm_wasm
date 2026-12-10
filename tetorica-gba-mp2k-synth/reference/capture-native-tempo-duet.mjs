// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {compileSong} from '../pcm-song.mjs';

const archive=process.argv[2],capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
if (!archive) throw Error('Pass the local Klonoa GSF archive');
function rows(mode) {
  const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','20','1',mode],
    {encoding:'utf8',maxBuffer:8*1024*1024});
  return csv.trim().split('\n').map(line=>line.split(','));
}
const cases=[];
for (const [name,bpm] of [['steady',150],['slower',90],['faster',240]]) {
  const mode='tempo-duet-'+name,pcm=rows(mode),square=rows(mode+'-square');
  const slots=pcm.filter(r=>r[1]==='S' && +r[3]===0);
  const origin=Number(slots.find(r=>+r[4]!==0)[0]);
  const frame=clock=>Math.round((Number(clock)-origin)/280896)+0;
  const registers=Array.from({length:40},()=>[]);
  for (const [clock,op,addr,value] of square) {
    const f=frame(clock);
    if (op==='Q' && +addr>=8 && f>=0 && f<40) registers[f].push(+addr+96,+value);
  }
  const observed=[0,frame(slots.find(r=>Number(r[4])&64)[0]),
    ...registers.flatMap((r,i)=>r.length?[i]:[])];
  const {events}=compileSong({version:1,bpm:150,ppq:24,tempos:[{tick:4,bpm}],tracks:[
    {channel:0,notes:[{tick:0,duration:12,note:48}]},
    {channel:1,notes:[{tick:6,duration:4,note:72},{tick:14,duration:3,note:67}]}
  ]},224);
  const browser=[...events.filter(e=>e.track===0),...events.filter(e=>e.track===1)].map(e=>e.frame);
  const commands=compileSong({version:1,commandTracks:[
    'TEMPO 75\nTIE Cn2, v096\nW04\nTEMPO '+bpm/2+'\nW08\nEOT Cn2\nFINE',
    'W06\nN04 Cn4, v096\nW08\nN03 Gn3, v096\nW04\nFINE'
  ]},224);
  const commandFrames=[0,1].flatMap(track=>commands.events.filter(e=>e.track===track).map(e=>e.frame));
  assert.deepEqual(commandFrames,observed,name+' command track timing');
  const streams=['A','B'].map(side=>Buffer.from(pcm.filter(r=>r[1]==='W' && r[2]===side).map(r=>Number(r[3]))));
  const fifo=registers.map((_,i)=>streams.map(bytes=>{
    const data=bytes.subarray(480+i*224,480+(i+1)*224);
    assert.equal(data.length,224);
    return createHash('sha256').update(data).digest('hex');
  }));
  assert.equal(observed.length,6); assert.equal(browser.length,6);
  cases.push({name,bpm,observed,browser,registers,fifo});
}
console.log('[\n'+cases.map(c=>JSON.stringify(c)).join(',\n')+'\n]');
