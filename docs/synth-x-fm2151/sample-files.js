// SPDX-License-Identifier: BSD-3-Clause
// Store encoded samples individually so listing Files never decodes or loads their audio.
let database;
async function request(mode, operation) {
  database ??= new Promise((resolve,reject) => {
    const open = indexedDB.open('tetorica-x-fm2151-samples',1);
    open.onupgradeneeded = () => open.result.createObjectStore('samples',{autoIncrement:true});
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  }).catch(error => { database = null; throw error; });
  const db = await database;
  return new Promise((resolve,reject) => {
    const tx = db.transaction('samples',mode);
    const result = operation(tx.objectStore('samples'));
    tx.oncomplete = () => resolve(result.result);
    tx.onabort = () => reject(tx.error ?? result.error);
  });
}
export const listSamples = () => request('readonly',store=>store.getAllKeys());
export const saveSample = sample => request('readwrite',store=>store.add(sample));
export const readSample = id => request('readonly',store=>store.get(id));

export const replaceSamples = samples => request('readwrite',store=>{
  let last=store.clear();
  for (const [id,sample] of samples) last=store.add(sample,id);
  return last;
});
