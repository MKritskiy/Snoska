// Runs only in the extension background. Tokens never go into page messages or JSON exports.
globalThis.Account=(()=>{
  const api=globalThis.browser||chrome,origin=globalThis.SnoskaAPI;
  const alarm='snoska-sync',metaKey='account:'+origin;
  let current=Library,user=null,timer,running,problem='',locked=false;
  const permissions=['websiteContent','searchTerms','authenticationInfo','technicalAndInteraction','personallyIdentifyingInfo'];
  const messages={
    bad_login:'Для имени используйте от 3 до 40 букв, цифры, точку, дефис или подчёркивание.',
    bad_password:'Пароль должен содержать от 12 до 256 символов.',
    login_taken:'Это имя уже занято. Войдите или выберите другое.',
    bad_credentials:'Проверьте имя и пароль.',
    signup_closed:'На этом сервере закрыта регистрация.',
    busy:'Слишком много попыток. Попробуйте через минуту.',
    unauthorized:'Срок входа истёк. Войдите ещё раз.',
    bad_revision:'Версия данных на сервере изменилась. Сохраните локальную копию.',
    record_too_large:'Запись слишком большая. Экспортируйте словарь перед исправлением.'
  };
  async function request(path,data,session){
    if(api.menus&&!await api.permissions.contains({data_collection:permissions}))
      throw Error('Разрешите передачу данных для синхронизации в настройках Firefox.');
    const headers={'Content-Type':'application/json'};
    if(session)headers.Authorization='Bearer '+session.token;
    let response,result;
    try{
      response=await fetch(origin+'/v1/'+path,{method:'POST',body:JSON.stringify(data),headers,
        cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(14000)});
      result=await response.json();
    }catch{
      throw Error(origin.startsWith('http:')?'Нет связи с локальной Сноской. Проверьте Docker.':'Нет связи с сервером. Изменения сохранены на устройстве.');
    }
    if(!response.ok)throw Object.assign(Error(messages[result.error]||'Не удалось выполнить запрос. Код '+response.status),{code:response.status});
    return result;
  }
  function schedule(ms=1200){
    if(!user?.token)return;
    clearTimeout(timer);
    timer=setTimeout(()=>sync().catch(()=>{}),ms);
  }
  function select(session){
    clearTimeout(timer);running=null;problem='';
    if(current!==Library)current.close().catch(()=>{});
    user=session;current=user?Library.profile(user.id,schedule):Library;
    if(user?.token)api.alarms.create(alarm,{periodInMinutes:1});
    else api.alarms.clear(alarm);
  }
  const ready=Library.meta(metaKey).then(session=>{
    select(session||null);
    if(user?.token)schedule(400);
  });
  async function status(){
    await ready;
    const db=current;
    if(!user)return {signed:false,guestCount:(await Library.read()).length,origin};
    return {signed:true,login:user.login,expired:!user.token,origin,
      pending:await db.count(),last:await db.meta('synced')||0,problem};
  }
  // Only on a request to create an account. No session, credentials or dictionary data.
  async function signupAvailable(){
    try{
      const response=await fetch(origin+'/healthz',{cache:'no-store',credentials:'omit',
        referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(4500)});
      if(response.ok){
        const info=await response.json();
        if(info.ok===true&&typeof info.signup==='boolean')return info.signup;
      }
    }catch{ /* The sign-up endpoint remains authoritative if the health check is unavailable. */ }
    return null;
  }
  function signal(type='accountChanged'){
    if(type==='profileChanged')api.storage.local.set({profileChanged:Date.now()});
    api.runtime.sendMessage({target:'library',type}).catch(()=>{});
  }
  async function process(session,db){
    try{
      for(let i=0;i<30&&user===session;i++){
        const sent=await db.batch();
        if(user!==session)return;
        const result=await request('sync',sent,session);
        if(user!==session)return;
        const more=await db.accept(sent,result);
        if(result.rows.length||result.reset)signal();
        if(!more){
          await db.meta('synced',Date.now());
          problem='';return;
        }
      }
      schedule(1000);
    }catch(e){
      if(user===session){
        problem=e.message;
        if(e.code===401){
          user.token='';await Library.meta(metaKey,user);
          api.alarms.clear(alarm);
        }
      }
      throw e;
    }
  }
  async function sync(){
    await ready;
    if(!user?.token)return;
    if(running)return running;
    clearTimeout(timer);
    const task=process(user,current);running=task;
    try{await task}finally{if(running===task)running=null}
  }
  async function enter(type,login,password,includeGuest){
    await ready;
    if(locked||user?.token)throw Error('Сначала выйдите из текущего аккаунта.');
    locked=true;
    try{
      const data=await request('auth/'+type,{login,password});
      if(!data.token||!data.id||!data.login)throw Error('Сервер не подтвердил вход.');
      if(user&&user.id!==data.id){
        await request('auth/signout',{},data).catch(()=>{});
        throw Error('Выйдите из предыдущего аккаунта перед сменой пользователя.');
      }
      const session={id:data.id,login:data.login,token:data.token};
      await Library.meta(metaKey,session);
      select(session);
      if(includeGuest)await current.restore({version:1,items:await Library.read()});
      await sync().catch(()=>{});
      signal('profileChanged');return status();
    }finally{locked=false}
  }
  async function leave(){
    await ready;
    if(locked)throw Error('Дождитесь окончания входа.');
    locked=true;
    try{
      const old=user;
      clearTimeout(timer);
      if(running)await running.catch(()=>{});
      await Library.meta(metaKey,null);
      select(null);signal('profileChanged');
      if(old?.token)await request('auth/signout',{},old).catch(()=>{});
    }finally{locked=false}
  }
  api.alarms.onAlarm.addListener(a=>{if(a.name===alarm)sync().catch(()=>{})});
  return {ready,db:()=>current,enter,leave,sync,status,signupAvailable};
})();
