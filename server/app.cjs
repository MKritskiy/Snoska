'use strict';
const fs=require('node:fs');
const http=require('node:http');
const {promisify}=require('node:util');
const {gunzip}=require('node:zlib');
const path=require('node:path');
const crypto=require('node:crypto');
const translate=require('./engine.cjs');
require('../extension/lookup.js');
const {Dictionary,options,augment,menu,normal}=globalThis.Snoska;
const unzip=promisify(gunzip);
const base=path.join(__dirname,'../extension/data');
const summary=JSON.parse(fs.readFileSync(path.join(base,'index.json'),'utf8'));
const dict=new Dictionary(async name=>{
  const data=await fs.promises.readFile(path.join(base,name+'.json.gz'));
  return JSON.parse((await unzip(data)).toString('utf8'));
});
function fail(status,reason){throw Object.assign(new Error(reason),{status})}
async function body(req,limit){
  if(req.headers['content-type']?.split(';')[0]!=='application/json')fail(415,'json_required');
  if(+req.headers['content-length']>limit)fail(413,'too_large');
  const chunks=[];let size=0;
  for await(const chunk of req){
    if((size+=chunk.length)>limit)fail(413,'too_large');
    chunks.push(chunk);
  }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'))}
  catch{fail(400,'bad_json')}
}
function checkBackup(value){
  if(value?.version!==1||!Array.isArray(value.items)||value.items.length>100000)fail(400,'bad_backup');
  for(const item of value.items){
    if(typeof item?.text!=='string'||item.text.length>1200||!normal(item.text))fail(400,'bad_entry');
    for(const lines of [item.saved,item.last]){
      if(!Array.isArray(lines)||lines.some(x=>typeof x?.value!=='string'||!Object.hasOwn(Snoska.sources,x.source)))fail(400,'bad_senses');
    }
  }
}
function createApp({token,dir,translator=translate,allowSignup=true}){
  if(token&&!/^[A-Za-z0-9._~-]{32,256}$/.test(token))throw Error('Set SNOSKA_TOKEN to a random secret of 32 to 256 URL-safe characters.');
  const digest=v=>crypto.createHash('sha256').update(v).digest();
  const expected=digest('Bearer '+token);
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const users=require('./accounts.cjs')(dir,allowSignup);
  const filename=path.join(dir,'library.json');
  let state={revision:'0',backup:{version:1,items:[]}};
  if(fs.existsSync(filename)){
    state=JSON.parse(fs.readFileSync(filename,'utf8'));
    checkBackup(state.backup);
    if(!/^[\da-f-]{36}$/i.test(state.revision))throw Error('Bad revision');
  }
  let jobs=0;
  const server=http.createServer({requestTimeout:30000,headersTimeout:12000},async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Type','application/json; charset=utf-8');
    const send=(status,value)=>{res.statusCode=status;res.end(req.method==='HEAD'?undefined:JSON.stringify(value))};
    const rev=()=>'"'+state.revision+'"';
    try{
      // Only extension pages need CORS. Private operations require a session.
      if(/^((chrome|moz)-extension):\/\/[a-z0-9-]+$/i.test(req.headers.origin||'')){
        res.setHeader('Access-Control-Allow-Origin',req.headers.origin);
        res.setHeader('Vary','Origin');
        res.setHeader('Access-Control-Expose-Headers','ETag');
        if(req.method==='OPTIONS'){
          res.setHeader('Access-Control-Allow-Methods','GET, HEAD, PUT, POST');
          res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization, If-Match');
          return send(204);
        }
      }
      if(req.method==='GET'&&req.url==='/healthz')return send(200,{ok:true,version:2,entries:summary.entries,signup:allowSignup});
      if(req.method==='POST'&&['/v1/auth/signup','/v1/auth/signin'].includes(req.url)){
        return send(200,await users.enter(req.url.endsWith('signup'),await body(req,4096)));
      }
      const owner=!!token&&crypto.timingSafeEqual(digest(req.headers.authorization||''),expected);
      const who=owner?null:users.auth(req.headers.authorization);
      if(!who&&!owner){
        res.setHeader('WWW-Authenticate','Bearer');return send(401,{error:'unauthorized'});
      }
      if(who&&req.method==='POST'&&req.url==='/v1/auth/signout'){
        users.leave(who);return send(200,{ok:true});
      }
      if(who&&req.method==='POST'&&req.url==='/v1/sync'){
        const changes=await body(req,4*1024*1024);
        if(!users.auth(req.headers.authorization))fail(401,'unauthorized');
        return send(200,users.sync(who.id,changes));
      }
      if(req.url==='/v1/lookup'&&req.method==='POST'){
        if(jobs>=6)fail(429,'busy');
        jobs++;
        try{
          const q=await body(req,16384);
          if(typeof q?.text!=='string'||!normal(q.text)||q.text.length>1200)fail(400,'bad_text');
          const prefs=options(q.prefs||{});
          if(!prefs.disabled.includes('web'))prefs.disabled.push('web');
          const r=await dict.local(q.text,prefs,'',q.around);
          await augment(r,prefs,translator);
          return send(200,{...r,menu:menu(r)});
        }finally{jobs--}
      }
      if(req.url!=='/v1/backup')fail(404,'not_found');
      if(!owner)fail(403,'private_backup');
      if(['GET','HEAD'].includes(req.method)){
        res.setHeader('ETag',rev());return send(200,state.backup);
      }
      if(req.method!=='PUT')fail(405,'bad_method');
      if(!req.headers['if-match'])fail(428,'precondition_required');
      const backup=await body(req,32*1024*1024);checkBackup(backup);
      // A single instance checks the version and replaces the file without an intervening await.
      if(req.headers['if-match']!==rev())fail(412,'conflict');
      const next={revision:crypto.randomUUID(),backup};
      const tmp=filename+'.'+next.revision;
      try{
        fs.writeFileSync(tmp,JSON.stringify(next),{flag:'wx',mode:0o600,flush:true});
        fs.renameSync(tmp,filename);
      }catch(err){
        try{fs.unlinkSync(tmp)}catch{}
        throw err;
      }
      state=next;
      res.setHeader('ETag',rev());send(200,{count:backup.items.length});
    }catch(e){send(e.status||500,{error:e.status?e.message:'internal_error'})}
  });
  server.once('close',users.close);
  return server;
}
module.exports={createApp,dict};
if(require.main===module){
  const host=process.env.HOST||'127.0.0.1',port=Number(process.env.PORT||8787);
  const app=createApp({token:process.env.SNOSKA_TOKEN,allowSignup:process.env.SNOSKA_SIGNUP!=='false',
    dir:process.env.DATA_DIR||path.join(__dirname,'store')});
  app.listen(port,host,()=>console.log('Snoska API listening on '+host+':'+port));
  for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>app.close(()=>process.exit(0)));
}
