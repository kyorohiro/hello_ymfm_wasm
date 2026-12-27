// SPDX-License-Identifier: BSD-3-Clause
import {instructions} from './language.js';
import {legendInstructions} from '../project/legend.js';

const titles={ffa:'Final Fantasy Adventure',ffl1:'Sa・Ga',ffl2:'Sa・Ga 2',ffl3:'Sa・Ga 3'};
export function referenceEntries(profile,ch){
  if(!Object.hasOwn(titles,profile)||ch<1||ch>(profile==='ffl3'?4:3))return [];
  const entries=profile==='ffl1'||profile==='ffl3'?legendInstructions(profile,ch):instructions(ch,profile);
  return [...entries.values()];
}

export function bindReference(root){
  root.innerHTML=`<div class="row"><strong></strong><div></div>
    <input type="search" aria-label="Find opcode" placeholder="NOTE, $E0, volume…"></div>
    <p></p><table><thead><tr><th>Opcode</th><th>Sequence syntax</th><th>Behavior</th></tr></thead><tbody></tbody></table>`;
  const input=root.querySelector('input'),body=root.querySelector('tbody');
  let profile,channel;
  function draw(){
    body.replaceChildren();
    const query=input.value.trim().toLowerCase();
    for(const {opcode,syntax,description} of referenceEntries(profile,channel)){
      if(![opcode,syntax,description].join(' ').toLowerCase().includes(query))continue;
      const row=body.insertRow();
      for(const value of [opcode,syntax,description])row.insertCell().textContent=value;
    }
    root.querySelector('p').textContent=body.rows.length?
      'Labels end in :  ·  ; starts a comment  ·  $ marks hexadecimal.':'No matches for this channel.';
    for(const b of root.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.textContent==='CH'+channel));
  }
  input.oninput=draw;
  return (id,ch=1)=>{
    if(profile!==id)input.value='';
    profile=id;channel=ch||1;
    root.querySelector('strong').textContent=titles[id]+' · Sequence Reference';
    const group=root.querySelector('.row div');
    group.replaceChildren();
    for(let i=1;i<=(id==='ffl3'?4:3);i++){
      const b=document.createElement('button');
      b.textContent='CH'+i;b.onclick=()=>{channel=i;draw();};
      group.append(b);
    }
    draw();
  };
}
