globalThis.SnUI=(()=>{
  const api=globalThis.browser||chrome;
  async function ask(type,params={}){
    const res=await api.runtime.sendMessage({type,...params});
    if(!res||res.error)throw new Error(res?.error||'Обновите страницу для запуска Сноски');
    return res.value;
  }
  function el(name,cls='',...kids){
    const node=document.createElement(name);
    if(cls)node.className=cls;
    node.append(...kids.filter(k=>k!==undefined&&k!==null&&k!==false));
    return node;
  }
  const paths={
    pen:'M4 20l4.8-1 11-11a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L5 15zM14 6l4 4',
    mark:'M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4z',
    close:'M6 6l12 12M6 18L18 6', up:'M6 15l6-6 6 6',down:'M6 9l6 6 6-6',
    books:'M4 4v16M8 5v15M12 3v17M15 5l5 14M3 8h6M16 9l2-.5',
    book:'M12 6C8 3 5 3 2 4v14q5-1 10 2 5-3 10-2V4Q17 2 12 6v14',
    plus:'M4 12h16M12 4v16',trash:'M4 6h16M9 6V3h6v3M6 6l1 14h10l1-14M10 10v6m4-6v6',
    search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0M16 16l5 5',
    arrow:'M4 12h15m-6-6 6 6-6 6',check:'M4 12l5 5L20 6',
    settings:'M3 6h4m4 0h10M3 12h11m4 0h3M3 18h4m4 0h10M11 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0M18 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0M11 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0'
  };
  function icon(id){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const p=document.createElementNS(svg.namespaceURI,'path');
    for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
      'stroke-linecap':'round','stroke-linejoin':'round','stroke-width':'1.7','aria-hidden':'true'}))svg.setAttribute(k,v);
    p.setAttribute('d',paths[id]);svg.append(p);return svg;
  }
  function btn(label,fn,img,cls='',only=false){
    const b=el('button',cls,img&&icon(img),!only&&label);
    b.type='button';b.title=label;b.setAttribute('aria-label',label);
    b.addEventListener('click',fn);
    return b;
  }
  function link(label,url){
    const a=el('a','',label);
    a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';
    return a;
  }
  function sourceName(v,r){
    if(v.source==='core'&&v.title)return link('Викисловарь','https://ru.wiktionary.org/wiki/'+encodeURIComponent(v.title));
    if(v.source==='web')return link('Википедия','https://'+r.lang+'.wikipedia.org/wiki/'+encodeURIComponent(v.title));
    return Snoska.sources[v.source][0];
  }
  function dark(pref){return pref==='dark'||(pref==='auto'&&matchMedia('(prefers-color-scheme: dark)').matches)}
  return {api,ask,el,icon,btn,link,sourceName,dark};
})();
