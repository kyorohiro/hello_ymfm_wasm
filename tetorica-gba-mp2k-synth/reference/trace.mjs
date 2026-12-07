// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const script = fileURLToPath(new URL('./capture.mjs', import.meta.url));
export function captureTrace(archive,track,voices,mode,blocks,{startup=false}={}) {
  const run = spawnSync(process.execPath, [script,archive,track,String(blocks),String(voices),mode], {env:startup?{...process.env,MP2K_TRACE_START:'1'}:process.env,encoding:'utf8',maxBuffer:8*1024*1024});
  assert.equal(run.status,0,run.stderr);
  const fifo = {A:[],B:[],readIntervals:new Map(),state:[],gains:[],gainClocks:[],modulation:[],phaseChanges:[],slotPitch:[],pitch:[],pitchClocks:[],sampleReads:[],lookups:[],slotEvents:[],depths:[]};
  let previousRead;
  for (const line of run.stdout.trimEnd().split('\n')) {
    const [clock,event,side,value] = line.split(',');
    if (startup) {
      if (event==='BOOT') fifo.bootClock=Number(clock);
      if (event==='R' && Number(value)!==0) {
        fifo.firstRead ??= {};
        fifo.firstRead[side] ??= Number(clock);
      }
    }
    if (event==='R' && side==='A') {
      const interval=Number(clock)-previousRead;
      if (previousRead!==undefined) fifo.readIntervals.set(interval,(fifo.readIntervals.get(interval) ?? 0)+1);
      previousRead=Number(clock);
    }
    if (event === 'T') {
      const accesses=line.split(',').slice(3).map(field=>{
        const [addr,data,width]=field.split(':');
        return {address:parseInt(addr,16),value:parseInt(data,16),width:Number(width)};
      });
      fifo.lookups.push({hz:Number(side),accesses});
    }
    if (event==='SEQ') {
      fifo.sequenceReads ??= [];
      fifo.sequenceReads.push(line.split(',').slice(2).map(Number));
    }
    if (event === 'P') fifo.sampleReads.push(line.split(',').slice(2).map(Number));
    if (event === 'L' && value===undefined) fifo.phaseChanges.push({clock:Number(clock),phase:Number(side)});
    if (event === 'M') fifo.modulation.push(line.split(',').slice(2).map(Number));
    if (event === 'H') fifo.slotPitch.push({clock:Number(clock),slot:Number(side),hz:Number(value)});
    if (event === 'F') {fifo.pitch.push(Number(side));fifo.pitchClocks.push(Number(clock));}
    if (event === 'D') fifo.depths.push(Number(side));
    if (event === 'S') fifo.slotEvents.push(line.split(',').slice(2).map(Number));
    if (event === 'G') {
      fifo.gainClocks.push(Number(clock));
      fifo.gains.push(line.split(',').slice(2).map(Number));
    }
    if (event === 'E') fifo.state.push({clock:Number(clock),status:Number(side),level:Number(value)});
    if (event === 'W') fifo[side].push({clock,value:Number(value)});
  }
  assert.ok(fifo.A.length>0);
  assert.equal(fifo.A.length,fifo.B.length);
  return fifo;
}

