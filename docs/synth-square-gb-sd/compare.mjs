// SPDX-License-Identifier: BSD-3-Clause
import {readFile} from 'node:fs/promises';
import {gbsTracks} from '../synth-dmg/gbs.js';
import {analyze} from './observe.js';
for(const name of process.argv.slice(2)){
  const {tracks}=await gbsTracks(new File([await readFile(name)],name));
  const results=[...tracks.values()].map(t=>analyze(t,30));
  const sum=f=>results.reduce((n,r)=>n+f(r),0);
  console.log(name,tracks.size,sum(r=>r.waveBytes));
  for(let i=0;i<4;i++)console.log(i+1,...['triggers','after','duty','levelWrites','pitch'].map(k=>sum(r=>r.channels[i][k])));
}
