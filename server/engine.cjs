// Expose the local Bergamot worker through the same asynchronous API as a browser Worker.
const {parentPort,Worker}=require('node:worker_threads');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {pathToFileURL}=require('node:url');
const engine=path.join(__dirname,'../extension/engine');
if(parentPort){
  // Restrict the shim to fixed, bundled resources. Neither paths nor scripts come from API clients.
  globalThis.self=globalThis;
  globalThis.location=pathToFileURL(path.join(engine,'translator-worker.js'));
  globalThis.addEventListener=(name,cb)=>parentPort.on(name,data=>cb({data}));
  globalThis.postMessage=m=>parentPort.postMessage(m);
  globalThis.fetch=async()=>new Response(await fs.promises.readFile(path.join(engine,'bergamot-translator-worker.wasm')),
    {headers:{'Content-Type':'application/wasm'}});
  globalThis.importScripts=()=>{
    const file=path.join(engine,'bergamot-translator-worker.js');
    vm.runInThisContext(fs.readFileSync(file,'utf8'),{filename:file});
  };
  require(path.join(engine,'translator-worker.js'));
}else{
  globalThis.SnoskaEngine={
    spawn(){
      const w=new Worker(__filename);
      const handle={postMessage:(...args)=>w.postMessage(...args),terminate:()=>w.terminate()};
      w.on('message',data=>handle.onmessage?.({data}));
      w.on('error',e=>handle.onerror?.(e));
      return handle;
    },
    async read(pair,file){
      const b=await fs.promises.readFile(path.join(engine,pair,file+'.bin'));
      return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
    }
  };
  require('../extension/translator.js');
  module.exports=globalThis.translateLocal;
}
