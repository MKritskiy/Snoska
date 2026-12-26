// Only included in the directory builds. This file never requests remote resources.
(() => {
  const api=globalThis.browser||chrome, key='snoska-local-version';
  const installed=api.runtime.getManifest().version;
  const newer=version=>{
    const a=version.split('.').map(Number),b=installed.split('.').map(Number);
    for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]>b[i];
    return false;
  };
  async function check(){
    const url=api.runtime.getURL('snoska-build.json');
    try{
      const data=await (await fetch(url+'?check='+Date.now(),{cache:'no-store'})).json();
      if(data.project==='MKritskiy/Snoska'&&data.channel==='development'&&
         data.origin===globalThis.SnoskaAPI&&newer(data.version)){
        api.runtime.reload();
      }
    }catch{ /* A new directory may be in the middle of being mounted. */ }
  }
  api.alarms.onAlarm.addListener(a=>{if(a.name===key)check()});
  api.alarms.get(key).then(a=>{if(!a)api.alarms.create(key,{periodInMinutes:2})});
})();
