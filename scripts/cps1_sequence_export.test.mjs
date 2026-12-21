// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {exportTrace} from '../docs/synth-cps1/sequencer/export.js';
import {demoFm200,demoFm425,demoLfoBank} from '../docs/synth-cps1/sequencer/fm-audition.js';
import {duetTable} from '../docs/synth-cps1/sequencer/dispatch.js';
import {createOkiAuditionRom} from '../docs/synth-cps1/sequencer/oki-audition.js';
import {revisions} from '../docs/synth-cps1/sequencer/encoding.js';
import {scoreWrites} from './compare_cps1_sequence.mjs';

const duet=readFileSync(new URL('../docs/synth-cps1/sequencer/duet.seq',import.meta.url),'utf8');
const rom=createOkiAuditionRom();
const mapping={version:'4.25',base:0x5000,headerAddress:0x5006,fmInstrumentTable:demoFm425,okiInstrumentTable:duetTable};
function build(source,options){
  const bytes=assembleSong(source,{...options,base:options.headerAddress});
  return Uint8Array.from([0,1,2,3,4,5,...bytes]);
}

for(const version of [...revisions,'legacy']) test(version+' mapped trace reproduces offline writes',async()=>{
  const options={version:version==='legacy'?'2.00':version,base:0x5000,headerAddress:0x5006};
  if(version==='2.00') options.fmInstrumentTable=demoFm200;
  if(version==='4.25') Object.assign(options,mapping);
  const bytes=build(duet,options);
  const {trace,config}=await exportTrace(bytes,options,rom,3,4,256);
  assert.equal(trace.ended,true);
  assert.equal(trace.timebaseHz,44100);
  assert.equal(trace.ticks,7);
  assert.equal(trace.writes[0].pc,0x501f);
  const {writes,...hashes}=scoreWrites(bytes,config);
  assert.deepEqual(trace.writes,writes);
  for(const [name,value] of Object.entries(hashes))assert.equal(config[name],value);
});

test('bounded trace includes tempo and no manual or disabled OKI starts',async()=>{
  const options={...mapping,okiInstrumentTable:undefined};
  const bytes=build(duet.replace('INSTR 0','TEMPO 64\nINSTR 0'),options);
  const {trace,config}=await exportTrace(bytes,options,rom,1,1,4);
  assert.equal(config.okiInstrumentTable,null);
  assert.equal(trace.ended,false);
  assert.equal(trace.writes.at(-1).sample,Math.round(3*64*44.1));
  assert.ok(trace.writes.every(w=>w.chip==='YM2151'));
  assert.deepEqual(scoreWrites(bytes,config).writes,trace.writes);
  for(const ticks of [0,1.5,4097]) await assert.rejects(exportTrace(bytes,options,rom,1,1,ticks),/ticks/);
  await assert.rejects(exportTrace(build('TRACK FM1\nEND',options),options,rom,1,1,1),/No chip writes/);
});

test('comparison CLI verifies the original duet and rejects mismatched private bank',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'cps1-trace-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const bytes=build(duet,mapping);
  const {trace,config}=await exportTrace(bytes,mapping,rom,1,1,256);
  writeFileSync(join(dir,'sequence.bin'),bytes);
  writeFileSync(join(dir,'trace.json'),JSON.stringify(trace));
  function compare(settings){
    writeFileSync(join(dir,'config.json'),JSON.stringify(settings));
    return spawnSync(process.execPath,[fileURLToPath(new URL('./compare_cps1_sequence.mjs',import.meta.url)),
      'trace.json','config.json'],{cwd:dir,encoding:'utf8'});
  }
  const result=compare(config);
  assert.equal(result.status,0,result.stderr);
  const report=JSON.parse(result.stdout);
  assert.equal(report.matchedPrefix,56);
  assert.equal(report.maxPrefixDeltaSamples,0);
  const other=rom.slice();
  other[other.length-1]^=1;
  writeFileSync(join(dir,'other.rom'),other);
  assert.match(compare({...config,sampleBank:'other.rom'}).stderr,/sampleSha256 mismatch/);
});

test('trace windows include intermediate releases up to the next tick boundary',async()=>{
  const bytes=build('TRACK FM1\nTEMPO 64\nINSTR 0\nGATE 0\nNOTE 13, 1\nEND',mapping);
  const releases=writes=>writes.filter(w=>w.mnemonic==='Gate end').map(w=>w.sample);
  const samples=[16,32,48,64].map(ms=>Math.round(ms*44.1));
  const {trace,config}=await exportTrace(bytes,mapping,rom,1,1,1);
  assert.deepEqual(releases(trace.writes),samples.slice(0,3));
  assert.deepEqual(scoreWrites(bytes,config).writes,trace.writes);
  const snapshots=[];
  scoreWrites(bytes,{...config,ticks:2,onTick:(_state,_tempo,_ms,writes)=>snapshots.push(releases(writes))});
  assert.deepEqual(snapshots,[[],samples]);
});

test('driver trace routes each track and stops only still-busy retriggers',async()=>{
  const options={...mapping,okiMode:'driver'};
  const bytes=build('TRACK OKI3\nTEMPO 128\nVOL 6\nINSTR 1\nNOTE 12, 1\nNOTE 12, 1\nREST 7\nNOTE 12, 1\nEND\nTRACK OKI2\nVOL 6\nINSTR 1\nNOTE 12, 1\nEND',options);
  const {trace,config}=await exportTrace(bytes,options,rom,1,7,256);
  assert.equal(config.okiMode,'driver');
  assert.deepEqual(trace.writes,scoreWrites(bytes,config).writes);
  assert.deepEqual(trace.writes.map(w=>w.value),[0x8b,0x22,0x8b,0x22,0x8b,0x42,0x8b,0x42,
    0x20,0x8b,0x42,0x8b,0x42,0x8b,0x42,0x8b,0x42]);
});

test('1941 exports stop then start on the next update at slow and fast tempos',async()=>{
  const options={version:'2.00',base:0x4000,headerAddress:0x4000,fmInstrumentTable:demoFm200,okiMode:'driver'};
  for(const tempo of [32,128,256,320]){
    const bytes=assembleSong('TRACK OKI2\nTEMPO '+tempo+'\nINSTR 1\nVOL 5\nNOTE 12, 1\nEND',options);
    const {trace,config}=await exportTrace(bytes,options,rom,4,7,3);
    assert.equal(config.okiMode,'driver');
    assert.deepEqual(trace.writes,scoreWrites(bytes,config).writes);
    assert.deepEqual(trace.writes.map(w=>[w.sample,w.value]),[[0,16],[706,129],[706,35]]);
    assert.equal(trace.writes[0].pc,trace.writes[1].pc);
  }
});

test('LFO examples replay from exported fingerprints without external banks',async()=>{
  for(const version of ['2.00','3.50','4.25']) for(const mode of ['vibrato','tremolo']){
    const options={...mapping,version,fmInstrumentTable:demoLfoBank(version,mode)};
    const bytes=build('TRACK FM1\nINSTR 0\nNOTE 13, 1\nEND',options);
    const {trace,config}=await exportTrace(bytes,options,rom,1,1,4);
    const replay=scoreWrites(bytes,config);
    assert.equal(replay.fmSha256,config.fmSha256);
    assert.deepEqual(replay.writes,trace.writes);
  }
});

test('3.50 driver slot trace retains Stop, duplicate starts and skipped notes on replay',async()=>{
  const options={version:'3.50',base:0x5000,headerAddress:0x5006,okiMode:'driver'};
  const bytes=build('TRACK OKI2\nINSTR 1\nVOL 8\nNOTE 1, 1\nVOL 0\nNOTE 1, 1\nEND',options);
  const {trace,config}=await exportTrace(bytes,options,rom,1,4,16);
  assert.deepEqual(trace.writes.map(w=>w.value),[16,129,33,129,33]);
  assert.deepEqual(scoreWrites(bytes,config).writes,trace.writes);
});
