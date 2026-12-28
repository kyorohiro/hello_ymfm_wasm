// SPDX-License-Identifier: BSD-3-Clause
import {installSpuFileContextMenu} from '../synth-spu/file_context_menu.js';
import {hex} from './driver.js';
import {soundReferences} from './sound_links.js';

export function mountMenus({showView,showError,download}) {
  const get=id=>document.getElementById(id);
  const menu=get('projectMenu');
  const click=id=>()=>get(id).click();
  get('menuNew').onclick=click('newProject');
  get('menuEffects').onclick=()=>{
    showView('effects');
    get('openEffects').click();
  };
  menu.addEventListener('click',e=>{
    if(e.target.closest('button')) menu.open=false;
  });
  document.addEventListener('pointerdown',e=>{
    if(!menu.contains(e.target)) menu.open=false;
  });
  document.addEventListener('focusin',e=>{
    if(!menu.contains(e.target)) menu.open=false;
  });
  window.addEventListener('keydown',e=>{
    if(menu.open && e.key==='Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      menu.open=false;
      menu.querySelector('summary').focus();
    }
  },true);

  let current;
  function actions(path) {
    const items=[];
    const add=(id,label,run,disabled=false)=>items.push({id,label,run,disabled});
    if(path==='/') {
      add('new','New project…',click('newProject'));
      add('import','Open .sm2 / ZIP / driver…',click('open'),get('open').disabled);
      add('save','Save Project ZIP',click('saveProject'),get('saveProject').disabled);
      return items;
    }
    const {project,buttons,changeStructure}=current;
    const js=path==='index.js', seq=path==='sequence.hex';
    const open=js?click('indexJS'):()=>buttons.get(path).click();
    const file=seq && project.listing || project.files.get(path);
    add('open','Open',open);
    if(!js && !seq) {
      const {refs}=soundReferences(project,path);
      add('reference','Go to first reference',()=>{open();get('goUse').click();},!refs.length);
    }
    if(path.startsWith('fm/')) {
      const count=[...buttons.keys()].filter(name=>name.startsWith('fm/')).length;
      add('duplicate','Duplicate as VOICE $'+hex(count),()=>{
        open();
        changeStructure(project.duplicateVoice);
      },count>=256 || file.text!==file.draft);
      if(count>1 && path==='fm/'+hex(count-1)+'.hex')
        add('remove','Remove VOICE $'+hex(count-1)+'…',()=>{
          if(!confirm('Remove '+path+'?')) return;
          open();
          changeStructure(project.removeVoice);
        },file.text!==file.draft);
    }
    add('copy','Copy path',async()=>{
      try { await navigator.clipboard.writeText(path); }
      catch { prompt('Copy path',path); return; }
      get('status').textContent='Copied '+path;
    });
    const name=seq && project.listing?'sequence.seq':path.split('/').pop();
    add('download','Download '+name,()=>download(name,js?project.code:file.draft));
    if(!js && file.text!==file.draft)
      add('discard','Discard draft…',()=>{
        if(confirm('Discard edits to '+path+'?')) {open();get('revert').click();}
      });
    return items;
  }
  const context=installSpuFileContextMenu({
    root:get('sidebar'),closeOnScroll:false,getActions:actions,onError:showError,
    onAction:(id,path)=>actions(path).find(item=>item.id===id).run()
  });
  return data=>{context.close();current=data;};
}
