// SPDX-License-Identifier: BSD-3-Clause
import {readFile} from 'node:fs/promises';
import {unzipSync} from '../playground/vendor/fflate.js';
import {gbsTracks} from '../synth-dmg/gbs.js';
import {observeE4,verifyCycle} from './survey_e4.mjs';
import {createGbsDriver} from '../vgm_analyzer/gbs/driver.js';
import {prepareGameboySongSource} from '../synth-dmg/song_preview.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {collect,identify,prefix,stats,modulation} from './survey.js';
import {createHash} from 'node:crypto';
const digest=data=>createHash('sha256').update(data).digest('hex');
function range(values){
  if(!values.length)return null;
  values.sort((a,b)=>a-b);
  return [values[0],values[Math.floor(values.length/2)],values.at(-1)];
}
async function survey(zip,program){
  const {tracks}=await gbsTracks(new File([await readFile(program)],program));
  if(tracks.size>64||new Set([...tracks.values()].map(t=>t.bytes)).size!==1)
    throw Error('Expected one GBS with at most 64 tracks');
  const gbs=digest(tracks.values().next().value.bytes);
  const traces=[...tracks.values()].map(t=>observeE4(t,gbs));
  const audit=traces[0]?{points:0,jumps:0}:null;
  const g=[...tracks.values()].map(({bytes,track},i)=>collect(traces[i]?.next??createGbsDriver(bytes,track),31).slice(3));
  let size=0,count=0;
  const data=await readFile(zip);
  const entries=unzipSync(new Uint8Array(data),{filter:e=>{
    if(!/\.vg[zm]$/i.test(e.name)||e.name.startsWith('__MACOSX/'))return false;
    if(++count>64||(size+=e.originalSize)>64*1024*1024)throw Error('VGM archive exceeds limits');
    return true;
  }});
  const names=Object.keys(entries).sort();
  if(names.length!==count||names.length!==g.length)throw Error('Different track counts');
  const order=[],deltas=[],errors=[],cycles=[];
  const totals={};
  let exact=0,skip=0,short=0;
  const checks=[3,13].map(r=>({r,full:0,empty:0,partial:[]}));
  function add(key,value,target=totals){
    if(typeof value==='number')target[key]=(target[key]??0)+value;
    else for(const [k,v] of Object.entries(value))add(k,v,target[key]??={});
  }
  for(const name of names){
    const source=await prepareGameboySongSource(entries[name]);
    const parser=new Ym2612VGM(source.bytes,{logger:null});
    const end=Math.min(30*44100,source.totalSamples);
    const v=collect(()=>[parser.step()]).filter(e=>e.t<end);
    const {index,delta,offset}=identify(v,g);
    if(order.includes(index+1))throw Error('Non-unique assignment');
    order.push(index+1);
    skip+=offset;
    const a=g[index];
    for(const c of checks){
      const {count,length}=prefix(v,a,c.r);
      if(!count)c.empty++;
      else if(count===length)c.full++;
      else c.partial.push([order.length,length,count]);
    }

    const shift=range([...delta])[1];
    deltas.push(shift);
    for(const d of delta)errors.push(Math.abs(d-shift));
    if(end<30*44100)short++;
    const clipped=a.filter(e=>e.t<end);
    if(v.length===clipped.length&&v.every(({t,r,v},i)=>clipped[i].t===t&&clipped[i].r===r&&clipped[i].v===v))exact++;
    add('vgm',stats(v));add('gbs',stats(clipped));
    const trace=traces[index];
    cycles.push(...modulation(clipped,points=>{
      if(!trace)return;
      const result=verifyCycle(trace,points);
      if(result==='verified'){
        audit.points+=points.length;
        for(const {tick} of points.slice(1))if(trace.rows.get(tick).jump!==null)audit.jumps++;
      }
      audit[result]=(audit[result]??0)+1;
    }));
  }
  console.log(JSON.stringify({vgmZip:digest(data),gbs,
    audit,order,exact,short,skip,checks,shift:range(deltas),pairs:errors.length,residual:range(errors),
    totals,cycles:cycles.length,delay:range(cycles.map(c=>c.delay)),span:range(cycles.map(c=>c.span)),depth:range(cycles.map(c=>c.depth))}));
}
if(process.argv.length<4||process.argv.length%2)throw Error('Expected pairs of VGM ZIP and GBS/ZIP');
for(let i=2;i<process.argv.length;i+=2)await survey(process.argv[i],process.argv[i+1]);
