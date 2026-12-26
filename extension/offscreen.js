chrome.runtime.onMessage.addListener((m,s,reply)=>{
  if(s.id!==chrome.runtime.id || s.tab || m.target!=='engine')return;
  translateLocal(m.text,m.from).then(value=>reply({value}),()=>reply({error:true}));
  return true;
});
