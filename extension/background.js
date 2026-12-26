if (typeof importScripts==='function')importScripts('lookup.js','records.js','storage.js','config.js','account.js');
const ext=globalThis.browser||chrome, menus=ext.menus||ext.contextMenus;
const {normal,clean,options,menu,Dictionary,augment,webLookup}=Snoska;
const dictionary=new Dictionary(async name=>{
  const response=await fetch(ext.runtime.getURL('data/'+name+'.json.gz'));
  if(!response.ok)throw new Error('Словари не установлены');
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
});
let loading;
async function offscreen(){
  const url=ext.runtime.getURL('engine.html');
  if((await ext.runtime.getContexts({documentUrls:[url]})).length)return;
  loading??=ext.offscreen.createDocument({url:'engine.html',reasons:['WORKERS'],
    justification:'Перевод выделенного текста локальной моделью в отдельном потоке.'}).finally(()=>loading=null);
  await loading;
}
async function runModel(text,from){
  if(globalThis.translateLocal)return globalThis.translateLocal(text,from);
  await offscreen();
  const result=await ext.runtime.sendMessage({target:'engine',text,from});
  if(!result||result.error)throw new Error('Не удалось запустить перевод');
  return result.value;
}
let recent;
function translate(text,from){
  if(recent?.text===text&&recent.from===from)return recent.task;
  const task=runModel(text,from);
  recent={text,from,task};
  const clear=()=>{if(recent?.task===task)recent=null};
  task.then(()=>setTimeout(clear,15000),clear);
  return task;
}
const current=async()=>options((await ext.storage.local.get('prefs')).prefs);
const active=new Map();
let rev=0,displayed=false;
const MENU='snoska-read', DEFAULT='Сноска · Показать значение';
function register(){
  menus.removeAll().then(()=>{
    menus.create({id:MENU,title:DEFAULT,contexts:['selection','page','link'],
      documentUrlPatterns:['https://*/*','http://*/*']});
  }).catch(console.warn);
}
ext.runtime.onInstalled.addListener(register);
ext.runtime.onStartup.addListener(register);
async function paint(title,token) {
  if(token!==rev)return;
  try{
    await menus.update(MENU,{title:title.replace(/%s/gi,'％s').replace(/&/g,'&&')});
    if(displayed&&menus.refresh&&token===rev)await menus.refresh();
  }catch{ /* A background page can start before its menu is registered. */ }
}
function reset(){
  ++rev;active.clear();void paint(DEFAULT,rev);
}
ext.tabs.onActivated.addListener(reset);
ext.tabs.onRemoved.addListener(id=>{if(active.has(id))reset()});
ext.tabs.onUpdated.addListener((id,changes)=>{if(changes.status==='loading'&&active.has(id))reset()});
ext.windows.onFocusChanged.addListener(id=>{if(id!==ext.windows.WINDOW_ID_NONE)reset()});
if(menus.onShown){
  menus.onShown.addListener((info,tab)=>{
    if(!tab||info.editable){reset();return}
    displayed=true;
    const item=active.get(tab.id);
    if(item?.result && (!info.selectionText||normal(info.selectionText)===item.result.key))void paint(menu(item.result),rev);
    else if(!item&&info.selectionText&&info.selectionText.length<=1200)void Account.ready.then(()=>{if(!active.has(tab.id))return prepare(tab.id,info.frameId||0,info.selectionText,false)});
    else if(!item)void paint(DEFAULT,rev);
  });
  menus.onHidden.addListener(()=>{displayed=false});
}
menus.onClicked.addListener((info,tab)=>{
  if(info.menuItemId!==MENU||!tab||info.editable)return;
  const item=active.get(tab.id);
  ext.tabs.sendMessage(tab.id,{type:'openCard',text:info.selectionText||item?.text||'',
    visited:!!item?.checked},{frameId:info.frameId??item?.frame??0}).catch(()=>{});
});
async function local(text,cfg,around,db){
  const record=await db.read(normal(text));
  return {r:await dictionary.local(text,cfg,record?.mine,around),record};
}
// Preparing the native title is offline and has no storage side effects.
// Only the contextmenu event records a visit. The menu click reuses that visit.
function prepare(tabId,frame,text,checked,around=null){
  text=clean(text);
  if(!normal(text)||text.length>1200){reset();return}
  const db=Account.db();
  const context=JSON.stringify(around);
  let item=active.get(tabId);
  if(!item||item.text!==text||item.frame!==frame||item.context!==context||item.db!==db){
    const token=++rev;
    active.clear();
    item={text,frame,context,db,checked:false};
    active.set(tabId,item);
    void paint(DEFAULT,token);
    item.pending=(async()=>{
      const cfg=await current();
      const {r}=await local(text,cfg,around,db);
      item.result=r;
      if(r.meanings.length||r.translations.length)void paint(menu(r),token);
      if(r.needsModel&&(checked||token===rev||item.checked)){
        await augment(r,cfg,translate);
        void paint(menu(r),token);
      }
      return {r,cfg};
    })();
  }
  if(checked)item.checked=true;
  return item.pending.then(async({r,cfg})=>{
    if(checked)await db.visit(r,cfg.keep);
    return true;
  });
}
async function show(text,visited,around,db){
  const cfg=await current();
  const {r,record}=await local(text,cfg,around,db);
  await augment(r,cfg,translate);
  if(!visited)await db.visit(r,cfg.keep);
  const pinned=[];
  for(const p of r.phrases){
    const value=[p.tr,p.value].filter(Boolean).join(' · ');
    if((await db.read(p.key))?.saved.some(v=>v.value===value))pinned.push(p.word);
  }
  if(db!==Account.db())throw Error('Аккаунт изменился. Откройте подсказку ещё раз.');
  return {r,cfg,saved:record?.saved||[],mine:record?.mine||'',pinned,scope:db.scope};
}
async function live(text,around,db){
  const cfg=await current();
  if(cfg.disabled.includes('web'))return null;
  if(ext.menus && !(await ext.permissions.contains({data_collection:['websiteContent','searchTerms']})))return null;
  const {r}=await local(text,cfg,around,db);
  await augment(r,cfg,translate,webLookup);
  if(r.online==='found')await db.visit(r,cfg.keep,true);
  return r;
}
function openLibrary(hash=''){
  return ext.tabs.create({url:ext.runtime.getURL('library.html')+hash});
}
ext.action.onClicked.addListener(()=>openLibrary());
async function route(m,s){
  const fromUI=s.url?.split('#')[0]===ext.runtime.getURL('library.html');
  await Account.ready;
  const db=Account.db();
  const text=clean(m.text);
  if(m.type==='settings')return current();
  if(m.type==='library'){await openLibrary(m.prefs?'#settings':'');return true}
  if(m.type==='clearMenu'){if(active.has(s.tab?.id))reset();return true}
  if((m.type==='right'||m.type==='prepare')&&s.tab){
    return prepare(s.tab.id,s.frameId||0,text,m.type==='right',m.around);
  }
  if(m.type==='show')return show(text,m.visited,m.around,db);
  if(!fromUI&&['edit','live'].includes(m.type)&&m.scope!==db.scope)throw Error('Аккаунт изменился');
  if(m.type==='live')return live(text,m.around,db);
  if(m.type==='edit' && ['mine','toggle'].includes(m.act)){
    const result=await db.edit(m);
    reset();return result;
  }
  if(!fromUI)throw new Error('Недоступная операция');
  switch(m.type){
    case 'account':return Account.status();
    case 'signupAvailable':return Account.signupAvailable();
    case 'signin':case 'signup':{
      const data=await Account.enter(m.type,m.login,m.password,m.includeGuest);
      reset();return data;
    }
    case 'signout':await Account.leave();reset();return true;
    case 'sync':await Account.sync();reset();return Account.status();
    case 'prefs':
      await ext.storage.local.set({prefs:options(m.data)});reset();return current();
    case 'all':return db.read();
    case 'remove':await db.remove(m.key);reset();return true;
    case 'wipe':await db.wipe();reset();return true;
    case 'restore':reset();return db.restore(m.data);
    case 'grade':return db.edit({text,act:m.correct?'ok':'fail'});
    default:throw new Error('Неизвестная команда');
  }
}
ext.runtime.onMessage.addListener((m,s,reply)=>{
  if(!m||m.target||s.id!==ext.runtime.id)return;
  route(m,s).then(value=>reply({value:value??null}),e=>reply({error:e.message||'Ошибка Сноски'}));
  return true;
});

