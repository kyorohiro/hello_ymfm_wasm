// SPDX-License-Identifier: BSD-3-Clause
import {installSpuFileContextMenu} from '../../synth-spu/file_context_menu.js';
import {parentPath,destination,tableKind} from './paths.js';
import {legendRole} from './legend_tables.js';
import {fileChange} from './file_actions.js';
import {instrumentFile} from './instruments.js';
import {exampleEffect} from './effects.js';

export function bindFileMenu(root,{project,update,attack,add}){
  const histories=new WeakMap();
  const history=()=>{
    const entry=project();
    if(!histories.has(entry))histories.set(entry,[]);
    return histories.get(entry);
  };
  function commit(change,focus){
    const result=fileChange(project().fs,change);
    const log=history();
    log.push({undo:result.undo,focus:change.from});
    if(log.length>20)log.shift();
    update(result.fs,focus,change);
  }
  const folder=p=>p.endsWith('/')?p:parentPath(p);
  const fixed=p=>p==='/'||p==='/project.json'||p.endsWith('/')&&
    !project().fs.list().some(f=>f.path.startsWith(p));
  const menu=installSpuFileContextMenu({root,closeOnScroll:false,onError:e=>alert(e.message),
    getActions(p){
      const lock=fixed(p)||p==='/index.js';
      const lastSong=!project().fs.list().some(f=>
        f.path.endsWith('.seq')&&!(p.endsWith('/')?f.path.startsWith(p):f.path===p));
      return [
        ['undo','Undo file operation',!history().length],
        ['duplicate','Duplicate',fixed(p)],['rename','Rename…',lock],['delete','Delete',lock||lastSong],
        ['new','New instrument…'],['code','New JavaScript file…'],['sequence','New sequence…'],
        ['effect','New SFX…'],['table','New table…'],
        ['folder','New folder…']
      ].map(([id,label,disabled])=>({id,label,disabled}));
    },
    onAction(id,p){
      const {fs,profile}=project();
      if(id==='undo'){
        const log=history(),last=log.at(-1),next=last.undo(fs);
        log.pop();update(next,last.focus,{});return;
      }
      if(id==='delete'){
        if(confirm('Delete '+p+'? References in Code and sequences are not rewritten.'))
          commit({action:id,from:p});
        return;
      }
      const dir=folder(p);
      if(id==='table'){
        const role=tableKind(p)==='driver'?legendRole(p):null;
        const kind=['volume','wave','vibrato'].includes(role)?role:tableKind(p)??/^\/tables\/(volume|vibrato|wave|driver)\//.exec(dir)?.[1]??
          (['ffl1','ffl3'].includes(profile)?'driver':prompt('Table type · volume, vibrato or wave','volume'));
        if(!kind)return;
        if(!['volume','vibrato','wave','driver'].includes(kind))throw Error('Unknown table type');
        return add(kind,dir);
      }
      if(id==='sequence')return add('sequences',dir);
      if(id==='rename'||id==='duplicate'){
        const group=p.endsWith('/'),src=p.replace(/\/$/,'');
        const parent=parentPath(src);
        const ext=group?'':src.slice(src.lastIndexOf('.'));
        const name=src.slice(parentPath(src).length,ext?-ext.length:undefined);
        let to;
        if(id==='rename'){
          const value=prompt('Rename or move · enter a name or /path. References are not rewritten.',name)?.trim();
          if(!value)return;
          to=destination(parent,value,ext)+(group?'/':'');
          if(group&&to!==p&&to.startsWith(p))throw Error('Cannot move a folder inside itself');
          if(to===p)return;
        }else{
          let i=1;
          do{to=parent+name+'_copy'+(i===1?'':i)+(group?'/':ext);i++;}
          while(fs.list().some(f=>group?f.path.startsWith(to):f.path.toLowerCase()===to.toLowerCase()));
        }
        if(group&&fs.list().some(f=>f.path.startsWith(to)))throw Error('Folder already exists');
        commit({action:id,from:p,to},to);
        return;
      }
      const note=id==='new'?attack():null;
      if(id==='new'&&!note)throw Error('Select a NOTE in Sequence or open a playable sequence first.');
      const name=prompt((id==='folder'?'New folder in ':'New file in ')+dir+' · name or /path')?.trim();
      if(!name)return;
      const dest=destination(dir,name,({new:'.json',code:'.js',effect:'.sfx',folder:''})[id]);
      const file=note&&instrumentFile(dest,profile,note);
      const to=id==='folder'?dest+'/.keep':dest;
      if(id==='folder'&&fs.list().some(f=>f.path.startsWith(parentPath(to))))throw Error('Folder already exists');
      commit({action:'create',to,data:file?file.data:id==='effect'?exampleEffect:''},id==='folder'?parentPath(to):to);
    }
  });
  root.addEventListener("wheel",()=>menu.close(),{passive:true});
  return commit;
}
