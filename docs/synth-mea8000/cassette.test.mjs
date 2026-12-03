// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {factoryWorkspace} from './project.js';
import {exportCassette,importCassette} from './cassette.js';
import {createPlaygroundCassetteZip} from '../playground/playground_cassette.js';
test('cassette restores both file layers, the open selections and mixer',async()=>{
  for(const auto of [true,false]) {
    const w=factoryWorkspace();
    w.setAutoSave(auto);
    w.working.writeText('/index.js','// edited');
    w.working.writeText('/new.js','// new');
    w.working.delete('/examples/noise-length.js');
    const decoded=await importCassette(exportCassette(w,'/presets/さ.json','/new.js',210));
    const restored=factoryWorkspace();
    restored.restore(decoded.snapshot);
    assert.equal(restored.autoSave,auto);
    for(const layer of ['working','saved']) {
      assert.deepEqual(restored[layer].list().map(f=>[f.path,f.data]).sort(),w[layer].list().map(f=>[f.path,f.data]).sort());
    }
    assert.deepEqual(restored.getDirtyPaths(),w.getDirtyPaths());
    assert.equal(decoded.instrument,'/presets/さ.json');
    assert.equal(decoded.script,'/new.js');
    assert.equal(decoded.volume,210);
  }
});
test('rejects a different cassette format',async()=>{
  await assert.rejects(importCassette(createPlaygroundCassetteZip([{type:'text',path:'/index.js',data:''}])),/MEA8000/);
});
