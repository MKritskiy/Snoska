const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {once}=require('node:events');
const {createApp,dict}=require('../server/app.cjs');
const {menu}=Snoska;

test('Форма прилагательного, шаблон Викисловаря, Ушаков и контекст',async()=>{
  for(const t of ['Пароходная','пароходного','пароходными','пароходной']){
    const r=await dict.local(t);
    assert.equal(r.lemma,'пароходный');
    assert.match(r.meanings[0].value,/пароходом/);
    assert.ok(r.meanings.some(m=>m.title==='пароходный'&&m.value.includes('пароходу')));
    assert.ok(r.meanings.some(m=>m.source==='ushakov'));
  }
  const sea={before:'Пароходная ',after:', дождь'};
  const r=await dict.local('сирена',{},'',sea);
  assert.match(menu(r),/гудок.*siren$/);
  assert.ok(!JSON.stringify(r).includes('дождь'));
  assert.ok(r.meanings.some(m=>m.value.includes('мифологи')));
  assert.match((await dict.local('сирены',{order:['ushakov']},'',sea)).meanings[0].value,/гудок/);
  const myth=await dict.local('сирены',{},'',{before:'Одиссей и пение '});
  assert.match(myth.meanings[0].value,/мифологи/);
  assert.equal((await dict.local('сирена',{},'Мой текст',sea)).meanings[0].value,'Мой текст');
  assert.match(menu(await dict.local('замок',{},'',{before:'дверной '})),/lock/);
  assert.match(menu(await dict.local('замок',{},'',{before:'рыцарский '})),/castle/);
});

test('Отдельные аккаунты, повторная доставка, перезапуск, удаление и отзыв сессии',async t=>{
  const dir=fs.mkdtempSync(path.join(__dirname,'tmp-'));
  let srv,host;
  const start=async allowSignup=>{
    srv=createApp({dir,allowSignup}).listen(0,'127.0.0.1');
    await once(srv,'listening');host='http://127.0.0.1:'+srv.address().port+'/v1/';
  };
  const stop=async()=>{const done=once(srv,'close');srv.close();await done};
  t.after(async()=>{
    if(srv.listening)await stop();
    for(const name of ['accounts.sqlite','accounts.sqlite-wal','accounts.sqlite-shm']){
      const file=path.join(dir,name);if(fs.existsSync(file))fs.unlinkSync(file);
    }
    fs.rmdirSync(dir);
  });
  const call=async(u,data,token,expected=200)=>{
    const headers={'Content-Type':'application/json'};
    if(token)headers.Authorization='Bearer '+token;
    const r=await fetch(host+u,{method:'POST',headers,body:JSON.stringify(data)});
    const json=await r.json();assert.equal(r.status,expected,json.error);return json;
  };
  const credentials={login:'Читатель',password:crypto.randomBytes(24).toString('hex')};
  const ev=op=>({event:crypto.randomUUID(),op:{...op,at:Date.now()}});
  const get=(token,cursor=0,operations=[])=>call('sync',{cursor,operations},token);
  await start(true);
  await call('sync',{},null,401);
  await call('auth/signup',{login:'a',password:'123'},null,400);
  const a=await call('auth/signup',credentials);
  await call('auth/signup',{...credentials,login:'читатель'},null,409);
  await call('auth/signin',{...credentials,password:credentials.password+'x'},null,401);
  const b=await call('auth/signup',{...credentials,login:'читатель2'});
  const c=await call('auth/signin',{...credentials,login:'читатель'});
  assert.equal(a.id,c.id);assert.notEqual(c.token,a.token);
  const visit=ev({kind:'visit',text:'сирена',last:[{source:'core',value:'гудок'}]});
  const first=await get(a.token,0,[visit]);
  assert.equal(first.rows[0].item.views,1);
  const copy=await get(c.token,0,[visit]);
  assert.equal(copy.rows[0].item.views,1);
  assert.equal((await get(b.token)).rows.length,0);
  await call('backup',{},b.token,403);
  const edits=[ev({kind:'mine',text:'сирена',value:'Сигнал'}),ev({kind:'grade',text:'сирена',correct:true})];
  await get(c.token,0,edits);
  const result=await get(a.token,0,[ev({kind:'visit',text:'сирена',last:[]})]);
  assert.equal(result.rows[0].item.views,2);assert.equal(result.rows[0].item.ok,1);
  assert.equal(result.rows[0].item.mine,'Сигнал');
  await stop();
  const bytes=fs.readFileSync(path.join(dir,'accounts.sqlite'));
  assert.ok(!bytes.includes(credentials.password)&&!bytes.includes(a.token));
  await start(false);
  assert.equal((await get(c.token)).rows[0].item.mine,'Сигнал');
  await call('auth/signup',credentials,null,403);
  const removed=await get(a.token,result.cursor,[ev({kind:'delete',text:'сирена'})]);
  assert.equal(removed.rows[0].item,null);
  await get(c.token,removed.cursor,[ev({kind:'wipe'})]);
  assert.ok((await get(a.token,result.cursor)).reset);
  await call('auth/signout',{},a.token);
  await call('sync',{cursor:0,operations:[]},a.token,401);
  assert.equal((await get(c.token)).rows.length,0);
});
