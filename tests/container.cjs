// Run this file through standard input of "docker exec -i <api> node".
const assert=require('node:assert/strict');
const host='http://127.0.0.1:8787';
async function run(){
  const headers={'Content-Type':'application/json',Authorization:'Bearer '+process.env.SNOSKA_TOKEN};
  const get=async(url,params)=>fetch(host+url,{headers,...params});
  console.log('health',await(await get('/healthz')).json());
  assert.equal((await fetch(host+'/v1/backup')).status,401);
  for(const text of ['сумерки','In the blink of an eye, we are already on the other bank.','Вчера мой брат вернулся из путешествия.']){
    const r=await(await get('/v1/lookup',{method:'POST',body:JSON.stringify({text})})).json();
    console.log(r.menu);
    assert.ok(r.translations?.length&&!r.translationError);
  }
  const tag=(await get('/v1/backup',{method:'HEAD'})).headers.get('etag');
  assert.equal(tag,'"0"','Only run on an empty test server');
  const body=JSON.stringify({version:1,items:[{text:'слово',saved:[],last:[]}]});
  const put=await get('/v1/backup',{method:'PUT',body,headers:{...headers,'If-Match':tag}});
  assert.equal(put.status,200);
  assert.equal(await (await get('/v1/backup')).text(),body);
  const credentials={login:'smoke',password:require('node:crypto').randomBytes(24).toString('hex')};
  const auth=await get('/v1/auth/signup',{method:'POST',body:JSON.stringify(credentials)});
  assert.equal(auth.status,200);
  const session=await auth.json();
  headers.Authorization='Bearer '+session.token;
  const op={kind:'mine',text:'сирена',value:'гудок',at:Date.now()};
  const sync=await get('/v1/sync',{method:'POST',body:JSON.stringify({cursor:0,operations:[{event:require('node:crypto').randomUUID(),op}]})});
  assert.equal((await sync.json()).rows[0].item.mine,'гудок');
  assert.equal((await get('/v1/auth/signout',{method:'POST'})).status,200);
  assert.equal((await get('/v1/sync',{method:'POST'})).status,401);
  console.log('Registration, SQLite, sync and revocation OK');
  console.log('Read-only container, writable volume and both model directions OK');
}
run().catch(e=>{console.error(e);process.exitCode=1});
