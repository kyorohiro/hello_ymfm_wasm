// SPDX-License-Identifier: BSD-3-Clause
function node(tag,text){
  const element=document.createElement(tag);
  if(text!==undefined)element.textContent=text;
  return element;
}

export function referencePanel(toggle,panel,{title,entries,start,openTypes,copyGuide}){
  const heading=node('strong'), search=node('input'), list=node('div');
  search.type='search';
  const tools=node('div');
  tools.className='ref-tools';
  for(const [label,action] of [['.d.ts',openTypes],['Copy for AI',copyGuide]]){
    const button=node('button',label);
    button.onclick=action;
    tools.append(button);
  }
  panel.append(heading,search,list,tools);
  let rows=[];
  function filter(){
    list.replaceChildren();
    const q=search.value.trim().toLowerCase();
    if(!q){
      const first=node('details');
      first.append(node('summary','Getting started'),node('p',start().help),node('pre',start().example));
      list.append(first);
    }
    let lastGroup;
    for(const row of rows){
      const {title,tag,syntax,help,detail,bytes}=row;
      if(q && ![row.group,syntax,help,tag,detail,...bytes??[]].join(' ').toLowerCase().includes(q))continue;
      if(row.group && row.group!==lastGroup){
        list.append(node('h3',row.group));
        lastGroup=row.group;
      }
      const entry=node('details'),summary=node('summary',title);
      if(tag)summary.append(node('small',tag));
      entry.append(summary,node('pre',syntax),node('p',help));
      if(detail)entry.append(node('pre',detail));
      list.append(entry);
    }
    if(!list.childElementCount)list.append(node('p','No matches'));
    list.scrollTop=0;
  }
  function refresh(){
    if(panel.hidden)return;
    heading.textContent=title();
    search.placeholder='Search '+title();
    search.setAttribute('aria-label',search.placeholder);
    rows=entries();
    filter();
  }
  search.oninput=filter;
  function togglePanel(){
    panel.hidden=!panel.hidden;
    toggle.setAttribute('aria-expanded',String(!panel.hidden));
    refresh();
  }
  toggle.onclick=togglePanel;
  panel.onkeydown=e=>{
    if(e.key==='Escape' && !search.value){togglePanel();toggle.focus();}
  };
  return refresh;
}

export function referenceFiles(dialog,files){
  const text=dialog.querySelector('textarea'),status=dialog.querySelector('output');
  let current;
  function show(key,message=''){
    current=files[key];
    dialog.querySelector('strong').textContent=current.name;
    text.value=current.content;
    status.textContent=message;
    dialog.showModal();
    text.scrollTop=0;
  }
  async function copy(file,button){
    try{
      await navigator.clipboard.writeText(file.content);
      if(button){
        button.textContent='Copied';
        setTimeout(()=>button.textContent='Copy for AI',1600);
      }else status.textContent='Copied';
    }catch{
      if(button)show('guide');
      text.focus();
      text.select();
      status.textContent='Press Ctrl+C or Cmd+C to copy.';
    }
  }
  dialog.querySelector('#refClose').onclick=()=>dialog.close();
  dialog.querySelector('#refCopy').onclick=()=>copy(current);
  dialog.querySelector('#refSave').onclick=()=>{
    const a=node('a');
    a.download=current.name;
    a.href=URL.createObjectURL(new Blob([current.content],{type:'text/plain;charset=utf-8'}));
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  return {show,copyGuide:e=>copy(files.guide,e.currentTarget)};
}
