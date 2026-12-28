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
  get('menuSonic1Effects').onclick=()=>{
    showView('effects');
    get('openEffectROM').click();
  };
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
    const game=project.collection,key=game??project;
    if(!expandedByProject.has(key)) expandedByProject.set(key,new Set(game?['songs','tables']:['sequences','tables','tables/fm']));
    const expanded=expandedByProject.get(key);
    const other=current.other=new Map();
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
    if(game) {
      const songs=folder(root,'songs');
      songs.firstChild.textContent+=' ('+game.songs.length+')';
      for(const {project:p} of game.songs) {
        const dir=folder(songs,p.folder);
        if(p===project) {
          dir.firstChild.setAttribute('aria-current','true');
          dir.open=true;
        }
        let fm;
        for(const id of p.files.keys()) {
          if(id!=='sequence.hex' && !id.startsWith('fm/')) continue;
          const parent=id==='sequence.hex'?dir:(fm??=folder(dir,p.folder+'/fm'));
          if(p===project) parent.append(current.buttons.get(id));
          else {
            const path=p.folder+'/'+id;
            const data=id==='sequence.hex' && p.listing || p.files.get(id);
            file(parent,path,()=>current.switchSong(p,id));
            if(data.text!==data.draft) nodes.get(path).textContent+=' *';
            other.set(path,{data,name:id==='sequence.hex' && p.listing?'sequence.seq':basename(id)});
          }
        }
      }
    } else folder(root,'sequences').append(current.buttons.get('sequence.hex'));
    const tables=folder(root,'tables');
    const banks=new Map();
    for(const [id,button] of current.buttons) {
      if(id==='sequence.hex' || (game && id.startsWith('fm/'))) continue;
      const name='tables/'+id.split('/')[0];
      if(!banks.has(name)) banks.set(name,folder(tables,name));
      banks.get(name).append(button);
    }
    // FM6 songs have no usable DAC slot. Keep the game bank visible and
    // open a DAC song explicitly, without attaching a DAC to the FM6 song.
    const drumProject=project.samples?project:game?.owner;
    if(game && drumProject?.samples && !project.samples) {
      const dir=folder(tables,'tables/dac');
      dir.firstChild.textContent+=' · FM6 in use';
      for(const [id,data] of drumProject.files) if(id.startsWith('dac/')) {
        const path='tables/'+id;
        file(dir,path,()=>current.switchSong(drumProject,id));
        nodes.get(path).title='Open with '+drumProject.folder;
        other.set(path,{data,name:basename(id)});
      }
    }
    if(!tables.querySelector('details')) tables.remove();
    if(game && drumProject?.samples?.size) {
      const samples=folder(root,'samples');
      for(const [id,pcm] of drumProject.samples) {
        const path='samples/'+hex(id)+'.pcm';
        const drum=[...drumProject.song.dac].find(([,row])=>row.id===id);
        file(samples,path,()=>{
          if(drum) get('files').querySelector('[data-file-path="tables/dac/'+hex(drum[0])+'.hex"]').click();
          else get('status').textContent=path+' · Unassigned · '+pcm.length+' samples';
        });
        nodes.get(path).title=drum?'Open first assigned drum':'Unassigned';
      }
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
    if(project.collection && target && /^(songs|samples)(\/|$)/i.test(target))
      throw Error('Reserved game folder: '+target);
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
    if(!project.documents.has(path) && path!=='sfx' && nodes.get(path)?.tagName==='SUMMARY') {
      const d=nodes.get(path).parentElement;
      add('toggle',d.open?'Collapse':'Expand',()=>{d.open=!d.open;});
      add('copy','Copy path',()=>navigator.clipboard.writeText(path+'/'));
      return items;
    }
    const doc=project.documents.has(path),folder=doc && project.documents.get(path)===null;
    const display=path;
    if(!doc && project.collection) {
      const sibling=current.other.get(path);
      if(sibling || path.startsWith('samples/')) {
        const name=sibling?.name??basename(path);
        const data=sibling?sibling.data.draft:project.collection.owner.samples.get(parseInt(name,16));
        add('open','Open',()=>nodes.get(path).click());
        if(sibling) add('copyFile','Copy',()=>{clipboard={name,text:data};});
        add('download','Download '+name,()=>download(name,data));
        add('copy','Copy path',()=>navigator.clipboard.writeText(path));
        return items;
      }
      if(path.startsWith(project.folder+'/')) path=path.slice(project.folder.length+1);
    }
    if(!doc) path=path.replace(/^(sequences|tables)\//,'');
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
        get('status').textContent='Copied '+display+' · Paste into Files';
      });
      add('download','Download '+name,()=>download(name,data));
    }
    add('copy','Copy path',async()=>{
      try { await navigator.clipboard.writeText(display); }
      catch { prompt('Copy path',display); return; }
      get('status').textContent='Copied '+display;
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
      add('pasteDraft','Paste into '+display+' as draft…',()=>{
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
