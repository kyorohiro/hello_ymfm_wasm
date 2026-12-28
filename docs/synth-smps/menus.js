// SPDX-License-Identifier: BSD-3-Clause
import {installSpuFileContextMenu} from '../synth-spu/file_context_menu.js';
import {changeDocuments} from './workspace.js';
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

  let current,clipboard,opened;
  const expandedByProject=new WeakMap();
  const directory=path=>path.slice(0,path.lastIndexOf('/')+1);
  const basename=path=>path.slice(path.lastIndexOf('/')+1);
  function openDocument(path) {
    const {project,mark}=current;
    opened=path;
    showView('document');
    get('documentPath').textContent=path;
    const editor=get('documentText');
    editor.value=project.documents.get(path);
    editor.oninput=()=>{ project.documents.set(path,editor.value); mark(); };
    current.nodes.get(path).setAttribute('aria-pressed','true');
  }
  function refresh() {
    const {project,effects}=current;
    const nodes=current.nodes=new Map(),files=get('files');
    if(!expandedByProject.has(project)) expandedByProject.set(project,new Set());
    const expanded=expandedByProject.get(project);
    files.querySelectorAll(':scope > [data-extra]').forEach(n=>n.remove());
    const root=document.createElement('div');
    root.dataset.extra='';
    get('indexJS').after(root);
    function folder(parent,path) {
      const d=document.createElement('details'),summary=document.createElement('summary');
      summary.dataset.filePath=path;
      summary.textContent=basename(path)+'/';
      d.open=expanded.has(path);
      d.ontoggle=()=>{if(d.isConnected) d.open?expanded.add(path):expanded.delete(path);};
      d.append(summary);
      parent.append(d);
      nodes.set(path,summary);
      return d;
    }
    function file(parent,path,run) {
      const b=document.createElement('button');
      b.dataset.filePath=path;
      b.textContent=basename(path);
      b.onclick=run;
      parent.append(b);
      nodes.set(path,b);
    }
    if(project.effects) {
      const d=folder(root,'sfx');
      d.firstChild.textContent+=' ('+project.effects.effects.length+')';
      project.effects.effects.forEach((effect,i)=>{
        const path='sfx/'+effect.name;
        file(d,path,()=>{
          showView('effects');
          effects.open(i);
          nodes.get(path).setAttribute('aria-pressed','true');
        });
      });
    }
    const parents=new Map([['',root]]);
    for(const path of [...project.documents.keys()].sort()) {
      const parent=parents.get(directory(path));
      if(project.documents.get(path)===null) parents.set(path+'/',folder(parent,path));
      else file(parent,path,()=>openDocument(path));
    }
  }
  function change(path,target,copy=false,value) {
    const {project,mark}=current;
    project.documents=changeDocuments(project.documents,path,target,copy,value);
    mark();
    refresh();
    if(target!==null) {
      const node=current.nodes.get(target);
      for(let el=node.parentElement;el;el=el.parentElement) if(el.tagName==='DETAILS') el.open=true;
      if(project.documents.get(target)!==null) node.click();
      node.scrollIntoView({block:'nearest'});
    }
    if(!get('documentPanel').hidden && !project.documents.has(opened)) showView('project');
  }
  function create(prefix,dir) {
    const path=prompt(dir?'New folder':'New file',prefix+(dir?'folder':'notes.txt'));
    if(path) change(null,path,false,dir?null:'');
  }
  function actions(path) {
    const items=[];
    const add=(id,label,run,disabled=false)=>items.push({id,label,run,disabled});
    if(!current) return items;
    const {project,buttons,changeStructure,nodes}=current;
    const doc=project.documents.has(path),folder=doc && project.documents.get(path)===null;
    const fx=path.startsWith('sfx/');
    if(path==='sfx') {
      add('effects','Open SFX',()=>showView('effects'));
      add('import','Open .sfx files…',click('menuEffects'));
      return items;
    }
    const prefix=folder?path+'/':doc?directory(path):'';
    if(!fx) {
      add('file','New file…',()=>create(prefix,false));
      add('folder','New folder…',()=>create(prefix,true));
      add('paste','Paste…',()=>{
        const target=prompt('Paste as',prefix+clipboard.name);
        if(target) change(null,target,false,clipboard.text);
      },!clipboard);
    }
    if(path==='/') {
      add('new','New project…',click('newProject'));
      add('import','Open .sm2 / ZIP / driver…',click('open'),get('open').disabled);
      add('save','Save Project ZIP',click('saveProject'),get('saveProject').disabled);
      return items;
    }
    const js=path==='index.js', seq=path==='sequence.hex';
    const open=js?click('indexJS'):()=> (nodes.get(path)??buttons.get(path)).click();
    const file=seq && project.listing || project.files.get(path);
    const name=seq && project.listing?'sequence.seq':basename(path);
    const data=fx?project.effects.effects.find(e=>e.name===name).bytes:
      doc?project.documents.get(path):js?project.code:file.draft;
    add('open','Open',open);
    if(!folder) {
      add('copyFile','Copy',()=>{
        clipboard={name:fx?name+'.hex':name,text:fx?Array.from(data,b=>hex(b)).join(' '):data};
        get('status').textContent='Copied '+path+' · Paste into Files';
      });
      add('download','Download '+name,()=>download(name,data));
    }
    add('copy','Copy path',async()=>{
      try { await navigator.clipboard.writeText(path); }
      catch { prompt('Copy path',path); return; }
      get('status').textContent='Copied '+path;
    });
    if(fx) return items;
    if(doc) {
      for(const [id,label] of [['duplicate','Duplicate…'],['rename','Rename / move…']])
        add(id,label,()=>{
          const target=prompt(label,id==='duplicate'?directory(path)+'copy-'+name:path);
          if(target && target!==path) change(path,target,id==='duplicate');
        });
      add('delete','Delete…',()=>{
        if(confirm('Delete '+path+(folder?' and its contents':'')+'?')) change(path,null);
      });
      return items;
    }
    if(!js && !seq) {
      add('pasteDraft','Paste into '+path+' as draft…',()=>{
        if(!confirm('Replace the draft for '+path+'? Apply to use it in playback.')) return;
        file.draft=clipboard.text;
        current.mark();
        open();
        get('editor').oninput();
      },!clipboard);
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
  for(const id of ['newFolder','newFile']) get(id).onclick=()=>{
    try { create('',id==='newFolder'); } catch(error) { showError(error); }
  };
  return data=>{
    context.close();
    current=data;
    get('newFolder').disabled=get('newFile').disabled=!data;
    return refresh;
  };
}
