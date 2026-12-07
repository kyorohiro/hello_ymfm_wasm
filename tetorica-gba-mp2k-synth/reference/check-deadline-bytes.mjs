// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const archive = process.argv[2];
if (!archive) throw Error('Pass the local Klonoa ZIP');
const capture = fileURLToPath(new URL('./capture.mjs', import.meta.url));

function compare(trace, length, voices) {
  const sides = Array.from({length:2}, () => ({updates:[], visits:[]}));
  for (const line of trace.trimEnd().split('\n')) {
    const [op, side, a, b, c, d, e, sig] = line.split(',');
    const {updates, visits} = sides[+side];
    if (op === 'S' && sig === '68736d53') {
      assert.equal(+b - +a, length);
      updates.push({pos:+a, start:+c, end:+d, voices:+e});
    } else if (op === 'F') {
      const update = updates.at(-1);
      assert.equal(update.start, +a);
      update.bytes = Buffer.from(b, 'hex');
      assert.equal(update.bytes.length, length);
    } else if (op === 'D') {
      visits.push({pos:+a, time:+b, bytes:[]});
    } else if (op === 'P') {
      const visit = visits.at(-1);
      if (visit) visit.bytes.push([+a, +c, +b]);
    }
  }
  return sides.map(({updates, visits}) => {
    const full = updates.filter(u => u.voices === voices);
    const lower = full[10].end, upper = full.at(-2).start;
    let blocks=0, late=0, compared=0, different=0, previousValue=0, longest=0, outside=0, changed=0;
    let first='-', worst=Infinity, repeats=0, replayBytes=0, outsideNonzero=0, overwritten=0, equalsNext=0;
    const previousVisit = new Map();
    for (const visit of visits) {
      const since = previousVisit.get(visit.pos);
      previousVisit.set(visit.pos, visit.time);
      if (visit.time < lower || visit.time > upper) continue;
      if (visit.pos + length > 1584) {
        outside += visit.bytes.length;
        outsideNonzero += visit.bytes.filter(([,value]) => value !== 0).length;
        continue;
      }
      const generations = updates.filter(u => u.pos === visit.pos && u.start <= visit.time);
      const current = generations.at(-1), prior = generations.at(-2);
      assert.equal(current.voices, voices);
      assert.ok(prior && since !== undefined);
      if (current.start <= since) {
        repeats++;
        replayBytes += visit.bytes.length;
      }
      if (!current.bytes.equals(prior.bytes)) changed++;
      blocks++;
      worst = Math.min(worst, visit.time-current.end);
      if (visit.time <= current.end) late++;
      const next = updates.find(u => u.pos === visit.pos && u.start > visit.time);
      let run=0, last=-2;
      for (const [address, value, clock] of visit.bytes) {
        const offset = address - visit.pos;
        assert.ok(offset >= 0 && offset < length && offset > last);
        compared++;
        if (value !== current.bytes[offset]) {
          const newer = next && next.start <= clock;
          assert.ok(clock <= current.end || newer, 'stable byte differs');
          if (newer) {
            overwritten++;
            if (value === next.bytes[offset]) equalsNext++;
          }
          if (first === '-') first = offset;
          different++;
          if (value === prior.bytes[offset]) previousValue++;
          run = offset === last+1 ? run+1 : 1;
          longest = Math.max(longest,run);
        } else run=0;
        last=offset;
      }
      assert.equal(visit.bytes.length, length);
    }
    assert.ok(changed > 0 && blocks >= 8);
    return [blocks,late,worst,changed,compared,different,previousValue,first,longest,repeats,replayBytes,outside,outsideNonzero,overwritten,equalsNext];
  });
}

console.log('length,mode,source_rate_factor,voices,fifo,blocks,late,min_margin,changed_blocks,accepted_bytes,different,equal_previous,first_offset,longest_run,unrefreshed_blocks,replay_bytes,outside_bytes,outside_nonzero,new_write_overlap,equal_next');
for (const [length,mode,rate,limit] of [[704,'fixed',1,11],[448,'pitched',4,11],[704,'pitched',4,8]]) {
  for (const voices of [limit-1,limit]) {
    const name = 'f'+length+'-deadline-'+mode+'-'+voices+'-1-'+rate+'-marker';
    const trace = execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','48','1',name],
      {encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:32*1024*1024});
    for (const [side,result] of compare(trace,length,voices).entries()) {
      assert.equal(result[1] > 0, voices === limit, name);
      const expectedRun = voices === limit && length === 448 ? 432 : 0;
      assert.equal(result[8], expectedRun, name);
      assert.equal(result[5], expectedRun * 14, name);
      assert.equal(result[6], 0, name);
      assert.equal(result[13], result[5], name);
      assert.equal(result[14], 0, name);
      assert.equal(result[11] > 0, voices === limit, name);
      console.log([length,mode,rate,voices,'AB'[side],...result].join(','));
    }
  }
}
