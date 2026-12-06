// SPDX-License-Identifier: BSD-3-Clause
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const archive=process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const dual=process.argv[3]==='two-players';
const cases=[];
for (const type of [1,2,3,4]) for (const first of [0,1]) for (const priority of [2,8,12]) {
  for (const release of [false,true]) for (const same of [false,true]) {
    for (const bg of dual?[0,1]:[null]) {
      const role=first===bg?'bg':'fx';
      const mode=dual ? ['players',bg?'fx-first':'bg-first','psg',type,role,release?'release':'hold',priority].join('-')+(same?'-same':'') :
        ['psg-priority',type,release?'release':'hold',priority,first?'second':'first'].join('-')+(same?'-same':'');
      const rows=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','24','1',mode],
        {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim().split('\n').map(row=>row.split(','));
      const left=16<<(type-1), right=1<<(type-1);
      const base=Number(rows.find(r=>r[1]==='G' && +r[2]===129 && +r[3]===(dual && first!==bg?right:left))[0]);
      const events=[];
      for (const [clock,event,addr,value,priorityByte] of rows) {
        const tick=Math.round((clock-base)/280896);
        if (tick<0 || tick>=48) continue;
        if (event==='C') events.push([tick,'state',+addr,+value,+priorityByte]);
        if (event==='G' && +addr===129) {
          if (+value!==left && +value!==right) throw Error(mode+' unexpected routing '+value);
          events.push([tick,'owner',+value===left?(bg??first):1-(bg??first)]);
        }
        if (event==='T') events.push([tick,'trigger',+value]);
      }
      cases.push({type,first,priority,release,same,...(dual?{bg}:{}),events});
    }
  }
}
console.log('[\n'+cases.map(c=>JSON.stringify(c)).join(',\n')+'\n]');
