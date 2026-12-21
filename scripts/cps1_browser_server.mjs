// SPDX-License-Identifier: BSD-3-Clause
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';

export function cps1Server(root,instrument){
  const server=createServer(async (req,res) => {
    try {
      const file = new URL('.'+new URL(req.url,'http://local').pathname,root);
      if (!file.href.startsWith(root.href)) throw Error();
      const type = file.pathname.split('.').at(-1);
      res.setHeader('Content-Type',({js:'text/javascript',html:'text/html',wasm:'application/wasm',css:'text/css'})[type] ?? 'application/octet-stream');
      if(instrument && /\/(oki|fm)-worklet\.js$/.test(file.pathname)){
        res.end(instrument(await readFile(file,'utf8')));
      }else if(process.env.MONACO_MIN && file.pathname.includes('/__monaco/')){
        const path=file.pathname.split('/__monaco/')[1].replace('loader.min.js','loader.js');
        res.end(await readFile(process.env.MONACO_MIN+'/'+path));
      }else if(process.env.MONACO_MIN && file.pathname.endsWith('/playground_monaco.js')){
        const source=await readFile(file,'utf8');
        res.end(source.replaceAll('https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.52.2/min','http://127.0.0.1:'+server.address().port+'/__monaco'));
      }else res.end(await readFile(file));
    } catch {res.writeHead(404).end();}
  });
  return server;
}
