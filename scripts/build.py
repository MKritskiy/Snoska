"""Build the extension using Python 3.10+ and local inputs only."""
import argparse, hashlib, json, os, re, shutil, tempfile, zipfile
from pathlib import Path
from urllib.parse import urlsplit

root=Path(__file__).resolve().parents[1]
src=root/'extension'
version=(root/'VERSION').read_text('utf-8').strip()
if not re.fullmatch(r'(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)',version) or max(map(int,version.split('.')))>65535:
    raise ValueError('VERSION must contain three numbers from 0 to 65535')

def public_settings(file):
    # Only public values are allowed into a browser build. Never evaluate shell syntax.
    values={}
    if file.exists():
        for line in file.read_text('utf-8-sig').splitlines():
            key,sep,value=line.partition('=')
            if sep and key.strip() in ('SNOSKA_API_URL','SNOSKA_PORT','SNOSKA_DOMAIN'):
                values[key.strip()]=value.strip().strip('"\'')
    return values

def origin_for(override=None,store=False,env_file=root/'.env'):
    file=public_settings(env_file)
    def get(k):return os.getenv(k) or file.get(k,'')
    origin=override or get('SNOSKA_API_URL')
    if not origin:
        domain=get('SNOSKA_DOMAIN')
        origin='https://'+domain if domain else 'http://127.0.0.1:'+(get('SNOSKA_PORT') or '8787')
    url=urlsplit(origin)
    local=url.hostname in ('localhost','127.0.0.1')
    if (not url.hostname or url.username is not None or url.password is not None or url.query or url.fragment
        or url.path not in ('','/') or not re.fullmatch(r'[a-zA-Z0-9.-]+(?::\d+)?',url.netloc)
        or url.port==0 or not (url.scheme=='https' or (url.scheme=='http' and local))):
        raise ValueError('Only an HTTPS origin or HTTP loopback address is accepted')
    if store:
        host=url.hostname
        reserved=('example.org','example.com','example.net')
        if (local or '.' not in host or len(host)>253 or host.rsplit('.',1)[1].isdigit()
            or host.endswith(('.local','.localhost','.invalid','.test','.example','.internal'))
            or any(host==d or host.endswith('.'+d) for d in reserved)
            or not all(re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?',part) for part in host.split('.'))):
            raise ValueError('Store builds need a real HTTPS domain in SNOSKA_API_URL')
    return url.scheme+'://'+url.netloc.lower()

def manifest(ff,store=False,*,origin=''):
    sizes=[16,24,32,48,64,96,128,256]
    icons={str(n):f'icons/{n}.png' for n in sizes}
    m={
      'manifest_version':3,'name':'Сноска','version':version,
      'description':'Толкования, переводы и карточки для чтения на русском и английском. Нажмите Shift над словом или откройте контекстное меню.',
      'icons':icons,'action':{'default_title':'Сноска · Мой словарь','default_icon':icons},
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
        scripts=['lookup.js','records.js','storage.js','config.js','account.js','translator.js','background.js']
        if not store:scripts.append('dev-reload.js')
        m['background']={'scripts':scripts}
    else:
        # Chrome can keep the old worker across restarts of an unpacked extension.
        # A new entry URL makes it load the matching configuration before accessing sessions.
        endpoint=hashlib.sha256(origin.encode()).hexdigest()[:12]
        m.update(minimum_chrome_version='123',background={'service_worker':f'start-{version}-{endpoint}.js'})
    return m

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--fast',action='store_true',help='Skip archives')
    parser.add_argument('--store',action='store_true',help='Build packages for Chrome Web Store and Firefox Add-ons')
    parser.add_argument('--api-url',help='Override SNOSKA_API_URL')
    args=parser.parse_args()
    try:origin=origin_for(args.api_url,args.store)
    except ValueError as exc:parser.error(str(exc))
    base=root/'dist'
    if args.store:base/='store'
    for name in ['chrome','firefox']:
        out=base/name
        out.mkdir(exist_ok=True,parents=True)
        files=[]
        def write(path,content):
            dest=out/path
            dest.write_text(content,encoding='utf-8',newline='\n')
            files.append(dest)
        for path in sorted(src.rglob('*')):
            if not path.is_file() or path.name in ('card.css','background.js') or path.name.startswith('.'):continue
            if name=='firefox' and path.name in ['engine.html','offscreen.js']:continue
            if path.name=='translator-worker.js':
                # The browser already has a WorkerGlobalScope. Omit the upstream Node-specific eval shim.
                worker=path.read_text('utf-8')
                start=worker.index('/**\n * node.js compatibility:')
                end=worker.index('class YAML {',start)
                write('engine/translator-worker.js',worker[:start]+'// Snoska: native browser worker, MPL-2.0.\n'+worker[end:])
                continue
            dest=out/path.relative_to(src)
            dest.parent.mkdir(exist_ok=True,parents=True)
            if not dest.exists() or dest.stat().st_mtime_ns!=path.stat().st_mtime_ns or dest.stat().st_size!=path.stat().st_size:
                shutil.copy2(path,dest)
            files.append(dest)
        background=(src/'background.js').read_text('utf-8')
        if not args.store:
            write('dev-reload.js',(root/'scripts/dev-reload.js').read_text('utf-8'))
            if name=='chrome':background+="\nimportScripts('dev-reload.js');\n"
        write('background.js',background)
        meta=manifest(name=='firefox',args.store,origin=origin)
        if name=='chrome':
            write(meta['background']['service_worker'],"importScripts('background.js');\n")
        write('manifest.json',json.dumps(meta,ensure_ascii=False,indent=2))
        write('style.js','globalThis.SnoskaStyle='+json.dumps((src/'card.css').read_text('utf-8'))+';')
        write('config.js','globalThis.SnoskaAPI='+json.dumps(origin)+';')
        # Last file is the readiness marker used by the local directory watcher.
        write('snoska-build.json',json.dumps({'project':'MKritskiy/Snoska','browser':name,'version':version,
            'channel':'store' if args.store else 'development','origin':origin}))
        if args.fast:continue
        archive=base/f'Snoska-{name}-{version}.zip'
        with tempfile.TemporaryDirectory(dir=base) as tmp:
            packed=Path(tmp)/archive.name
            with zipfile.ZipFile(packed,'w') as z:
                for f in sorted(files):
                    info=zipfile.ZipInfo(f.relative_to(out).as_posix(),(2024,1,1,0,0,0))
                    info.create_system=3
                    info.external_attr=0o100644<<16
                    z.writestr(info,f.read_bytes(),compress_type=zipfile.ZIP_STORED if f.suffix=='.gz' else zipfile.ZIP_DEFLATED,compresslevel=6)
            os.replace(packed,archive)
        print(archive.relative_to(root),archive.stat().st_size)
if __name__=='__main__':main()
