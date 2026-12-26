(()=>{
  'use strict';
  const {api,ask,el,btn,icon,link,sourceName,dark}=SnUI;
  const {normal,clean,shorten,options}=Snoska;
  const editable=target=>target?.isContentEditable||!!target?.closest?.('input,textarea,select,[role="textbox"],[contenteditable]:not([contenteditable=false])');
  let prefs=options(),pointer,hold,last,host,root,frame,anchor,state,pending,seq=0,debounce,clearSelection=false;
  ask('settings').then(v=>prefs=v).catch(()=>{});
  api.storage.onChanged.addListener(ch=>{
    if(ch.prefs)prefs=options(ch.prefs.newValue);
    if(ch.profileChanged){hold=last=null;close()}
  });
  const quiet=(type,params)=>ask(type,params).catch(()=>{});
  // Only short excerpts from the same block, including neighbouring inline nodes.
  function nearby(range,text){
    if(!range||normal(text).includes(' '))return null;
    const node=range.startContainer;
    const anchor=node.nodeType===3?node.parentElement:node;
    const block=anchor?.closest('p,li,blockquote,td,pre,div,section,article,body');
    if(!block||editable(anchor))return null;
    function side(before){
      let n=before?range.startContainer:range.endContainer;
      const i=before?range.startOffset:range.endOffset;
      let out=n.nodeType===3?(before?n.data.slice(Math.max(0,i-130),i):n.data.slice(i,i+130)):'';
      if(n.nodeType!==3){
        const inner=n.childNodes[before?i-1:i];
        if(inner&&inner.nodeType===3)out=before?inner.data.slice(-130):inner.data.slice(0,130);
      }
      const step=before?'previousSibling':'nextSibling';
      for(let budget=16;budget>0&&n&&n!==block&&out.length<130;budget--){
        if(!n[step]){n=n.parentNode;continue}
        n=n[step];
        if(n.nodeType===1&&(n.matches('br,p,li,div,hr,section,article,script,style,input,textarea,select')||editable(n)))break;
        if(n.nodeType!==1&&n.nodeType!==3)continue;
        const str=(n.textContent||'');
        out=before?str.slice(-130)+' '+out:out+' '+str.slice(0,130);
      }
      return before?out.slice(-130).split(/[.!?;\n]/).at(-1):out.slice(0,130).split(/[.!?;\n]/)[0];
    }
    return {before:side(true),after:side(false)};
  }
  const fragment=q=>({text:q.text,around:nearby(q.range,q.text)});
  function selected(){
    const s=getSelection();
    if(!s?.rangeCount||s.isCollapsed||editable(s.anchorNode?.parentElement)||editable(s.focusNode?.parentElement))return;
    if(s.anchorNode?.getRootNode()===root)return;
    const text=clean(s.toString());
    if(!normal(text))return;
    const range=s.getRangeAt(0).cloneRange();
    return {text,range,selected:true};
  }
  function at(p){
    if(!p||editable(document.elementFromPoint(p.x,p.y)))return;
    const a=document.caretPositionFromPoint?.(p.x,p.y);
    const b=!a&&document.caretRangeFromPoint?.(p.x,p.y);
    const node=a?.offsetNode||b?.startContainer, off=a?.offset??b?.startOffset;
    if(node?.nodeType!==Node.TEXT_NODE||!node.parentElement||editable(node.parentElement))return;
    const from=Math.max(0,off-160);
    for(const word of node.data.slice(from,off+160).matchAll(/[a-zа-яё\u0301]+(?:[-'’][a-zа-яё\u0301]+)*/gi)){
      const start=from+word.index,end=start+word[0].length;
      if(start>off||end<off)continue;
      const range=new Range();
      range.setStart(node,start);range.setEnd(node,end);
      if([...range.getClientRects()].some(r=>p.x>=r.left-1&&p.x<=r.right+1&&p.y>=r.top-1&&p.y<=r.bottom+1))
        return {text:word[0],range};
    }
  }
  function context(p){
    const s=selected();
    if(s&&(!p||[...s.range.getClientRects()].some(r=>p.x>=r.left-2&&p.x<=r.right+2&&p.y>=r.top-3&&p.y<=r.bottom+3)))return s;
    return at(p)||s;
  }
  function close(){
    ++seq;clearTimeout(pending);host?.remove();host=root=frame=state=null;
  }
  function place(){
    if(!frame)return;
    const rect=anchor.range?.getBoundingClientRect?.();
    const x=rect?.width?rect.left:(pointer?.x??20),y=rect?.width?rect.top:(pointer?.y??24);
    const bottom=rect?.width?rect.bottom:y;
    const h=frame.offsetHeight,w=frame.offsetWidth;
    const y0=bottom+7+h<=innerHeight-8||y<8+h?bottom+7:y-7-h;
    frame.style.left=Math.max(8,Math.min(innerWidth-w-8,x))+'px';
    frame.style.top=Math.max(8,Math.min(innerHeight-h-8,y0))+'px';
  }
  function mount(){
    if(host)return;
    host=el('snoska-card');root=host.attachShadow({mode:'closed'});
    const style=new CSSStyleSheet();style.replaceSync(globalThis.SnoskaStyle);
    root.adoptedStyleSheets=[style];
    if(!anchor.selected&&anchor.range)for(const r of anchor.range.getClientRects()){
      const halo=el('div','halo');
      Object.assign(halo.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});
      root.append(halo);
    }
    frame=el('section','frame'+(dark(prefs.theme)?' dark':''));
    frame.setAttribute('role','dialog');frame.setAttribute('aria-label','Сноска');
    for(const ev of ['click','pointerdown','pointerup','keydown','keyup','mousedown','mouseup','contextmenu'])
      frame.addEventListener(ev,e=>e.stopPropagation());
    root.append(frame);document.documentElement.append(host);
  }
  function notice(msg){
    mount();frame.replaceChildren(el('div','info',msg));place();
  }
  async function open(query,visited=false){
    close();
    if(!query||!normal(query.text))return;
    anchor=query;
    const id=seq;
    if(query.text.length>1200){notice('Выделите фрагмент до 1 200 знаков.');return}
    pending=setTimeout(()=>notice('Ищу в словарях…'),135);
    try{
      const data=await ask('show',{...fragment(query),visited});
      if(id!==seq)return;
      clearTimeout(pending);
      prefs=data.cfg;
      state={...data,pinned:new Set(data.pinned),expanded:false,slim:prefs.line,editing:false};
      mount();draw();
      if(!prefs.disabled.includes('web')&&(!data.r.multi||data.r.tag)){
        const newer=await quiet('live',{...fragment(query),scope:state.scope});
        if(newer && id===seq && !state.editing){state.r=newer;draw()}
      }
    }catch(e){if(id===seq){clearTimeout(pending);notice(e.message)}}
  }
  const action=(label,img,fn)=>btn(label,fn,img,'',true);
  function pin(entry,forWord){
    const local=state;
    const active=forWord?local.pinned?.has(forWord):local.saved.some(e=>e.value===entry.value);
    const b=action(active?'Убрать из карточек':'В карточки','mark',async()=>{
      const record=await ask('edit',{scope:local.scope,text:forWord||local.r.text,source:entry.source,value:entry.value,act:'toggle'});
      if(local!==state)return;
      if(forWord){
        local.pinned??=new Set();
        if(record.saved.some(x=>x.value===entry.value))local.pinned.add(forWord);else local.pinned.delete(forWord);
      }else local.saved=record.saved;
      draw();
    });
    b.classList.toggle('on',!!active);
    b.setAttribute('aria-pressed',String(!!active));return b;
  }
  function draw(){
    const {r,expanded,editing,slim,mine}=state;
    const def=r.meanings[0],tr=r.translations[0];
    const main=r.lang==='en'||r.multi?tr||def:def||tr;
    const x=action('Закрыть','close',close);
    const prev=frame.scrollTop;
    frame.replaceChildren();frame.classList.remove('slim');
    if(editing){
      const box=el('textarea');
      box.maxLength=1200;box.value=mine;box.placeholder='Что это значит?';
      box.setAttribute('aria-label','Своё определение');
      const save=async()=>{
        const local=state;
        const row=await ask('edit',{scope:local.scope,act:'mine',text:r.text,value:box.value});
        if(state!==local)return;
        state.mine=row.mine;state.saved=row.saved;
        state.r.meanings=r.meanings.filter(x=>x.source!=='own');
        if(row.mine)state.r.meanings.unshift({value:row.mine,source:'own'});
        state.editing=false;draw();
      };
      box.onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey))save()};
      frame.append(el('header','',el('strong','head',shorten(r.text,40)),el('div','actions',x)),
        el('div','main',box,el('div','row',btn('Отмена',()=>{state.editing=false;draw()}),btn('Сохранить',save,null,'primary'))));
      place();box.focus();return;
    }
    if(slim&&main){
      frame.classList.add('slim');
      frame.append(el('strong','head',shorten(r.title,20)),el('span','',shorten(main.value,90)),
        action('Все значения','down',()=>{state.slim=false;draw()}),x);
      place();return;
    }
    const edit=()=>{state.editing=true;draw()};
    const title=r.multi?(r.tag||'Предложение'):r.title;
    const head=el('strong',r.multi?'head small':'head',title);
    head.title=title;
    const dir=r.lang.toUpperCase()+' → '+r.to.toUpperCase();
    frame.append(el('header','',head,el('span','tag',r.multi?dir:r.tag),
      el('div','actions',action('Своё определение','pen',edit),main&&pin(main),x)));
    const block=el('div','main');
    if(r.multi){
      const sentence=el('div','sentence');
      const phrase=r.phrases[0]?.word;
      const i=phrase?r.text.toLowerCase().indexOf(phrase.toLowerCase()):-1;
      if(i<0)sentence.append(r.text);
      else sentence.append(r.text.slice(0,i),el('mark','',r.text.slice(i,i+phrase.length)),r.text.slice(i+phrase.length));
      block.append(sentence);
    }
    if(!r.multi&&r.lang==='ru'&&def)block.append(el('div','def',shorten(def.value,180)));
    if(tr)block.append(el('div','tr',r.multi?tr.value:shorten(tr.value,130)));
    if(def&&(r.multi||r.lang==='en')&&(!tr||!tr.value.toLowerCase().includes(def.value.toLowerCase())))
      block.append(el('div','def',shorten(def.value,160)));
    if(!main)block.append(el('div','hint',r.translationError?'Модель перевода недоступна':'В словарях нет ответа'),btn('Записать своё значение',edit,'pen','primary'));
    frame.append(block);
    for(const p of r.phrases){
      const entry={source:'idiom',value:[p.tr,p.value].filter(Boolean).join(' · ')};
      frame.append(el('section','sense',el('div','sub',icon('book'),p.type,pin(entry,p.word)),
        el('strong','',p.word),p.tr&&el('div','tr',p.tr),el('div','',p.value)));
    }
    const all=[...r.meanings,...r.translations];
    if(expanded){
      for(const entry of all){
        frame.append(el('section','sense',el('div','sub',sourceName(entry,r),pin(entry)),
          el('div',r.translations.includes(entry)?'tr':'',entry.value)));
      }
      if(!prefs.disabled.includes('web')){
        const msg=r.online==='offline'?'Источник не отвечает':r.online==='empty'?'Нет статьи':'Поиск';
        frame.append(el('div','sense',el('div','sub',msg,' · ',link('Открыть поиск','https://'+r.lang+'.wikipedia.org/wiki/Special:Search?search='+encodeURIComponent(r.text)))));
      }
    }
    const count=Math.max(0,all.length-Number(!!tr)-Number(!!def));
    const more=expanded?'Свернуть':count?'Ещё '+count:'Источники';
    frame.append(el('footer','',btn('Словари',()=>quiet('library',{prefs:true}),'books'),
      btn(more,()=>{state.expanded=!expanded;draw()},expanded?'up':'down')));
    frame.scrollTop=prev;place();
  }

  // A tap of Shift is distinct from Shift+letter, Shift+Arrow and mouse selection.
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){hold=null;close();return}
    if(e.key!=='Shift'){hold=null;return}
    if(!e.isTrusted||e.repeat||!prefs.shift||e.altKey||e.ctrlKey||e.metaKey||e.isComposing
       ||e.target===host||editable(e.target)||editable(document.activeElement))return;
    hold=selected()||at(pointer);
  },true);
  document.addEventListener('keyup',e=>{
    if(e.key!=='Shift'||!e.isTrusted)return;
    const query=hold;hold=null;
    if(query&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!editable(e.target))open(query);
  },true);
  window.addEventListener('blur',()=>{hold=null});
  document.addEventListener('pointermove',e=>{
    if(e.isTrusted)pointer={x:e.clientX,y:e.clientY};
    if(e.buttons)hold=null;
  },{passive:true,capture:true});
  document.addEventListener('selectionchange',()=>{
    clearTimeout(debounce);
    if(host&&document.activeElement===host)return;
    debounce=setTimeout(()=>{
      const q=selected();
      if(q&&q.text.length<=1200){clearSelection=true;quiet('prepare',fragment(q))}
      else if(clearSelection){clearSelection=false;quiet('clearMenu')}
    },135);
  });
  document.addEventListener('pointerdown',e=>{
    if(!e.isTrusted||e.target===host)return;
    close();hold=null;
    if(e.button===2){
      pointer={x:e.clientX,y:e.clientY};
      last=editable(e.target)?null:context(pointer);
      if(last)quiet('prepare',fragment(last));else quiet('clearMenu');
    }else if(last){last=null;quiet('clearMenu')}
  },true);
  document.addEventListener('contextmenu',e=>{
    if(!e.isTrusted||e.target===host||editable(e.target))return;
    last=context(e.clientX||e.clientY?{x:e.clientX,y:e.clientY}:null);
    if(last)quiet('right',fragment(last));
    else quiet('clearMenu');
  },true);
  api.runtime.onMessage.addListener(m=>{
    if(m.type!=='openCard')return;
    const q=last||selected()||at(pointer);
    const text=clean(m.text||q?.text);
    if(text)open({...q,text},m.visited);
    else quiet('library');
  });
  window.addEventListener('resize',close);
  window.addEventListener('scroll',e=>{if(host&&e.target!==host)close()},{passive:true,capture:true});
})();

