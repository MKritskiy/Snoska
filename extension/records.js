// Deterministic operations shared by IndexedDB and SQLite. Data never includes page context.
globalThis.Records=(()=>{
  function check(condition){
    if(!condition)throw Object.assign(new Error('Некорректная запись словаря'),{status:400});
  }
  const count=v=>Number.isSafeInteger(v)&&v>=0?v:0;
  function text(v,max=1200){
    check(typeof v==='string'&&v.length<=max);
    return Snoska.clean(v);
  }
  function line(a){
    check(a&&Object.hasOwn(Snoska.sources,a.source)&&typeof a.source==='string');
    return {source:a.source,value:text(a.value,2400)};
  }
  function entries(lines){
    check(Array.isArray(lines)&&lines.length<=500);
    return lines.map(line);
  }
  function parse(raw){
    check(raw&&typeof raw.kind==='string');
    const {kind}=raw, at=Math.min(Date.now()+60000,count(raw.at));
    if(kind==='wipe')return {kind,at};
    const term=text(raw.text),key=Snoska.normal(term);
    check(key&&key.length<=1200);
    const op={kind,at,text:term,key};
    switch(kind){
      case 'delete':return op;
      case 'mine':return {...op,value:text(raw.value,2400)};
      case 'mark':return {...op,...line(raw),on:!!raw.on};
      case 'grade':return {...op,correct:!!raw.correct};
      case 'visit':return {...op,extra:!!raw.extra,last:entries(raw.last)};
      case 'merge':return {...op,mine:text(raw.mine||'',2400),last:entries(raw.last),saved:entries(raw.saved),
        ok:count(raw.ok),fail:count(raw.fail),views:count(raw.views)};
      default:check(false);
    }
  }
  function mergeEntry(record){
    return parse({...record,kind:'merge',at:record.updated});
  }
  function apply(old,op){
    const {kind,text,key,at}=op;
    if(kind==='delete')return null;
    const x=old||{key,text,views:0,mine:'',saved:[],last:[],ok:0,fail:0,updated:0};
    switch(kind){
      case 'merge':{
        if(old&&at<=x.updated)return x;
        const {mine,last,saved,ok,fail,views}=op;
        return {key,text,mine,last,saved,ok,fail,views,updated:at};
      }
      case 'visit':
        if(!op.extra)x.views++;
        if(at>=Number(x.seen||0)){x.text=text;x.last=op.last;x.seen=at}
        break;
      case 'mine':
        x.saved=x.saved.filter(y=>y.source!=='own'||y.value!==x.mine);
        x.mine=op.value;
        if(x.mine)x.saved.unshift({source:'own',value:x.mine});
        break;
      case 'mark':
        x.saved=x.saved.filter(y=>y.value!==op.value);
        if(op.on)x.saved.push(line(op));
        break;
      case 'grade':x[op.correct?'ok':'fail']++;break;
      default:check(false);
    }
    x.updated=Math.max(at,x.updated);
    return x;
  }
  return {parse,apply,mergeEntry};
})();
