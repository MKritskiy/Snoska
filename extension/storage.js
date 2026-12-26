// Guest database keeps the original name and records. Signed-in profiles never share a store.
globalThis.Library=(()=>{
  function profile(id='',dirty=()=>{}){
    let conn;
    function open(){
      return conn??=new Promise((resolve,reject)=>{
        const req=indexedDB.open(id?'snoska-user-'+id:'snoska',2);
        req.onupgradeneeded=()=>{
          const db=req.result;
          if(!db.objectStoreNames.contains('words'))db.createObjectStore('words',{keyPath:'key'});
          db.createObjectStore('pending',{autoIncrement:true,keyPath:'seq'});
          db.createObjectStore('meta');
        };
        req.onsuccess=()=>{
          req.result.onversionchange=()=>{req.result.close();conn=null};
          resolve(req.result);
        };
        req.onerror=()=>{conn=null;reject(req.error)};
      });
    }
    async function tx(mode,start){
      const db=await open();
      return new Promise((resolve,reject)=>{
        const transaction=db.transaction(['words','pending','meta'],mode);
        let value;
        transaction.oncomplete=()=>resolve(value);
        transaction.onabort=()=>reject(transaction.error||new Error('Не удалось записать словарь'));
        start(transaction.objectStore('words'),transaction.objectStore('pending'),transaction.objectStore('meta'),v=>value=v);
      });
    }
    function read(k){
      return tx('readonly',(s,p,m,set)=>{
        const req=k===undefined?s.getAll():s.get(k);
        req.onsuccess=()=>set(req.result);
      });
    }
    function meta(k,v){
      return tx(v===undefined?'readonly':'readwrite',(s,p,m,set)=>{
        const req=v===undefined?m.get(k):v===null?m.delete(k):m.put(v,k);
        req.onsuccess=()=>set(req.result);
      });
    }
    async function commit(ops,importing=false){
      if(!ops.length)return 0;
      const result=await tx('readwrite',(s,p,m,set)=>{
        let n=0;
        if(importing)set(0);
        const queue=op=>{if(id)p.add({event:crypto.randomUUID(),op})};
        for(const op of ops){
          if(op.kind==='wipe'){s.clear();queue(op);continue}
          if(op.kind==='delete'){s.delete(op.key);queue(op);continue}
          const req=s.get(op.key);
          req.onsuccess=()=>{
            const old=req.result;
            if(op.kind==='merge'&&old&&old.updated>=op.at)return;
            if(op.kind==='mark')op.on=!old?.saved.some(y=>y.value===op.value);
            const next=Records.apply(old,op);
            s.put(next);queue(op);n++;
            set(importing?n:next);
          };
        }
      });
      if(id)dirty();
      return result;
    }
    const change=op=>commit([Records.parse({...op,at:Date.now()})]);
    function visit(r,keep,extra=false){
      if(!keep)return read(r.key);
      const lines=[...r.meanings,...r.translations];
      for(const p of r.phrases)lines.push({source:'idiom',value:p.word+' · '+[p.tr,p.value].filter(Boolean).join(' · ')});
      return change({kind:'visit',text:r.text,extra,last:lines.filter(a=>a.source!=='own')});
    }
    function edit({text,act,value,source}){
      if(act==='mine')return change({kind:'mine',text,value});
      if(act==='toggle')return change({kind:'mark',source,text,value});
      return change({kind:'grade',text,correct:act==='ok'});
    }
    function restore(data){
      if(data?.version!==1||!Array.isArray(data.items)||data.items.length>100000)
        throw new Error('Нужна копия Сноски версии 1');
      const map=new Map();
      for(const item of data.items){
        const op=Records.mergeEntry(item);
        if((map.get(op.key)?.at??-1)<op.at)map.set(op.key,op);
      }
      return commit([...map.values()],true);
    }
    function batch(){
      return tx('readonly',(s,p,m,set)=>{
        const a=p.getAll(null,80),b=m.get('cursor');
        b.onsuccess=()=>{
          let size=0;
          const operations=a.result.filter((v,i)=>{size+=JSON.stringify(v).length;return !i||size<600000});
          set({operations,cursor:b.result||0});
        };
      });
    }
    function count(){return tx('readonly',(s,p,m,set)=>{const r=p.count();r.onsuccess=()=>set(r.result)})}
    function accept(sent,delta){
      if(!Number.isSafeInteger(delta?.cursor)||delta.cursor<sent.cursor||!Array.isArray(delta.rows))throw Error('Некорректный ответ сервера');
      return tx('readwrite',(s,p,m,set)=>{
        for(const change of sent.operations)p.delete(change.seq);
        // Keep local work visible if another edit landed during the request. Re-read all
        // changes from the previous cursor after the remaining operations are acknowledged.
        const remaining=p.count();
        remaining.onsuccess=()=>{
          if(remaining.result){set(true);return}
          if(delta.reset)s.clear();
          for(const row of delta.rows){
            if(row.item)s.put(row.item);else s.delete(row.key);
          }
          m.put(delta.cursor,'cursor');set(!!delta.more);
        };
      });
    }
    return {scope:id,read,visit,edit,remove:key=>change({kind:'delete',text:key}),wipe:()=>change({kind:'wipe'}),
      restore,meta,batch,accept,count,close:async()=>{if(conn)(await conn).close();conn=null}};
  }
  return {...profile(),profile};
})();
