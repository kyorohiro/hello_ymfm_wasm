// SPDX-License-Identifier: BSD-3-Clause
// Store encoded samples individually so listing Files never decodes or loads their audio.
let database, notifyUpgradeBlocked;
export const upgradeBlocked=new Promise(resolve=>{notifyUpgradeBlocked=resolve;});
async function request(mode, operation, storeName='samples') {
  database ??= new Promise((resolve,reject) => {
    const open = indexedDB.open('tetorica-x-fm2151-samples',2);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains('samples')) open.result.createObjectStore('samples',{autoIncrement:true});
      open.result.createObjectStore('songs');
    };
    open.onblocked = () => notifyUpgradeBlocked();
    open.onsuccess = () => {
      const db=open.result;
      db.onversionchange=()=>{db.close();database=null;};
      resolve(db);
    };
    open.onerror = () => reject(open.error);
  }).catch(error => { database = null; throw error; });
  const db = await database;
  return new Promise((resolve,reject) => {
    const tx = db.transaction(storeName,mode);
    const result = operation(tx.objectStore(Array.isArray(storeName)?storeName[0]:storeName),tx);
    tx.oncomplete = () => resolve(result.result);
    tx.onabort = () => reject(tx.error ?? result.error);
  });
}
export const listSamples = () => request('readonly',store=>store.getAllKeys());
export const saveSample = (sample,id) => request('readwrite',store=>id==null?store.add(sample):store.put(sample,id));
export const deleteSample = id => request('readwrite',store=>store.delete(id));
export const readSample = id => request('readonly',store=>store.get(id));

export const readLibrary = () => request('readonly',store=>store.get('library'),'songs');
export const saveLibrary = library => request('readwrite',store=>store.put(library,'library'),'songs');
export const replaceSamples = (samples,library=null) => request('readwrite',(store,tx)=>{
  tx.objectStore('songs').put(library,'library');
  let last=store.clear();
  for (const [id,sample] of samples) last=store.add(sample,id);
  return last;
},['samples','songs']);
