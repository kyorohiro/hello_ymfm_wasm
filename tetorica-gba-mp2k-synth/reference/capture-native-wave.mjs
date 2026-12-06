// SPDX-License-Identifier: BSD-3-Clause
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const [klonoa,guilty]=process.argv.slice(2);
if (!klonoa || !guilty) throw Error('Pass local Klonoa and Guilty Gear GSF archives');
const cases=[];
for (const [archive,track,driver] of [[klonoa,'01b Title.minigsf','klonoa'],[guilty,'01 Soul Dealer.minigsf','guilty']]) {
  const modes=['wave-switch','wave-repeat','wave-duet',...Array.from({length:16},(_,s)=>'wave-env-0-0-'+s+'-0-short'),
    ...Array.from({length:7},(_,r)=>'wave-env-0-0-8-'+(r+1)+'-short'),
    'wave-env-1-2-5-3-long','wave-env-2-0-6-1-short','wave-env-0-2-5-4-again'];
  for (const mode of modes) {
    const env=mode.startsWith('wave-env');
    const rows=execFileSync(process.execPath,[capture,archive,track,env?'98':'28','1',mode],
      {encoding:'utf8',maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']}).trim().split('\n').map(l=>l.split(','));
    const base=Number(mode==='wave-duet'?rows.find(r=>r[1]==='Q' && +r[2]===2)[0]:rows.find(r=>r[1]==='W' && +r[2]===144)[0]);
    const writes=rows.filter(r=>r[1]==='W' && +r[0]>500000).map(([clock,,addr,value])=>[Math.round((clock-base)/280896),+addr,+value]);
    const start=Number(rows.find(r=>r[1]==='N' && +r[3]>=0)?.[0]);
    const window=Number.isFinite(start)?500:0;
    const output=rows.filter(r=>r[1]==='O').map(r=>[+r[0],+r[3]]);
    const first=output.filter(([t])=>t<=start).at(-1);
    const edges=first?[[0,first[1]],...output.filter(([t])=>t>start && t<start+window)
      .map(([t,value])=>[t-start,value])]:[];
    const tableBase=driver==='klonoa'?0x08117c48:0x08743c20;
    const levels=rows.filter(r=>r[1]==='L').map(([clock,,address,code])=>[Math.round((clock-base)/280896),address-tableBase,+code]);
    // Measure the output inside each update away from CPU register writes.
    const peaks=[];
    let cursor=0, value=0;
    const duration=mode.endsWith('again')?160:env?(mode.endsWith('short')?104:192):20;
    for (let tick=0;tick<duration;tick++) {
      const begin=Math.round((base+tick*280896)*48000/16777216)+120, end=begin+560;
      while (cursor<output.length && output[cursor][0]<=begin) value=output[cursor++][1];
      let peak=Math.abs(value);
      while (cursor<output.length && output[cursor][0]<end) {
        value=output[cursor++][1];
        peak=Math.max(peak,Math.abs(value));
      }
      peaks.push(peak);
    }
    cases.push({driver,mode,writes,levels,edges,peaks});
  }
}
console.log('[\n'+cases.map(c=>JSON.stringify(c)).join(',\n')+'\n]');
