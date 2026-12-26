// Set CHROME_BIN to an installation of Chrome for Testing, and install Playwright.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const http=require('node:http');
const {randomBytes}=require('node:crypto');
const {once}=require('node:events');
const {createApp}=require('../server/app.cjs');
const built=path.resolve(__dirname,'../dist/chrome');
const dir=fs.mkdtempSync(path.join(__dirname,'tmp-'));
const token=randomBytes(32).toString('hex');
let srv=createApp({token,dir,allowSignup:false});
const guestRequests=[];
srv.on('request',req=>{
  if(req.method!=='OPTIONS')guestRequests.push([req.method,req.url,req.headers.authorization,req.headers.cookie]);
});
const ext=path.join(dir,'extension');
const fixture=http.createServer((req,res)=>{
  res.setHeader('content-type','text/html;charset=utf-8');
  res.end(fs.readFileSync(path.join(__dirname,'reader.html')));
});
async function run(){
  for(const s of [srv,fixture]){
    s.listen(0,'127.0.0.1');await once(s,'listening');
  }
  fs.cpSync(built,ext,{recursive:true});
  fs.writeFileSync(path.join(ext,'config.js'),"globalThis.SnoskaAPI='http://127.0.0.1:"+srv.address().port+"';");
  const launch=()=>chromium.launchPersistentContext('',{executablePath:process.env.CHROME_BIN,headless:true,
    args:['--disable-extensions-except='+ext,'--load-extension='+ext]});
  const b=await launch();
  try{
    const w=b.serviceWorkers()[0]||await b.waitForEvent('serviceworker',{timeout:8000});
    const p=b.pages()[0],errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(6000);
    const shot=async n=>{if(process.env.SCREENSHOTS)await p.screenshot({path:path.join(process.env.SCREENSHOTS,n+'.png')})};
    await p.goto('http://127.0.0.1:'+fixture.address().port);
    await p.waitForTimeout(300);
    await p.locator('#one').hover();
    await p.keyboard.press('Shift+ArrowLeft');
    assert.equal(await p.locator('snoska-card').count(),0);
    await p.keyboard.press('Shift');
    await p.waitForSelector('snoska-card',{state:'attached'});
    await p.waitForTimeout(180);
    const read=()=>w.evaluate(()=>Library.read());
    assert.match((await read())[0].last[0].value,/Полусвет/);
    await shot('word');
    await p.keyboard.press('Escape');
    await p.locator('#entry').focus();await p.keyboard.press('Shift');
    assert.equal(await p.locator('snoska-card').count(),0);
    await p.locator('#entry').blur();
    await p.locator('#many').evaluate(e=>getSelection().selectAllChildren(e));
    await p.waitForTimeout(700);
    assert.equal(await p.locator('snoska-card').count(),0);
    assert.equal((await read()).length,1);
    await p.keyboard.press('Shift');
    await p.waitForSelector('snoska-card',{state:'attached'});
    for(let i=0;i<60&&(await read()).length<2;i++)await p.waitForTimeout(100);
    const row=(await read()).find(x=>x.text.startsWith('In the'));
    assert.match(row.last.find(y=>y.source==='model').value,/берег/);
    assert.equal(row.last.some(y=>y.source==='idiom'),true);
    await p.waitForTimeout(100);await shot('phrase');
    await p.keyboard.press('Escape');
    await p.locator('#one').evaluate(e=>getSelection().selectAllChildren(e));
    await p.waitForTimeout(280);
    const label=await w.evaluate(()=>menu([...active.values()][0].result));
    assert.match(label,/Полусвет.*twilight/);
    await p.locator('#one').click({button:'right'});await p.waitForTimeout(200);
    assert.equal((await read()).find(x=>x.text==='сумерки').views,2);
    console.log('Shift, selection and native menu title OK',label);
    await p.goto(new URL('library.html',w.url()).href);
    const click=async txt=>p.getByText(txt,{exact:true}).first().click();
    await click('Добавить слово');
    await p.locator('dialog input').fill('Лиман');
    await p.locator('dialog textarea').fill('Затопленное устье реки.');
    await click('Сохранить');
    await p.locator('button.entry').filter({hasText:'сумерки'}).click();
    await p.locator('dialog [title="В карточки"]').first().click();
    await p.locator('dialog [title="Убрать из карточек"]').first().waitFor();
    await p.keyboard.press('Escape');await shot('library');
    await click('Повторение');await click('Тест');
    await p.locator('.choices button').first().click();
    await click('Дальше');
    await click('Завершить');await click('Карточки');
    await click('Показать ответ');await click('Помню');
    await click('Словари');
    await p.locator('button[title="Выше · Словарь Даля"]').click();
    await p.waitForTimeout(200);
    assert.equal((await w.evaluate(()=>current())).order[2],'dal');
    await shot('options');
    await click('Аккаунт');
    const dl=p.waitForEvent('download');await click('Скачать копию');
    const download=await dl;
    const exported=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
    assert.equal(exported.items.length,3);
    p.on('dialog',d=>d.accept());
    await click('Очистить словарь');await p.waitForTimeout(170);
    assert.equal((await read()).length,0);
    await p.locator('input[type=file]').setInputFiles(await download.path());
    await p.waitForTimeout(350);
    assert.equal((await read()).length,3);
    assert.equal(await p.locator('.account .badge').textContent(),'127.0.0.1:'+srv.address().port);
    assert.deepEqual(guestRequests,[],'no server requests on lookup, export or opening the account tab');
    await click('Создать аккаунт');
    await p.getByText('Регистрация закрыта.',{exact:false}).waitFor();
    assert.deepEqual(guestRequests,[['GET','/healthz',undefined,undefined]]);
    assert.equal(await p.locator('form.account-form button[type=submit]').innerText(),'Войти');
    assert.ok(await p.locator('form.account-form button[type=submit]').isEnabled());
    const initialPort=srv.address().port;
    await new Promise(resolve=>srv.close(resolve));
    srv=createApp({token,dir}).listen(initialPort,'127.0.0.1');await once(srv,'listening');
    await click('Создать аккаунт');
    await p.getByText('Новый аккаунт',{exact:true}).waitFor();
    console.log('Anonymous registration check handles closed and reopened sign-up');
    await shot('signup');
    const login='reader';
    const fill=async p=>{
      await p.locator('input[name=username]').fill(login);
      await p.locator('input[name=password]').fill(token);
      await p.locator('form.account-form button[type=submit]').click();
      try{await p.getByText('Синхронизировать',{exact:true}).waitFor({timeout:9500})}
      catch(e){console.error(await p.locator('.notice').textContent());throw e}
    };
    await fill(p);await p.waitForTimeout(400);await shot('signed');
    const status=async w=>await w.evaluate(()=>Account.status());
    const words=async w=>w.evaluate(()=>Account.db().read());
    assert.equal((await status(w)).pending,0);assert.equal((await words(w)).length,3);
    const second=await launch();
    try{
      const w2=second.serviceWorkers()[0]||await second.waitForEvent('serviceworker',{timeout:8500});
      const p2=second.pages()[0];p2.setDefaultTimeout(7500);
      await p2.goto(new URL('library.html#data',w2.url()).href);
      await fill(p2);
      assert.equal((await words(w2)).length,3,'second profile downloads records');
      const port=srv.address().port;
      const stopped=once(srv,'close');srv.close();await stopped;
      await p2.getByText('Добавить слово',{exact:true}).click();
      await p2.locator('dialog input').fill('Сирена');
      await p2.locator('dialog textarea').fill('Пароходный сигнал');
      await p2.getByText('Сохранить',{exact:true}).click();
      await p2.waitForTimeout(2350);
      assert.equal((await status(w2)).pending,1);
      assert.match((await status(w2)).problem,/Нет связи/);
      assert.equal((await words(w2)).find(x=>x.key==='сирена').mine,'Пароходный сигнал');
      srv=createApp({token,dir}).listen(port,'127.0.0.1');await once(srv,'listening');
      await w2.evaluate(()=>Account.sync());
      assert.equal((await status(w2)).pending,0);
      console.log('Offline change survived server outage and was sent on reconnect');
      await click('Синхронизировать');await p.waitForTimeout(400);
      assert.equal((await words(w)).find(x=>x.key==='сирена').mine,'Пароходный сигнал');
      await p2.getByText('Добавить слово',{exact:true}).click();
      await p2.locator('dialog input').fill('Пароход');
      await p2.locator('dialog textarea').fill('Судно');
      await p2.getByText('Сохранить',{exact:true}).click();
      await p2.waitForTimeout(1900);
      assert.equal((await status(w2)).pending,0);
      await click('Выйти');await p.waitForTimeout(360);
      assert.equal((await status(w)).signed,false);
      assert.equal((await words(w)).length,3,'guest remains separate');
      await fill(p);assert.equal((await words(w)).length,5);
      console.log('Registration, two profiles, automatic sync, logout and return OK');
    }finally{await second.close()}
    assert.deepEqual(errors,[]);
    console.log('Manual input, saved meanings, practice, order, export & import OK');
  }finally{await b.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
  fixture.close();if(srv.listening){const closed=once(srv,'close');srv.close();await closed}
  if(path.dirname(dir)!==__dirname||!path.basename(dir).startsWith('tmp-'))throw Error('Unexpected temporary folder');
  fs.rmSync(dir,{recursive:true,force:true});
});
