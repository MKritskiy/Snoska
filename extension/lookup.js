// Shared by the two browsers, the API and the local library.
(() => {
  const sources={
    own:['Мои определения','Текст, который вы ввели сами'],
    core:['Толковый словарь','Краткие статьи и русский Викисловарь'],
    ushakov:['Словарь Ушакова','Значения и примеры употребления'],
    dal:['Словарь Даля','Толкования и примеры XIX века'],
    idiom:['Обороты и пословицы','Устойчивые сочетания в тексте'],
    pair:['Русский ↔ Английский','FreeDict, Викисловарь и короткие переводы'],
    model:['Перевод на устройстве','Предложения и слова без перевода в словарях'],
    web:['Поиск в интернете','Краткая статья Википедии по запросу']
  };
  const clean=text=>String(text??'').trim().normalize('NFC').replace(/\s+/g,' ').replace(/\u2014/g,'–');
  const normal=text=>(clean(text).toLowerCase().replace(/ё/g,'е').replace(/\u0301/g,'').replace(/’/g,"'")
    .match(/[а-яa-z]+(?:[-'][а-яa-z]+)*/g)||[]).join(' ');
  function options(input={}) {
    const all=Object.keys(sources);
    const order=Array.isArray(input.order)?[...input.order]:[];
    if(order.includes('core')&&!order.includes('ushakov'))order.splice(order.indexOf('core')+1,0,'ushakov');
    return {order:[...new Set([...order,...all])].filter(s=>all.includes(s)),
      disabled:Array.isArray(input.disabled)?all.filter(k=>input.disabled.includes(k)):['web'],
      theme:['light','dark'].includes(input.theme)?input.theme:'auto',
      line:!!input.line, keep:input.keep!==false, shift:input.shift!==false};
  }
  function bucket(k) {
    let n=0;
    for(let i=0;i<Math.min(k.length,4);i++) n=(n*31+k.charCodeAt(i))%256;
    return n;
  }
  const irregular={was:'be',were:'be',did:'do',done:'do',seen:'see',saw:'see',went:'go',gone:'go',
    children:'child',teeth:'tooth',feet:'foot',wrote:'write',written:'write',mice:'mouse',men:'man',women:'woman',
    bought:'buy',ate:'eat',eaten:'eat',told:'tell',took:'take',taken:'take',ran:'run',knew:'know',
    known:'know',got:'get',thought:'think',had:'have',made:'make',left:'leave',said:'say',gave:'give',given:'give',
    brought:'bring',found:'find',better:'good',best:'good'};
  function stems(k) {
    const a=Object.hasOwn(irregular,k)?[irregular[k]]:[];
    if(/(ies|ied)$/.test(k)) a.push(k.slice(0,-3)+'y');
    if(/(es|ed|ing)$/.test(k)){
      const root=k.replace(/(es|ed|ing)$/,'');
      if(/(.)\1$/.test(root))a.push(root.slice(0,-1));
      a.push(root,root+'e');
    }
    if(k.endsWith('s'))a.push(k.slice(0,-1));
    return a.filter(s=>s.length>1);
  }
  const has=(map,k)=>Object.hasOwn(map,k)?map[k]:null;
  const shorten=(s,l)=>s.length<=l?s:s.slice(0,l-1).replace(/\s+\S{0,7}$/,'').trimEnd()+'…';
  function menu(r) {
    const tr=r.translations[0]?.value||'', def=r.meanings[0]?.value||'';
    const prefix=r.tag&&r.multi?r.tag+' · ':'';
    if (r.lang==='ru'&&!r.multi && def){
      const meaning=shorten(def,tr?46:68);
      const room=Math.min(34,68-meaning.length);
      const variants=tr.split(/[,;]/);
      while(variants.length>1&&variants.join(',').length>room)variants.pop();
      return [meaning,shorten(variants.join(','),room)].filter(Boolean).join(' · ');
    }
    if (tr||def) return prefix+shorten(tr||def,67-prefix.length);
    return 'Сноска · '+shorten(r.text,50);
  }
  // Neighbours stay in memory. Give adjacent words more weight than distant words.
  // A domain is useful only when both the context and a specific sense match.
  const domains=[
    [/^(пароход|кораб|судов|судн|теплоход|портов|причал|гуд|гудок|ревел|воет|завыл|звуч|заводск|тревог|воздушн|сигнал|полицей|пожар|скоро[йя]|машин|автомоб|завоет|слыш|громк|пронзит|фабрич|завыла|пароходств)/,/гуд[оаек]|воющ|сигнальн|сигнализ|предупред|звуков.*интенсивност|судов[а-я]* сигнал/],
    [/^(одиссе|миф|античн|древнегре|аргонавт|чарующ|обольст|сладкоголос|легенд|пением|волшебн|песн|пени[еяю]|пел[аи]|гомер|крылат)/,/миф|боговщин|древни[ехм] грек|заманива|завлека|полуженщин|морское существо/],
    [/^(дюгон|ламантин|млекопит|зоолог|ласты|водоросл)/,/млекопит|ласта|дюгон|ламантин/],
    [/^(двер|запер|отпер|ключ|откры|навесн|запир|скважин|багажник|врезн)/,/запир|замк|запор|отпир|открыва|запира|ключ[а-я]* от/],
    [/^(крепост|башн|корол|рыцар|средневек|феодал|княз|ров|дворц|замков)/,/крепост|феодал|укрепленн|замок.*здани|дворец/],
    [/^(родник|холодн|вод[аеуы]|бьет|исток|пь[ею]|журч|горн|бил[аи]?|напил)/,/источник|вод[уаы]|родник|поток/],
    [/^(стрел|тетив|лучник|оруж|натян|охотник)/,/стрел|тетив|оружи/],
    [/^(репчат|зелен|нарез|луков|обжар|суп|овощ|жарен|чеснок|огород|салат)/,/растени|овощ|луковиц|пищу|зелень/],
    [/^(river|shore|water|stream|lake|opposite|far|canal|берег|кос[аыу]|морск|речн|рек[иеау])/ ,/берег|отмел|полоса суши|водоем|рек[иа]/],
    [/^(loan|debit|credit|money|financial|кредит|деньг|вклад|финанс)/,/финанс|кредит|денежн/],
    [/^(волос|заплет|распустил|прическ|девич|длинн)/,/волос|плетен|прическ/],
    [/^(косит|косил|трав|луг[ао]?|сено)/,/скашив|косьб|кошени|срезыван/]
  ];
  function rank(r,around){
    if(!around||r.multi)return;
    const near=[normal(around.before).split(' ').reverse(),normal(around.after).split(' ')]
      .flatMap(a=>a.slice(0,8).map((w,i)=>[w,1/(i+1)])).filter(([w])=>w.length>=3&&w!==r.key);
    if(!near.length)return;
    const evidence=domains.map(([cue,match])=>[match,Math.max(0,...near.map(([w,n])=>cue.test(w)?n:0))]);
    const scores=new Map();
    for(const entry of r.meanings){
      const def=normal(entry.value);
      let n=0;
      for(const [match,w] of evidence)if(w&&match.test(def))n+=w*5;
      for(const [w,weight] of near)if(w.length>4&&def.includes(w.slice(0,-2)))n+=weight*2;
      scores.set(entry,n);
    }
    // Keep source priority intact. Within each source, order senses by context.
    r.meanings.sort((a,b)=>scores.get(b)-scores.get(a));
    const gloss=r.meanings.find(v=>v.source==='core'&&scores.get(v)>0);
    if(gloss&&r.lang==='ru'&&r.translations.some(t=>t.source==='pair')){
      // Keep other translations available in the expanded view.
      const equivalents={
        сирена:[[/гудок|воющ|мифолог|гудка|излучатель/,'siren'],[/млекопит/,'manatee, dugong']],
        замок:[[/запир/,'lock'],[/феодал|крепост/,'castle']],
        коса:[[/волос/,'braid'],[/кошени|скашив/,'scythe'],[/берег|отмел/,'spit']],
        ключ:[[/источник|воды/,'spring'],[/замк|запир/,'key']],
        лук:[[/растени|овощ/,'onion'],[/оружи|стрел/,'bow']]
      };
      const best=Object.hasOwn(equivalents,r.lemma)&&equivalents[r.lemma].find(([rx])=>rx.test(normal(gloss.value)));
      if(best)r.translations.unshift({source:'pair',value:best[1]});
    }
    if(r.lang==='en'&&r.meanings[0]?.source==='core'&&scores.get(r.meanings[0])>0){
      const sense=r.meanings[0];
      if(sense.title&&sense.value.length<=85)r.translations.unshift({...sense});
    }
  }
  class Dictionary {
    constructor(read) {this.read=read;this.cache=new Map()}
    async part(name) {
      let value=this.cache.get(name);
      if(!value) {
        value=this.read(name).catch(e=>{this.cache.delete(name);throw e});
        if(this.cache.size>=42)this.cache.delete(this.cache.keys().next().value);
      }
      this.cache.delete(name);
      this.cache.set(name,value);
      return value;
    }
    async lookup(k) {
      const i=bucket(k);
      const [d,u]=await Promise.all([this.part('d'+i),/^[а-я]/.test(k)?this.part('u'+i):null]);
      const row=has(d,k);
      return u&&has(u,k)?{t:k,...row,u:has(u,k)}:row;
    }
    async lemma(k,lang) {
      let row=await this.lookup(k);
      if(row)return [k,row];
      const candidates=lang==='ru'?[has(await this.part('m'+bucket(k)),k)]:stems(k);
      for(const base of candidates) {
        if(base && (row=await this.lookup(base)))return [base,row];
      }
      if(lang==='ru'&&candidates[0])return [candidates[0],{t:candidates[0]}];
      return [k,{}];
    }
    async local(raw,prefs={},mine='',around=null) {
      const text=clean(raw);
      if(text.length>1200 || !normal(text))throw new Error('Выберите слово или фразу до 1 200 знаков');
      const cfg=options(prefs), enabled=s=>!cfg.disabled.includes(s);
      const lang=(text.match(/[а-яё]/gi)||[]).length>(text.match(/[a-z]/gi)||[]).length?'ru':'en';
      const key=normal(text),words=key.split(' '),multi=words.length>1;
      const [lemma,row]=multi?[key,await this.lookup(key)||{}]:await this.lemma(key,lang);
      const r={text,key,lemma,lang,to:lang==='ru'?'en':'ru',multi,
        title:row.b?.[0]||row.i?.[0]||row.t||text,tag:row.b?.[1]||'',meanings:[],translations:[],phrases:[]};
      const add=(arr,source,value,title)=>{
        if(value && enabled(source))arr.push({source,value:clean(value),...(title?{title}:{})});
      };
      add(r.meanings,'own',mine);
      if(multi&&enabled('idiom')){
        const exp=await this.part('expressions');
        r.tag=has(exp,key)||'';
        if(row.i){
          add(r.meanings,'idiom',row.i[2]);
          add(r.translations,'idiom',row.i[1]);
        }
        if(!r.tag) {
          const seen=new Set();
          for(let i=0;i<words.length&&r.phrases.length<6;i++) {
            for(let j=Math.min(words.length,i+14);j>i+1;j--){
              const sub=words.slice(i,j).join(' '), type=has(exp,sub);
              if(!type || type==='Сочетание'||seen.has(sub))continue;
              const info=await this.lookup(sub);
              if(!info)continue;
              seen.add(sub);
              r.phrases.push({key:sub,word:info.i?.[0]||info.t,type,
                value:info.i?.[2]||info.w?.[0]||'',tr:info.i?.[1]||info.p?.slice(0,3).join(', ')||''});
              i=j-1;break;
            }
          }
        }
      }
      {
        add(r.meanings,'core',row.b?.[2]);
        for(const v of row.w||[])add(r.meanings,'core',v,row.t);
        for(const v of row.u||[])add(r.meanings,'ushakov',v);
        if(lang==='ru')add(r.meanings,'dal',row.d);
        if(row.p?.length) {
          for(let i=0;i<row.p.length;i+=4)add(r.translations,'pair',row.p.slice(i,i+4).join(', '));
        }
        if(lang==='en' && row.w?.length){
          const glosses=row.w.slice(0,3).join(', ');
          if(!row.b&&!row.i||!r.translations.length)add(r.translations,'core',glosses,row.t);
        }
      }
      rank(r,around);
      const modelFirst=r.translations.every(v=>cfg.order.indexOf('model')<cfg.order.indexOf(v.source));
      r.needsModel=enabled('model')&&(modelFirst || (multi&&!r.tag&&!row.p?.length));
      return sort(r,cfg);
    }
  }
  function sort(r,cfg) {
    for(const field of ['meanings','translations']){
      const seen=new Set();
      r[field]=r[field].sort((a,b)=>cfg.order.indexOf(a.source)-cfg.order.indexOf(b.source))
        .filter(x=>{const k=x.value.toLowerCase().replace(/\.$/,'');if(seen.has(k))return false;seen.add(k);return true});
    }
    return r;
  }
  async function augment(r,cfg,translate,online) {
    const pending=[];
    if(r.needsModel && translate)pending.push((async()=>{
      try{
        // Disambiguate a river bank when translating a crossing.
        const prompt=r.lang==='en'?r.text.replace(/\b(on|to|from|across to) the (other|opposite|far) bank\b/gi,'$1 the $2 riverbank'):r.text;
        const tr=clean(await translate(prompt,r.lang));
        if(tr && normal(tr)!==r.key)r.translations.push({source:'model',value:tr});
      }catch{r.translationError=true}
      r.needsModel=false;
    })());
    if(!cfg.disabled.includes('web')&&online&&r.key.length<=110&&(!r.multi||r.tag))pending.push((async()=>{
      try{
        const hit=await online(r.lemma,r.lang);
        if(hit)r.meanings.push({source:'web',value:clean(hit.value),title:hit.title});
        r.online=hit?'found':'empty';
      }catch{r.online='offline'}
    })());
    await Promise.all(pending);
    return sort(r,cfg);
  }
  async function webLookup(q,lang) {
    const u=new URL('https://'+lang+'.wikipedia.org/w/api.php');
    u.search=new URLSearchParams({origin:'*',format:'json',formatversion:'2',action:'query',
      prop:'extracts',exintro:'1',explaintext:'1',exsentences:'2',redirects:'1',titles:q[0].toUpperCase()+q.slice(1)});
    const request={credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(4000)};
    async function read(){
      const response=await fetch(u,request);
      if(!response.ok)throw new Error('Поиск временно недоступен');
      const result=await response.json();
      if(result.error)throw new Error('Источник не отвечает');
      return result.query?.pages?.[0];
    }
    let page=await read();
    if(!page?.extract){
      u.searchParams.delete('titles');
      u.searchParams.set('generator','search');
      u.searchParams.set('gsrsearch',q);
      u.searchParams.set('gsrlimit','1');
      page=await read();
    }
    return page?.extract?{title:page.title,value:shorten(clean(page.extract),540)}:null;
  }
  globalThis.Snoska={sources,options,clean,normal,shorten,Dictionary,augment,menu,webLookup};
})();

