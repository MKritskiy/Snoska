// Runs in the Firefox background page or a Chrome offscreen document.
// No URLs, configuration or worker method names come from a web page.
globalThis.translateLocal = (() => {
  let worker, sequence=0, pair='', deadline, chain=Promise.resolve();
  function free() {
    clearTimeout(deadline);
    worker?.terminate();
    worker=null;
    pair='';
  }
  function rpc(name,args,transfer=[]) {
    return new Promise((resolve,reject) => {
      const id=++sequence;
      const timer=setTimeout(()=>reject(new Error('Время перевода истекло')),20000);
      worker.onmessage=({data})=>{
        if (data.id!==id) return;
        clearTimeout(timer);
        if (data.error) reject(new Error(data.error.message));
        else resolve(data.result);
      };
      worker.onerror=ev=>{clearTimeout(timer);reject(new Error(ev.message))};
      worker.postMessage({id,name,args},transfer);
    });
  }
  async function run(text,from) {
    if (!text || text.length>1200 || !['ru','en'].includes(from)) throw new Error('Проверьте длину и язык текста');
    const to=from==='ru'?'en':'ru', modelInfo={from,to};
    clearTimeout(deadline);
    try {
      if (pair!==from+to) {
        free();
        worker=globalThis.SnoskaEngine?.spawn()||new Worker('engine/translator-worker.js');
        await rpc('initialize',[{cacheSize:0}]);
        const [model,shortlist,vocab]=await Promise.all(['model','lex','vocab'].map(async name=>{
          if(globalThis.SnoskaEngine)return globalThis.SnoskaEngine.read(from+to,name);
          const response=await fetch(`engine/${from}${to}/${name}.bin`);
          if (!response.ok) throw new Error('Нет локальной модели');
          return response.arrayBuffer();
        }));
        await rpc('loadTranslationModel',[modelInfo,{model,shortlist,vocabs:[vocab]}],[model,shortlist,vocab]);
        pair=from+to;
      }
      const [result]=await rpc('translate',[{models:[modelInfo],texts:[{text,html:false,qualityScores:false}]}]);
      deadline=setTimeout(free,90000);
      return result.target.text.trim();
    } catch (e) {
      free();
      throw e;
    }
  }
  return (text,from)=>{
    const task=chain.then(()=>run(text,from));
    chain=task.catch(()=>{});
    return task;
  };
})();
