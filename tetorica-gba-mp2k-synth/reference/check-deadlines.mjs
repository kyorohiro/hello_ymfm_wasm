// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const archive = process.argv[2];
if (!archive) throw Error('Pass the local AKLE Klonoa ZIP');
const capture = fileURLToPath(new URL('./capture.mjs', import.meta.url));

function summarize(text, length, voices) {
  const rows = text.trim().split('\n').map(line => line.split(','));
  let worst = Infinity, late = 0, missing = 0, checked = 0, outside = 0;
  for (const side of ['0', '1']) {
    const stores = rows.filter(([op,ch,,,,,,sig]) =>
      op === 'S' && ch === side && sig === '68736d53')
      .map(([, , pos,end,start,finish,count]) =>
        ({pos:+pos,end:+end,start:+start,finish:+finish,count:+count}));
    const full = stores.filter(s => s.count === voices);
    assert.ok(full.length >= 12, 'expected a sustained full-voice interval');
    for (const s of full) {
      assert.equal(s.pos % length, 0);
      assert.equal(s.end - s.pos, length);
    }
    // Drop warmup and the capture tail. Use the actual DMA address on each
    // visit; a late or missing producer must not roll into the next ring lap.
    const lower = full[10].finish, upper = full.at(-2).start;
    const previous = new Map();
    let compared = 0;
    for (const [op,ch,offset,time] of rows) {
      if (op !== 'D' || ch !== side) continue;
      const pos = +offset, clock = +time, since = previous.get(pos);
      previous.set(pos, clock);
      if (clock < lower || clock > upper) continue;
      if (pos + length > 1584) { outside++; continue; }
      assert.ok(since !== undefined, 'missing first ring lap');
      const candidates = stores.filter(s => s.pos === pos && s.start > since && s.start <= clock);
      if (!candidates.length) { missing++; continue; }
      assert.equal(candidates.length, 1, 'ambiguous buffer generation');
      assert.equal(candidates[0].count, voices);
      const margin = clock - candidates[0].finish;
      worst = Math.min(worst, margin);
      if (margin <= 0) late++;
      compared++;
    }
    assert.ok(compared >= 8, 'too few matched DMA visits');
    checked += compared;
  }
  return {worst,late,missing,checked,outside};
}

console.log('length,mode,loop,rate,voices,matched,late,no_new_write,outside_full_blocks,minimum_margin_cycles');
for (const length of [224,448,704]) {
  for (const [mode,loop,rate] of [
    ['fixed',256,1], ['pitched',256,1], ['fixed',1,1], ['pitched',1,1], ['pitched',1,4]
  ]) {
    for (let voices=1; voices<=12; voices++) {
      const prefix = length === 224 ? '' : 'f'+length+'-';
      const name = prefix+'deadline-'+[mode,voices,loop,rate].join('-');
      const trace = execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','48','1',name],
        {encoding:'utf8',stdio:['ignore','pipe','pipe']});
      const r = summarize(trace,length,voices);
      // Measured boundary of this fingerprint and stimulus, at steady polyphony.
      const crosses = (mode === 'fixed' && loop === 1 && length === 704 && voices >= 11)
        || (mode === 'pitched' && rate === 4 &&
          ((length === 448 && voices >= 11) || (length === 704 && voices >= 8)));
      assert.equal(r.late > 0, crosses, name);
      assert.equal(r.missing, 0, name);
      console.log([length,mode,loop,rate,voices,r.checked,r.late,r.missing,r.outside,r.worst].join(','));
    }
  }
}
