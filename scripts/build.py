"""Build from the bundled data with Python 3.10+ and no package manager."""
import argparse, json, shutil, zipfile
from pathlib import Path
from urllib.parse import urlsplit
root=Path(__file__).resolve().parents[1]
src=root/'extension'
def manifest(ff):
    icons={str(n):f'icons/{n}.png' for n in (16,32,48,128)}
    m={
      'manifest_version':3,'name':'Сноска','version':'0.2.0',
      'description':'Толкования, переводы и карточки для чтения на русском и английском. Нажмите Shift над словом или откройте контекстное меню.',
      'icons':icons, 'action':{'default_title':'Сноска · Мой словарь','default_icon':icons},
      'permissions':['storage','unlimitedStorage','alarms']+(['menus'] if ff else ['contextMenus','offscreen']),
      'optional_host_permissions':['https://ru.wikipedia.org/*','https://en.wikipedia.org/*'],
      'options_ui':{'page':'library.html','open_in_tab':True},
      'content_security_policy':{'extension_pages':"script-src 'self' 'wasm-unsafe-eval'; object-src 'self'"},
      'content_scripts':[{'matches':['http://*/*','https://*/*'],'all_frames':True,
        'js':['lookup.js','ui.js','style.js','content.js'],'run_at':'document_idle'}]
    }
    if ff:
        m['browser_specific_settings']={'gecko':{'id':'snoska@local.reader','strict_min_version':'140.0',
          'data_collection_permissions':{'required':['none'],'optional':['websiteContent','searchTerms','authenticationInfo','technicalAndInteraction','personallyIdentifyingInfo']}}}
        m['background']={'scripts':['lookup.js','records.js','storage.js','config.js','account.js','translator.js','background.js']}
    else:
        m.update(minimum_chrome_version='123',background={'service_worker':'background.js'})
    return m

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--fast',action='store_true',help='Skip archives')
    parser.add_argument('--api-url',default='http://127.0.0.1:8787',help='Set the account service origin at build time')
    args=parser.parse_args()
    u=urlsplit(args.api_url)
    if not u.hostname or u.username!=None or u.password!=None or u.query or u.fragment or u.path not in ('','/') or (
        u.scheme!='https' and not (u.scheme=='http' and u.hostname in ('localhost','127.0.0.1'))):
        parser.error('Use an HTTPS origin or an HTTP loopback address')
    origin=u.scheme+'://'+u.netloc
    for name in ['chrome','firefox']:
        out=root/'dist'/name
        out.mkdir(exist_ok=True,parents=True)
        files=[]
        for path in src.rglob('*'):
            if not path.is_file() or path.name=='card.css':continue
            if name=='firefox' and path.name in ['engine.html','offscreen.js']:continue
            dest=out/path.relative_to(src)
            dest.parent.mkdir(exist_ok=True,parents=True)
            if not dest.exists() or dest.stat().st_mtime_ns!=path.stat().st_mtime_ns or dest.stat().st_size!=path.stat().st_size:
                shutil.copy2(path,dest)
            files.append(dest)
        (out/'manifest.json').write_text(json.dumps(manifest(name=='firefox'),ensure_ascii=False,indent=2),encoding='utf-8')
        (out/'style.js').write_text('globalThis.SnoskaStyle='+json.dumps((src/'card.css').read_text('utf-8'))+';',encoding='utf-8')
        (out/'config.js').write_text('globalThis.SnoskaAPI='+json.dumps(origin)+';',encoding='utf-8')
        files.extend([out/'manifest.json',out/'style.js',out/'config.js'])
        if not args.fast:
            # Firefox holds an installed ZIP open on Windows. Do not truncate it on update.
            version=manifest(True)['version']
            archive=root/'dist'/('Snoska-'+name+('-'+version if name=='firefox' else '')+'.zip')
            with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
                for f in sorted(files):
                    z.write(f,f.relative_to(out).as_posix(),compress_type=zipfile.ZIP_STORED if f.suffix=='.gz' else zipfile.ZIP_DEFLATED)
            print(name,archive.stat().st_size)
if __name__=='__main__':main()
