// SPDX-License-Identifier: BSD-3-Clause
// User documents live beside driver slots. Renaming a document cannot change an opcode ID.
export function validateDocuments(documents) {
  for(const [path,text] of documents) {
    const parts=path.split('/');
    if(parts.length>32 || parts.some(n=>!n.trim() || n==='.' || n==='..' || /[\\\x00-\x1f]/.test(n))
      || /^(sequences|tables|fm|psg|dac|sfx|sequence\.hex|sequence\.seq|index\.js)$/i.test(parts[0])
      || (text!==null && typeof text!=='string')) throw Error('Invalid or reserved path: '+path);
    if(parts.length>1 && documents.get(parts.slice(0,-1).join('/'))!==null)
      throw Error('Missing parent folder: '+path);
  }
}
export function changeDocuments(documents,path,target,copy=false,value) {
  const next=new Map(documents);
  if(target!==null && next.has(target)) throw Error('Already exists: '+target);
  if(path===null) next.set(target,value);
  else {
    if(!next.has(path)) throw Error('Missing file: '+path);
    if(target?.startsWith(path+'/')) throw Error('Choose a destination outside this folder.');
    for(const [key,data] of documents) {
      if(key!==path && !key.startsWith(path+'/')) continue;
      if(!copy) next.delete(key);
      if(target!==null) next.set(target+key.slice(path.length),data);
    }
  }
  validateDocuments(next);
  return next;
}

// Preserve short driver IDs for sequence references and existing scripts.
export function projectPath(id,folder) {
  if(folder && (/^sequence\.(hex|seq)$/.test(id) || id.startsWith('fm/'))) return folder+'/'+id;
  if(/^sequence\.(hex|seq)$/.test(id)) return 'sequences/'+id;
  if(/^(fm|psg|dac)\//.test(id)) return 'tables/'+id;
  return id;
}
