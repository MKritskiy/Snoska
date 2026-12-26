// Render the committed vector masters with sharp. End-user builds already contain the PNGs.
const sharp=require('sharp');
const path=require('node:path');
const root=path.join(__dirname,'..');
async function render(){
  for(const size of [16,24,32,48,64,96,128,256]){
    const svg=path.join(root,'design',size<=24?'icon-small.svg':'icon.svg');
    await sharp(svg,{density:576}).resize(size,size).png().toFile(path.join(root,'extension/icons',size+'.png'));
  }
}
render().catch(e=>{console.error(e);process.exitCode=1});

