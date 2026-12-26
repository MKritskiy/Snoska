'use strict';
const {api,ask,el,btn,link,icon,dark,sourceName}=SnUI;
const {normal,sources,shorten,clean}=Snoska;
const $=q=>document.querySelector(q), main=$('main'), dialog=$('dialog');
const pages={words:'Мой словарь',review:'Повторение',settings:'Словари',data:'Аккаунт'};
const fmt=n=>n.toLocaleString('ru-RU');
let all=[],cfg,page,filter='all',query='',limit=40,round,timer,epoch=0;
function notify(msg){
  const t=$('#toast');t.hidden=false;t.textContent=msg;
  clearTimeout(timer);timer=setTimeout(()=>t.hidden=true,3400);
}
window.addEventListener('unhandledrejection',event=>notify(event.reason?.message||'Проверьте введённые данные'));
for(const [k,v] of Object.entries(pages)){
  const a=el('a','',v);a.href='#'+k;a.dataset.p=k;$('nav').append(a);
}
$('#new').prepend(icon('plus'));$('#new').onclick=()=>editor();
const title=(t,sub)=>el('div','intro',el('h1','',t),sub&&el('p','muted',sub));
const field=(label,control)=>el('label','field',label,control);
const bar=(...kids)=>el('div','bar',...kids);
const column=(...kids)=>el('section','box',...kids);
const iconBtn=(label,name,fn)=>btn(label,fn,name,'flat',true);
const button=(text,action,img)=>btn(text,action,img,'primary');
function input(placeholder,value='',type='text'){
  const c=el('input');c.type=type;c.value=value;c.placeholder=placeholder;c.setAttribute('aria-label',placeholder);return c;
}
function stat(n,label){return el('div','stat',el('strong','',fmt(n)),el('div','muted',label))}
async function refresh(){
  all=(await ask('all')).sort((a,b)=>b.updated-a.updated);
}
function modal(...kids){
  dialog.replaceChildren(...kids);
  if(!dialog.open)dialog.showModal();
}
function head(t){return bar(el('h2','grow',t),iconBtn('Закрыть','close',()=>dialog.close()))}
function editor(x={},word=''){
  const name=input('Слово или фраза',x.text||word);name.required=true;name.maxLength=1200;name.readOnly=!!x.key;
  const note=el('textarea');note.rows=4;note.maxLength=1200;note.placeholder='Например, короткое толкование или перевод';note.value=x.mine||'';
  const save=button('Сохранить',()=>{});save.type='submit';
  const form=el('form','',head(x.key?'Своё определение':'Новая карточка'),field('Слово или фраза',name),
    field('Моё определение',note),el('p','muted','Сохранённое значение сразу попадёт в повторение.'),bar(save));
  form.onsubmit=async e=>{
    e.preventDefault();
    if(!normal(name.value)||(!x.mine&&!note.value.trim())){notify('Введите слово и определение');return}
    const found=all.find(y=>y.key===normal(name.value));
    if(!x.key&&found?.mine&&!confirm('Заменить своё определение для этого слова?'))return;
    await ask('edit',{text:name.value,act:'mine',value:note.value});
    dialog.close();query='';filter='all';round=null;await load();notify('Словарь обновлён');
  };
  modal(form);(x.key?note:name).focus();
}
function deck(){
  return all.flatMap(x=>x.saved.map(y=>({key:x.key,text:x.text,answer:y.value,source:y.source})));
}
async function detail(x,live){
  const values=live?[...live.meanings,...live.translations]:[...(x.mine?[{value:x.mine,source:'own'}]:[]),...x.saved,...x.last];
  const content=el('div','scroll');
  const seen=new Set();
  for(const entry of values){
    if(seen.has(entry.value))continue;
    seen.add(entry.value);
    const marked=x.saved.some(y=>y.value===entry.value);
    const mark=iconBtn(marked?'Убрать из карточек':'В карточки','mark',async()=>{
      x=await ask('edit',{text:x.text,act:'toggle',source:entry.source,value:entry.value});
      round=null;await refresh();if(page==='words')words();detail(x,live);
    });
    mark.classList.toggle('filled',marked);
    content.append(el('div','item',el('div','grow',el('small','muted',live?sourceName(entry,live):sources[entry.source][0]),el('p','',entry.value)),mark));
  }
  if(!seen.size)content.append(el('p','muted','Нет подходящих статей. Добавьте своё определение.'));
  if(live?.phrases.length)for(const p of live.phrases)content.append(el('div','item',p.type+' · '+p.word+' · '+p.value));
  modal(head(x.text),content,bar(btn('Своё определение',()=>editor(x),'pen'),
    !live&&btn('Проверить заново',()=>lookup(x.text),'search')));
}
async function lookup(text){
  if(!normal(text))return;
  const data=await ask('show',{text});
  await refresh();
  if(page==='words')words();
  const x=all.find(y=>y.key===data.r.key)||{text,saved:data.saved,mine:data.mine,last:[]};
  detail(x,data.r);
  if(!cfg.disabled.includes('web')){
    const first=dialog.firstChild;
    const r=await ask('live',{text});
    if(r&&dialog.open&&dialog.firstChild===first)detail(x,r);
  }
}
function words(){
  const count=all.reduce((a,x)=>a+x.views,0), ok=all.reduce((a,x)=>a+x.ok,0), answers=all.reduce((a,x)=>a+x.ok+x.fail,0);
  const search=input('Найти слово или проверить фразу',query,'search');search.maxLength=1200;
  const go=button('Проверить',()=>lookup(search.value));
  const results=el('section','list'),tabs=bar();
  const paint=()=>{
    tabs.replaceChildren();
    for(const [id,label] of [['all','Все записи'],['saved','В карточках'],['mine','Мои определения']]){
      const b=btn(label,()=>{filter=id;limit=40;paint()},null,filter===id?'tab active':'tab');tabs.append(b);
    }
    const q=normal(query);
    const rows=all.filter(x=>(filter==='all'||(filter==='saved'?x.saved.length:x.mine))&&(!q||x.key.includes(q)||
      normal(x.mine).includes(q)||[...x.last,...x.saved].some(y=>normal(y.value).includes(q))));
    results.replaceChildren();
    if(!rows.length){
      const empty=el('div','empty',icon(all.length?'search':'book'),el('h2','',q?'Совпадений нет':all.length?'Пока пусто':'Первое слово'),
        el('p','muted',q?'Нажмите Enter, чтобы проверить текст в словарях.':all.length?'Отметьте нужное значение закладкой.':'Наведите курсор на слово на сайте и нажмите Shift. Или выделите фразу и откройте меню правой кнопкой мыши.'));
      if(!all.length&&!q)empty.append(btn('Попробовать на слове «сумерки»',()=>lookup('сумерки'),'arrow'));
      results.append(empty);
    }
    for(const x of rows.slice(0,limit)){
      const answer=x.mine||x.saved[0]?.value||x.last[0]?.value||'Добавьте определение';
      const open=el('button','entry',el('strong','',shorten(x.text,60)),el('span','summary',shorten(answer,130)));
      open.onclick=()=>detail(x);
      const visits=el('small','visits',x.views?'× '+fmt(x.views):'');
      visits.title=new Date(x.updated).toLocaleString('ru-RU');
      const remove=iconBtn('Удалить запись','trash',async()=>{
        if(!confirm('Удалить «'+shorten(x.text,65)+'» вместе с карточками?'))return;
        await ask('remove',{key:x.key});round=null;await load();
      });
      results.append(el('div','item',open,visits,x.saved.length?el('span','filled',icon('mark')):el('span','spacer'),
        iconBtn('Редактировать','pen',()=>editor(x)),remove));
    }
    if(rows.length>limit)results.append(btn('Показать ещё',()=>{limit+=40;paint()},'down'));
  };
  search.oninput=()=>{query=search.value;limit=40;paint()};
  search.onkeydown=e=>{if(e.key==='Enter')lookup(search.value)};
  paint();
  main.replaceChildren(title('Мой словарь'),el('div','stats',stat(count,'Проверки'),stat(all.length,'Уникальные записи'),stat(deck().length,'В карточках'),
    stat(answers?Math.round(100*ok/answers)+' %':'–','Верных ответов')),
    el('div','search',icon('search'),search,go),tabs,results);
}
function shuffled(a){
  const b=[...a];
  for(let i=b.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[b[i],b[j]]=[b[j],b[i]]}
  return b;
}
function review(){
  const cards=deck();
  const start=mode=>{round={mode,items:shuffled(cards).slice(0,15),i:0,right:0};review()};
  const controls=bar(button('Карточки',()=>start('cards'),'book'),btn('Тест',()=>start('quiz')));
  controls.lastChild.disabled=new Set(cards.map(c=>c.key)).size<2||new Set(cards.map(c=>c.answer)).size<2;
  main.replaceChildren(title('Повторение','До 15 случайных карточек за подход.'));
  if(!cards.length){
    main.append(column(el('h2','','Сохраните первое значение'),el('p','muted','Нажмите закладку в подсказке или в истории. Можно ввести своё определение вручную.'),btn('Добавить слово',()=>editor(),'plus')));return;
  }
  const area=column();area.classList.add('practice');main.append(area);
  if(!round||round.i>=round.items.length){
    area.append(el('h2','',round?'Верно '+round.right+' из '+round.items.length:'Карточек для повторения · '+cards.length),
      el('p','muted',controls.lastChild.disabled?'Для теста добавьте ещё одно слово с другим значением.':'Вспоминайте значение самостоятельно или выбирайте из вариантов.'),controls);return;
  }
  const c=round.items[round.i], progress=el('progress');progress.max=round.items.length;progress.value=round.i+1;
  area.append(bar(el('span','grow muted',(round.i+1)+' из '+round.items.length),btn('Завершить',()=>{round=null;review()},null,'flat')),
    progress,el('h2','term',c.text));
  const next=async correct=>{
    if(round.busy)return;
    const r=round;r.busy=true;
    await ask('grade',{text:c.text,correct});r.right+=Number(correct);r.i++;r.busy=false;
    if(page==='review'&&round===r)review();
  };
  const reveal=()=>{
    area.lastChild.remove();area.append(el('p','answer',c.answer),bar(btn('Повторить',()=>next(false)),button('Помню',()=>next(true),'check')));
  };
  const wrong=[...new Set(shuffled(cards).filter(x=>x.key!==c.key&&x.answer!==c.answer).map(x=>x.answer))].slice(0,3);
  if(round.mode==='cards'||!wrong.length)area.append(button('Показать ответ',reveal));
  else{
    const choices=el('div','choices');
    for(const value of shuffled([c.answer,...wrong])){
      const option=btn(value,()=>{
        for(const node of choices.children){node.disabled=true;node.classList.toggle('correct',node.textContent===c.answer)}
        const correct=value===c.answer;
        if(!correct)option.classList.add('incorrect');
        area.append(bar(el('strong','grow',correct?'Верно':'Правильный ответ выделен зелёным'),button('Дальше',()=>next(correct),'arrow')));
      });
      choices.append(option);
    }
    area.append(choices);
  }
}
async function save(){
  cfg=await ask('prefs',{data:cfg});document.documentElement.classList.toggle('dark',dark(cfg.theme));
}
function toggle(label,help,value,change){
  const c=input(label,'','checkbox');c.checked=value;
  c.onchange=async()=>{
    c.disabled=true;
    try{if(await change(c.checked)===false)c.checked=!c.checked}
    catch(e){c.checked=!c.checked;notify(e.message)}
    finally{c.disabled=false}
  };
  return el('label','switch',el('span','grow',el('strong','',label),el('small','muted',help)),c);
}
async function requestPermission(origins=[],data_collection=[]){
  if(!origins.length&&!api.menus)return true;
  const req={origins};
  if(api.menus)req.data_collection=data_collection;
  const ok=await api.permissions.request(req);
  if(!ok)notify('Браузер не предоставил разрешение');
  return ok;
}
async function settings(){
  const panel=column(),appearance=column();
  function draw(){
    panel.replaceChildren(el('h2','','Приоритет источников'),el('p','muted','В начале списка поставьте тот источник, чей ответ хотите видеть первым. Отдельно выбираются первое толкование и первый перевод.'));
    cfg.order.forEach((s,i)=>{
      const move=async step=>{
        const to=i+step;
        if(to<0||to>=cfg.order.length)return;
        [cfg.order[to],cfg.order[i]]=[s,cfg.order[to]];await save();draw();
      };
      const [name,desc]=sources[s];
      const up=iconBtn('Выше · '+name,'up',()=>move(-1)),down=iconBtn('Ниже · '+name,'down',()=>move(1));
      up.disabled=!i;down.disabled=i===cfg.order.length-1;
      const sw=toggle(name,desc,!cfg.disabled.includes(s),async on=>{
        if(on&&s==='web'&&!await requestPermission(['https://ru.wikipedia.org/*','https://en.wikipedia.org/*'],['websiteContent','searchTerms']))return false;
        cfg.disabled=on?cfg.disabled.filter(q=>q!==s):[...cfg.disabled,s];
        await save();
      });
      panel.append(el('div','item',el('small','num',String(i+1)),sw,up,down));
    });
    panel.append(el('p','muted','При включённом поиске открытие подсказки отправляет слово или устойчивое выражение в Википедию. Выделение текста и само меню ПКМ работают локально. Перевод моделью нужен для предложений и пропусков в словарях.'),
      btn('Вернуть исходный порядок',async()=>{cfg.order=Object.keys(sources);await save();draw()}));
  }
  draw();
  const theme=el('select');
  for(const [v,t] of [['auto','Как в системе'],['light','Светлая'],['dark','Тёмная']])theme.append(new Option(t,v,false,cfg.theme===v));
  theme.onchange=async()=>{cfg.theme=theme.value;await save()};
  appearance.append(el('h2','','Подсказка'),bar(el('label','grow','Тема'),theme));
  for(const [k,name,help] of [['shift','Нажатие Shift','Короткое нажатие над словом или выделенным текстом'],
    ['line','В одну строку','Сначала показывать сокращённый ответ'],['keep','История проверок','Автоматически записывать слова и выделенные фразы на этом устройстве']]){
    appearance.append(toggle(name,help,cfg[k],async on=>{cfg[k]=on;await save()}));
  }
  const sourcesBox=column(el('h2','','Локальная база'));
  const summary=await (await fetch('data/index.json')).json();
  sourcesBox.append(el('p','muted',fmt(summary.entries)+' слов и выражений, '+fmt(summary.forms)+' словоформ. Работает без сети.'),
    link('Источники и лицензии','notices/index.html'));
  if(page==='settings')main.replaceChildren(title('Словари'),el('div','columns',panel,el('div','stack',appearance,sourcesBox)));
}
async function dataPage(){
  const exportNow=async()=>{
    await refresh();
    const blob=new Blob([JSON.stringify({version:1,items:all})],{type:'application/json'});
    const a=el('a');a.href=URL.createObjectURL(blob);a.download='Snoska-'+new Date().toISOString().slice(0,10)+'.json';
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  };
  async function restore(data){
    if(!confirm('Объединить копию с текущим словарём? При совпадении слова останется более свежая запись.'))return;
    const n=await ask('restore',{data});round=null;await load();notify('Обновлено записей · '+fmt(n));
  }
  const file=input('Файл резервной копии','','file');file.accept='.json';file.hidden=true;
  file.onchange=async()=>{
    try{
      const f=file.files[0];if(!f)return;
      if(f.size>64*1024*1024)throw new Error('Файл больше 64 МБ');
      await restore(JSON.parse(await f.text()));
    }catch{notify('Не удалось прочитать копию Сноски')}
    finally{file.value=''}
  };
  const local=column(el('h2','','Файл словаря'),el('p','muted','В копию входят история, свои определения, карточки и результаты повторения. Файл JSON хранится в открытом виде.'),
    bar(button('Скачать копию',exportNow),btn('Импортировать',()=>file.click()),file));
  const info=await ask('account');
  if(page!=='data')return;
  const panel=column();
  panel.classList.add('account');
  const status=el('div','notice');
  status.setAttribute('role','status');
  const badge=el('span','badge',new URL(info.origin).host);
  badge.title='Сервер синхронизации · '+info.origin;
  const showError=e=>{status.className='notice error';status.textContent=e.message};
  async function leave(){
    const latest=await ask('account');
    if(latest.pending&&!confirm('Есть неотправленные изменения. Они останутся в этом профиле до следующего входа в аккаунт. Выйти?'))return;
    await ask('signout');query='';filter='all';round=null;await load();
    notify('Открыт локальный словарь');
  }
  function auth(create=false){
    panel.replaceChildren();
    const login=input('Имя пользователя',info.login||''),password=input('Пароль','','password');
    login.autocomplete='username';login.name='username';login.required=true;login.maxLength=40;
    login.readOnly=!!info.expired;
    password.autocomplete=create?'new-password':'current-password';
    password.name='password';password.required=true;password.minLength=12;password.maxLength=256;
    const include=input('Скопировать локальные записи','','checkbox');
    include.checked=!!create;
    const submit=el('button','primary',create?'Зарегистрироваться':'Войти');
    submit.type='submit';
    const switchMode=btn(create?'Уже есть аккаунт':'Создать аккаунт',async()=>{
      status.className='notice';status.textContent='';
      if(create){auth(false);return}
      switchMode.disabled=submit.disabled=true;
      status.textContent='Проверяю доступность регистрации…';
      try{
        const available=await ask('signupAvailable');
        if(!form.isConnected)return;
        if(available===false){
          status.textContent='Регистрация закрыта. Войдите в существующий аккаунт или продолжайте без входа.';
          return;
        }
        status.textContent='';
        auth(true);
      }catch(e){showError(e)}
      finally{switchMode.disabled=submit.disabled=false}
    },null,'flat');
    const form=el('form','account-form',
      field('Логин',login),field('Пароль',password),
      create&&el('small','muted','Не меньше 12 символов. Сохраните пароль в менеджере паролей. Сброс по почте пока недоступен.'),
      info.guestCount>0&&el('label','include',include,el('span','','Скопировать локальные записи в аккаунт ('+fmt(info.guestCount)+')')),
      status,bar(submit,info.expired?btn('Выйти',leave):switchMode));
    form.onsubmit=async e=>{
      e.preventDefault();
      if(submit.disabled)return;
      submit.disabled=true;switchMode.disabled=true;
      status.className='notice';status.textContent='Подключение…';
      try{
        const allowed=await requestPermission([],['websiteContent','searchTerms','authenticationInfo','technicalAndInteraction','personallyIdentifyingInfo']);
        if(!allowed){status.textContent='Нет разрешения на синхронизацию';return}
        const session=await ask(create?'signup':'signin',{login:login.value.trim(),password:password.value,includeGuest:!!info.guestCount&&include.checked});
        password.value='';filter='all';query='';round=null;await load();
        notify(session.problem||'Выполнен вход · '+session.login);
      }catch(e){showError(e)}
      finally{submit.disabled=false;switchMode.disabled=false}
    };
    panel.append(bar(el('h2','grow',info.expired?'Войдите повторно':create?'Новый аккаунт':'Вход в Сноску'),badge),
      el('p','muted','После входа история проверок, личные определения, закладки и результаты повторения автоматически синхронизируются. Без входа всё остаётся на устройстве.'),form);
  }
  if(!info.signed||info.expired)auth();
  else{
    const indicator=el('p','muted');
    function update(s){
      indicator.textContent=s.problem|| (s.pending?'Ожидают отправки · '+s.pending:s.last?
        'Синхронизировано '+new Date(s.last).toLocaleString('ru-RU'):'Синхронизация…');
      indicator.classList.toggle('error',!!s.problem);
    }
    const now=button('Синхронизировать',async()=>{
      now.disabled=true;status.textContent='Проверяю изменения…';
      try{update(await ask('sync'));await refresh();status.textContent='Словарь обновлён'}
      catch(e){showError(e);if((await ask('account')).expired)await load()}
      finally{now.disabled=false}
    });
    update(info);
    panel.append(bar(el('span','avatar',info.login[0].toUpperCase()),el('h2','grow',info.login),badge),
      el('p','muted','Словарь доступен без сети. Сноска отправляет изменения после редактирования и проверяет обновления каждую минуту.'),
      indicator,status,bar(now,btn('Выйти',leave)));
    const interval=setInterval(async()=>{
      if(!indicator.isConnected){clearInterval(interval);return}
      const latest=await ask('account');
      if(!latest.signed||latest.expired||latest.login!==info.login){clearInterval(interval);await load();return}
      update(latest);
    },3500);
  }
  const impact=info.signed?'Удаление затронет все устройства этого аккаунта после синхронизации.':'Очистка затронет только локальный словарь этого браузера.';
  const remove=btn('Очистить словарь',async()=>{
    if(!confirm('Удалить все записи, закладки и результаты? '+impact))return;
    await ask('wipe');all=[];round=null;await load();notify('Словарь очищен');
  },'trash','danger');
  main.replaceChildren(title('Аккаунт и данные'),el('div','columns',panel,el('div','stack',local,
    column(el('h2','','Удаление данных'),el('p','muted',impact),remove))));
}
api.runtime.onMessage.addListener(m=>{
  if(m?.target!=='library')return;
  if(m.type==='profileChanged'){dialog.close();round=null;query='';filter='all';load()}
  else if(m.type==='accountChanged'&&page==='words'&&!dialog.open&&document.activeElement?.type!=='search')load();
});
async function load(){
  const id=++epoch;
  page=location.hash.slice(1);
  if(!Object.hasOwn(pages,page))page='words';
  document.title=pages[page]+' · Сноска';
  $('nav').querySelectorAll('a').forEach(a=>a.classList.toggle('active',a.dataset.p===page));
  [cfg]=await Promise.all([ask('settings'),refresh()]);
  if(id!==epoch)return;
  document.documentElement.classList.toggle('dark',dark(cfg.theme));
  await ({words,review,settings,data:dataPage})[page]();
}
window.addEventListener('hashchange',()=>{dialog.close();round=null;load()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!dialog.open&&page==='words')load()});
load();

