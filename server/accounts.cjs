'use strict';
const {DatabaseSync}=require('node:sqlite');
const path=require('node:path');
const crypto=require('node:crypto');
const scrypt=require('node:util').promisify(crypto.scrypt);
require('../extension/records.js');

function fail(status,code){throw Object.assign(new Error(code),{status})}
const MAX_AGE=30*24*60*60*1000;
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const derive=(password,salt)=>scrypt(password,salt,64,{N:131072,r:8,p:1,maxmem:192*1024*1024});
function accounts(dir,allowSignup){
  const db=new DatabaseSync(path.join(dir,'accounts.sqlite'));
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS accounts(
      id TEXT PRIMARY KEY, login TEXT NOT NULL, name TEXT UNIQUE NOT NULL,
      salt TEXT NOT NULL, password TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
      reset_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS sessions(
      token TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS words(
      owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      key TEXT NOT NULL, content TEXT, revision INTEGER NOT NULL, PRIMARY KEY(owner,key)
    );
    CREATE INDEX IF NOT EXISTS changes ON words(owner,revision);
    CREATE TABLE IF NOT EXISTS applied(
      owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, event TEXT NOT NULL,
      PRIMARY KEY(owner,event)
    ) WITHOUT ROWID;
  `);
  const statement=sql=>db.prepare(sql);
  const queries={
    byName:statement('SELECT * FROM accounts WHERE name=?'),
    add:statement('INSERT OR IGNORE INTO accounts(id,login,name,salt,password) VALUES(?,?,?,?,?)'),
    prune:statement('DELETE FROM sessions WHERE expires<=?'),
    token:statement('INSERT INTO sessions(token,owner,expires) VALUES(?,?,?)'),
    session:statement('SELECT a.id,a.login FROM sessions s JOIN accounts a ON s.owner=a.id WHERE s.token=? AND s.expires>?'),
    leave:statement('DELETE FROM sessions WHERE token=?'),
    version:statement('SELECT revision, reset_at FROM accounts WHERE id=?'),
    update:statement('UPDATE accounts SET revision=?,reset_at=? WHERE id=?'),
    dedup:statement('INSERT OR IGNORE INTO applied(owner,event) VALUES(?,?)'),
    word:statement('SELECT content FROM words WHERE owner=? AND key=?'),
    write:statement('INSERT INTO words(owner,key,content,revision) VALUES(?,?,?,?) ON CONFLICT(owner,key) DO UPDATE SET content=excluded.content,revision=excluded.revision'),
    wipe:statement('DELETE FROM words WHERE owner=?'),
    changes:statement('SELECT key,content,revision FROM words WHERE owner=? AND revision>? ORDER BY revision LIMIT 251')
  };
  let busy=0,start=0,attempts=0;
  const failures=new Map();
  async function enter(create,body){
    if(create&&!allowSignup)fail(403,'signup_closed');
    const login=typeof body?.login==='string'?body.login.normalize('NFC').trim():'';
    const name=login.toLowerCase(),password=body?.password;
    if(!/^[a-zа-яё0-9][a-zа-яё0-9._-]{2,39}$/iu.test(login))fail(400,'bad_login');
    if(typeof password!=='string'||password.length<12||password.length>256)fail(400,'bad_password');
    const now=Date.now();
    if(now-start>=60000){start=now;attempts=0;failures.clear()}
    if(busy>=2||++attempts>35||(failures.get(name)||0)>=7)fail(429,'busy');
    busy++;
    try{
      const prior=queries.byName.get(name);
      const salt=!create&&prior?prior.salt:crypto.randomBytes(24).toString('hex');
      const output=await derive(password,salt);
      const id=create?crypto.randomUUID():prior?.id;
      if(create){
        if(!queries.add.run(id,login,name,salt,output.toString('hex')).changes)fail(409,'login_taken');
      }else if(!prior||!crypto.timingSafeEqual(output,Buffer.from(prior.password,'hex'))){
        failures.set(name,(failures.get(name)||0)+1);
        fail(401,'bad_credentials');
      }
      failures.delete(name);
      const token=crypto.randomBytes(32).toString('base64url');
      const expires=Date.now()+MAX_AGE;
      queries.prune.run(Date.now());
      queries.token.run(hash(token),id,expires);
      return {id,login:create?login:prior.login,token,expires};
    }finally{busy--}
  }
  function auth(header){
    if(!/^Bearer [A-Za-z0-9_-]{43}$/.test(header||''))return null;
    const token=hash(header.slice(7));
    const user=queries.session.get(token,Date.now());
    return user?{...user,token}:null;
  }
  function sync(id,body){
    if(!Number.isSafeInteger(body?.cursor)||body.cursor<0||!Array.isArray(body.operations)||body.operations.length>80)fail(400,'bad_request');
    const ops=body.operations.map(change=>{
      if(!/^[a-f0-9-]{36}$/i.test(change?.event||''))fail(400,'bad_event');
      return {event:change.event,op:Records.parse(change.op)};
    });
    db.exec('BEGIN IMMEDIATE');
    try{
      let {revision,reset_at}=queries.version.get(id);
      if(body.cursor>revision)fail(409,'bad_revision');
      for(const {event,op} of ops){
        if(!queries.dedup.run(id,event).changes)continue;
        if(op.kind==='wipe'){
          queries.wipe.run(id);reset_at=++revision;continue;
        }
        const old=queries.word.get(id,op.key)?.content;
        const item=Records.apply(old?JSON.parse(old):null,op);
        const content=item?JSON.stringify(item):null;
        if(content?.length>600000)fail(413,'record_too_large');
        queries.write.run(id,op.key,content,++revision);
      }
      queries.update.run(revision,reset_at,id);
      const reset=body.cursor<reset_at;
      const source=queries.changes.all(id,Math.max(reset_at,body.cursor));
      let size=0;
      const rows=[];
      for(const row of source){
        size+=row.content?.length||0;
        if(rows.length===250||(rows.length&&size>1000000))break;
        rows.push({key:row.key,item:row.content?JSON.parse(row.content):null});
      }
      const more=source.length>rows.length;
      const cursor=more?source[rows.length-1].revision:revision;
      db.exec('COMMIT');
      return {cursor,rows,reset,more};
    }catch(e){db.exec('ROLLBACK');throw e}
  }
  return {enter,auth,sync,leave:who=>queries.leave.run(who.token),close:()=>db.close()};
}
module.exports=accounts;

