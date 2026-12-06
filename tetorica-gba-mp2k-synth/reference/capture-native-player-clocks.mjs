// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const archive=process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function run(mode) {
  return execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','20','1','player-clocks-'+mode],
    {encoding:'utf8',maxBuffer:8*1024*1024}).trim().split('\n').map(line=>line.split(','));
}
const bass=run('bg');
const origin=Number(bass.find(r=>r[1]==='U' && +r[3]!==0)[0]);
const update=clock=>Math.round((clock-origin)/280896);
function extract(rows) {
  const registers=Array.from({length:40},()=>[]);
  for (const [clock,kind,address,value] of rows) {
    const i=update(Number(clock));
    if (kind==='Q' && i>=0 && i<40) registers[i].push(+address,+value);
  }
  const sides=['A','B'].map(side=>Buffer.from(rows.filter(r=>r[1]==='W' && r[2]===side).map(r=>+r[3])));
  const fifo=registers.map((_,i)=>sides.map(side=>{
    const block=side.subarray(480+i*224,480+(i+1)*224);
    assert.equal(block.length,224);
    return hash(block);
  }));
  return {registers,fifo};
}
const effectRows=run('fx'), combinedRows=run('both');
const bassStates=rows=>rows.filter(r=>r[1]==='U').map(([clock,,...state])=>[update(+clock),...state]);
assert.deepEqual(bassStates(combinedRows),bassStates(bass));
assert.deepEqual(bassStates(effectRows),[]);
const bg=extract(bass), fx=extract(effectRows), both=extract(combinedRows);
assert.deepEqual(both.registers,fx.registers);
assert.deepEqual(both.fifo,bg.fifo);
assert.ok(bg.registers.every(r=>r.length===0));
assert.ok(fx.fifo.flat().every(h=>h===hash(Buffer.alloc(224))));
const bassRelease=update(+bass.find(r=>r[1]==='U' && (+r[3]&64))[0]);
assert.equal(bassRelease,15);
assert.deepEqual(both.registers.flatMap((r,i)=>r.length?[i]:[]),[6,10,14,17]);
console.log(JSON.stringify({bassRelease,...both},null,2));
