// Optional regeneration of the original С¹ mark. Requires Playwright, Chromium and Georgia.
// The committed PNGs are the source of truth for builds on every operating system.
const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
async function render(){
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
  try{
    const page=await browser.newPage();
    if(!await page.evaluate(async()=> {
      const probe=new FontFace('GeorgiaCheck','local("Georgia Bold")');
      return Boolean(await probe.load().catch(()=>null));
    }))throw Error('Install the original Georgia Bold font before rendering');
    for(const n of [16,24,32,48,64,96,128,256]){
      const data=await page.evaluate(size=>{
        const c=document.createElement('canvas');
        c.width=c.height=size;
        const g=c.getContext('2d');
        g.scale(size/128,size/128);
        g.fillStyle='#14654f';
        g.beginPath();g.roundRect(2,2,124,124,31);g.fill();
        g.fillStyle='#fff9ed';g.font='bold 102px Georgia';g.fillText('С',13,102);
        g.fillStyle='#ffd38a';g.font='bold 51px Georgia';g.fillText('1',87,46);
        return c.toDataURL();
      },n);
      fs.writeFileSync(path.join(__dirname,'../extension/icons/',n+'.png'),Buffer.from(data.split(',')[1],'base64'));
    }
  }finally{await browser.close()}
}
render().catch(e=>{console.error(e);process.exitCode=1});

