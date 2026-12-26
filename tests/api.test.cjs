const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {once}=require('node:events');
const {createApp,dict}=require('../server/app.cjs');
const {menu,augment,options}=Snoska;

test('Значение и перевод, склонение и альтернативные источники',async()=>{
  const result=await dict.local('Сумерках');
  assert.equal(result.lemma,'сумерки');
  assert.match(menu(result),/Полусвет.*twilight/);
  const x=await dict.local('КНИГА',{order:['dal']});
  assert.equal(x.meanings[0].source,'dal');
  const y=await dict.local('книга',{disabled:['core','ushakov']});
  assert.equal(y.meanings[0].source,'dal');
  const z=await dict.local('twilight');
  assert.match(menu(z),/сумерки/);
  assert.equal((await dict.local('кино',{},'свой вариант')).meanings[0].value,'свой вариант');
});
test('Оборот внутри предложения и самостоятельная поговорка',async()=>{
  const r=await dict.local('In the blink of an eye, she left.');
  assert.equal(r.phrases[0].type,'Фразеологизм');
  const x=await dict.local('«Лучше поздно, чем никогда!»');
  assert.equal(x.tag,'Поговорка');
  assert.match(menu(x),/better late than never/i);
  assert.equal((await dict.local('бить баклуши')).tag,'Фразеологизм');
});
test('Запросы выключены по умолчанию, при сбое локальный результат остаётся',async()=>{
  let count=0;
  const online=async()=>{count++;throw Error('offline')};
  const r=await dict.local('книга');
  await augment(r,options(),null,online);
  assert.equal(count,0);
  await augment(r,options({disabled:[]}),null,online);
  assert.equal(count,1);
  assert.equal(r.online,'offline');
  assert.ok(r.meanings.length);
  const pref=options({disabled:[],order:['web']});
  await augment(r,pref,null,async()=>({title:'Книга',value:'контрольная статья'}));
  assert.equal(r.meanings[0].source,'web');
});
test('API, резервная копия, конфликт версий и перезапуск',async t=>{
  const dir=fs.mkdtempSync(path.join(__dirname,'tmp-'));
  const token=crypto.randomBytes(32).toString('hex');
  let srv,host;
  const start=async()=>{
    srv=createApp({token,dir}).listen(0,'127.0.0.1');
    await once(srv,'listening');
    host='http://127.0.0.1:'+srv.address().port;
  };
  const stop=async()=>{srv.close();await once(srv,'close')};
  t.after(async()=>{
    if(srv.listening)await stop();
    for(const name of ['library.json','accounts.sqlite','accounts.sqlite-wal','accounts.sqlite-shm']){
      const file=path.join(dir,name);
      if(fs.existsSync(file))fs.unlinkSync(file);
    }
    fs.rmdirSync(dir);
  });
  const call=(url='/v1/backup',method='GET',data,rev)=>fetch(host+url,{method,headers:{
    Authorization:'Bearer '+token,'Content-Type':'application/json',...(rev?{'If-Match':rev}:{})
  },body:data&&JSON.stringify(data)});
  assert.throws(()=>createApp({token:'test',dir}));
  await start();
  assert.equal((await fetch(host+'/healthz')).status,200);
  assert.equal((await fetch(host+'/v1/backup')).status,401);
  assert.equal((await call('/v1/lookup','POST',{text:' '.repeat(5)})).status,400);
  const answer=await (await call('/v1/lookup','POST',{text:'сумерки'})).json();
  assert.match(answer.menu,/Полусвет.*twilight/);
  const backup={version:1,items:[{text:'слово',mine:'значение',saved:[],last:[]}]};
  const rev=(await call('/v1/backup','HEAD')).headers.get('etag');
  assert.equal(rev,'"0"');
  assert.equal((await call('/v1/backup','PUT',backup)).status,428);
  assert.equal((await call('/v1/backup','PUT',backup,rev)).status,200);
  assert.equal((await call('/v1/backup','PUT',backup,rev)).status,412);
  await stop();await start();
  assert.deepEqual(await (await call()).json(),backup);
});

