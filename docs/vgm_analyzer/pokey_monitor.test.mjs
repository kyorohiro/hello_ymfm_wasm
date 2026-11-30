import test from 'node:test';
import assert from 'node:assert/strict';
import {createPokeyDacCursor,mountPokeyMonitor} from './pokey_monitor.js';

function element() {
  return {children: [], append(...children) {this.children.push(...children);}, replaceChildren(...children) {this.children = children;}};
}
test('POKEY monitor renders both chips without audio feedback and reset retains only external mute state', () => {
  const previous = globalThis.document;
  globalThis.document = {createElement: element};
  try {
    const root = element(), muted = new Set([4]);
    const monitor = mountPokeyMonitor(root, {isMuted: ch => muted.has(ch)});
    monitor.load({pokeyClock: 1789773 | 0x40000000});
    assert.equal(root.children.length, 3);
    assert.equal(root.children[0].children[0].textContent, 'POKEY 1');
    assert.equal(root.children[1].children[0].textContent, 'POKEY 2');
    monitor.write(0, 71, 1); monitor.write(1, 0xac, 1); monitor.write(9, 0, 1);
    // No synchronous render/audio dispatch is done by the register hook.
    assert.match(root.children[1].children[2].textContent, /Volume 0\/15/);
    monitor.render();
    assert.match(root.children[1].children[2].textContent, /CH1 · Muted · Tone/);
    assert.match(root.children[1].children[2].textContent, /Volume 12\/15/);
    assert.match(root.children[1].children[2].textContent, /Hz\)/);
    assert.match(root.children[1].children[1].textContent, /STIMER writes 1/);
    assert.match(root.children[0].children[2].textContent, /Volume 0\/15/);
    monitor.reset();
    assert.ok(monitor.describe().every(ch => ch.volume === 0));
    assert.match(root.children[1].children[2].textContent, /Muted/);
    assert.match(root.children[1].children[1].textContent, /STIMER writes 0/);
    monitor.load({pokeyClock: 1789790});
    assert.equal(root.children.length, 2);
    assert.equal(monitor.describe().length, 4);
    assert.equal(root.children[0].children[0].textContent, 'POKEY');
  } finally {globalThis.document = previous;}
});

test('DAC stream levels follow their chip, channel and partial waits across ring wrap and rewind',()=>{
  const header=Buffer.alloc(256);
  header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
  header.writeUInt32LE(0x40000000+1789773,0xb0);
  const commands=[0xbb,1,0xaf,0xbb,0x87,0x1f,0x61,0x3a,0x11,
    0x67,0x66,0,3,0,0,0,0x15,0x1a,0xaf,
    0x90,0,0x9e,0,5,0x91,0,0,1,0,0x92,0,0x11,0x2b,0,0,
    0x93,0,0,0,0,0,1,3,0,0,0,0x61,20,0,0x66];
  const buffer=Buffer.concat([header,Buffer.from(commands)]);buffer.writeUInt32LE(buffer.length-4,4);
  const second=createPokeyDacCursor(buffer,1);
  for(const end of [4430,4414,4430]){
    const {rings}=second.read(end);
    assert.equal(rings[2][0],Math.fround(5/15));
    if(end===4430){
      assert.equal(rings[2][4],Math.fround(10/15));
      assert.equal(rings[2][8],0);
    }
    assert(rings[0].every(x=>x===0));assert(rings[3].every(x=>x===1));
  }
  assert(createPokeyDacCursor(buffer,0).read(4430).rings.every(r=>r.every(x=>x===0)));
});
