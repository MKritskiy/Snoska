// Check Chrome's real runtime.reload on two unpacked builds at the same path.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const source=path.resolve(__dirname,'../dist/chrome');
const dir=fs.mkdtempSync(path.join(__dirname,'tmp-'));
const installed=path.join(dir,'installed');
const stage=path.join(dir,'stage');
const key='snoska-local-version';

async function run(){
  fs.cpSync(source,installed,{recursive:true});
  fs.cpSync(source,stage,{recursive:true});
  const manifest=JSON.parse(fs.readFileSync(path.join(installed,'manifest.json')));
  const desired=manifest.version;
  const worker=manifest.background.service_worker;
  // The earlier release registered the background script directly.
  manifest.background.service_worker='background.js';
  manifest.version='0.0.1';
  fs.writeFileSync(path.join(installed,'manifest.json'),JSON.stringify(manifest));
  const b=await chromium.launchPersistentContext('',{executablePath:process.env.CHROME_BIN,headless:true,
    args:['--disable-extensions-except='+installed,'--load-extension='+installed]});
  try{
    const w=b.serviceWorkers()[0]||await b.waitForEvent('serviceworker',{timeout:10000});
    // Unpacked installs require developer mode, also after runtime.reload().
    const manager=b.pages()[0];
    await manager.goto('chrome://extensions/');
    const toggle=manager.locator('extensions-toolbar #devMode');
    if(await toggle.getAttribute('aria-pressed')!=='true'&&!(await toggle.evaluate(el=>el.checked)))await toggle.click();
    await manager.waitForFunction(()=>document.querySelector('extensions-manager')?.shadowRoot?.querySelector('extensions-toolbar')?.shadowRoot?.querySelector('#devMode')?.checked,{},{timeout:5000});
    assert.equal(await w.evaluate(()=>chrome.runtime.getManifest().version),manifest.version);
    assert.ok(await w.evaluate(k=>chrome.alarms.get(k),key));
    await w.evaluate(()=>chrome.storage.local.set({beforeUpdate:42}));
    await w.evaluate(async()=>{
      await Account.ready;
      const previous='http://127.0.0.1:'+(SnoskaAPI.endsWith(':8787')?'8788':'8787');
      await Library.meta('account:'+previous,{id:'old',login:'previous',token:'old-local-session'});
      await Library.edit({act:'mine',text:'Сирена',value:'Гудок'});
    });
    fs.renameSync(installed,path.join(dir,'previous'));
    fs.renameSync(stage,installed);
    const reloaded=b.waitForEvent('serviceworker',{timeout:20000});
    await w.evaluate(k=>chrome.alarms.create(k,{when:Date.now()+1000}),key);
    const next=await reloaded;
    assert.equal(new URL(next.url()).host,new URL(w.url()).host);
    assert.equal(new URL(next.url()).pathname,'/'+worker);
    assert.equal(await next.evaluate(()=>chrome.runtime.getManifest().version),desired);
    assert.equal(await next.evaluate(async()=>(await chrome.storage.local.get('beforeUpdate')).beforeUpdate),42);
    const status=await next.evaluate(()=>Account.status());
    assert.equal(status.signed,false,'a session belonging to another server stays separate');
    assert.equal(status.guestCount,1);
    assert.equal(await next.evaluate(async()=>(await Account.db().read())[0].mine),'Гудок');
    console.log('Chrome loaded '+desired+' automatically with the same extension ID and data');
  }finally{await b.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
  if(path.dirname(dir)!==__dirname||!path.basename(dir).startsWith('tmp-'))throw Error('Unexpected temporary folder');
  fs.rmSync(dir,{recursive:true,force:true});
});

