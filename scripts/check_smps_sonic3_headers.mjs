// SPDX-License-Identifier: BSD-3-Clause
// Inspect user-provided retail headers only. Do not run the Sonic 2 interpreter.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {parseSong} from '../docs/synth-smps/driver.js';

const root=process.argv[2];
if(!root) throw Error('Expected the retail Sonic 3 folder.');
const read=name=>readFileSync(join(root,name));
const driver=read('Z80Drv.bin'),shared=read('InsSet.17D8.bin');
assert.equal(driver.length,0x1c00);
assert.equal(shared.length,35*25);
assert.ok(driver.subarray(0x17d8,0x17d8+shared.length).equals(shared));
const files=readdirSync(root);
const songs=files.filter(n=>/\.s3k$/i.test(n)).sort();
assert.equal(songs.length,50);
let globalTables=0,localTables=0,explicitBases=0;
for(const [index,name] of songs.entries()) {
  const id=index+1;
  assert.equal(parseInt(name.slice(0,2),16),id);
  const bytes=read(name);
  const suffix=/\.([0-9a-f]{4})\.s3k$/i.exec(name);
  if(suffix) explicitBases++;
  const header=parseSong(bytes,name,suffix?parseInt(suffix[1],16):undefined);
  const address=driver.readUInt16LE(0x161a+2*index);
  if(id===0x0d) {
    // This rip inserts data after the header. The original references earlier addresses.
    const original=read(files.find(n=>/^0D .*\.9345\.s3k\.org$/i.test(n)));
    const size=6+4*bytes[2]+6*bytes[3],gap=address-header.base;
    assert.equal(gap,630);
    assert.equal(bytes.length-original.length,gap);
    assert.ok(bytes.subarray(0,size).equals(original.subarray(0,size)));
    assert.ok(bytes.subarray(size+gap).equals(original.subarray(size)));
    assert.ok(header.tracks.some(t=>t.pc<address));
  } else assert.equal(header.base,address,name);
  if(header.voice===0x17d8) globalTables++;
  else {
    assert.ok(header.offset(header.voice)+25<=bytes.length,name);
    localTables++;
  }
}
assert.deepEqual([globalTables,localTables,explicitBases],[11,39,11]);
console.log({songs:songs.length,globalTables,localTables,explicitBases});
